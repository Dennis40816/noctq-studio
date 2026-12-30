'use strict';
/* The words that a model writes for the sentence of the person. They stand in a card below the sentence, letter by letter while they are written, and nobody has to wait for them:
   the rest of the page goes on, and a press on the button that draws takes them along.
   A sentence has a sheet on the workbench, and every text that was written for it is a version there, see app/noctq_writing.py. Nothing is ever written over.
   Which one is chosen hangs on the mark of the box (written in board.js), so it goes wherever the sentence goes: {sheet, at: the version, or 0 for the sentence alone, made: what its writer was told beside the sentence, see toldNow(), nth: which picture of a set, hand: {nth: words that are being changed}, run: the writing on its way, going: what that one is for and whether he looks at it, mine: his own sentences that nothing was written for}.
   Read before board.js, whose names it uses only when it is called. */
const noctqPaper=(()=>{
 // BEGIN PURE
 const HOW={first:'第一次',other:'換一種',more:'接著寫長',hand:'你改過',half:'停在一半',auto:'自動寫的'};
 const howOf=v=>v.how==='hint'&&v.hint?'「'+v.hint+'」':HOW[v.how]??HOW.first;
 const clauses=text=>text.match(/[^，。；！？,;!?\n]+[，。；！？,;!?\n]*|[，。；！？,;!?\n]+/g)??[],bare=c=>c.replace(/[，。；！？,;!?\s]/g,'');
 // The text in pieces, and which of them the older one does not have. Where nearly all of it is new nothing is marked, for then a mark says nothing.
 function changes(text,old){
  const all=clauses(text),had=new Set(clauses(old??'').map(bare)),parts=all.map(c=>({text:c,fresh:!!old&&!!bare(c)&&!had.has(bare(c))}));
  const fresh=parts.filter(p=>p.fresh).reduce((n,p)=>n+p.text.length,0);if(!old||fresh>text.length*.6)for(const p of parts)p.fresh=false;return parts;
 }
 const differs=(text,old)=>{const had=new Set(clauses(old??'').map(bare));return (clauses(text).find(c=>bare(c)&&!had.has(bare(c)))??text).trim().replace(/[，；,;]$/,'');};
 const letters=n=>n.toLocaleString('en-US')+' 字';
 // How far a text is: its letters, or what the writer does before the first one. quiet: how long no letter came, in ms.
 const farOf=(state,n,quiet=0)=>state==='look'?'正在看底圖':state!=='think'&&state!=='write'?'':!n?'正在想':quiet>900?'整理一下':letters(n);
 // What the head says while something is on its way. at, many: which text of a set.
 function stateOf({state,text='',model='',seconds=0,at=0,many=1},n,quiet=0){
  if(state==='wait')return '排隊中'+(text?' · '+text:'');
  if(state==='load')return '載入'+(model?' '+model:'模型')+(seconds?' · 約 '+seconds+' 秒':'');
  return penName(at,many)+' · '+farOf(state,n,quiet);
 }
 // Why there is one more round, for the one who waits.
 const roundOf=({round=1,why='',like})=>round<2?'':why==='again'?'第 '+round+' 次，前一次'+(like?'和另一張太像':'不能用'):'接著寫第 '+round+' 段';
 // How a version was made: who wrote it, how long that took, and what it did not reach.
 const numbers=list=>'第 '+list.map(n=>Number(n)+1).join('、');
 const madeParts=(v,model='')=>[v.stayed?.length?numbers(v.stayed)+' 張沒改到':'',Object.keys(v.alike??{}).length?numbers(Object.keys(v.alike))+' 張太像':'',...(v.how==='hand'?[]:[model,v.seconds?v.seconds+' 秒':'',v.rounds>v.texts.filter(Boolean).length?'寫了 '+v.rounds+' 輪':''])].filter(Boolean),madeOf=(v,model)=>madeParts(v,model).join(' · ');
 // A set that broke off: how much of it is there, and why the rest is not.
 function brokeOff(v){
  const none=v.texts.flatMap((t,n)=>t?[]:[n]),why=(v.failed??'').replace(/^補寫失敗：/,'').replace(/舊的還在。$/,'');
  return !v.failed?'':none.length?'寫好 '+(v.texts.length-none.length)+' / '+v.texts.length+' 份，'+numbers(none)+' 份沒寫成：'+why:v.stayed?.length?numbers(v.stayed)+' 張沒改到：'+why:'';
 }
 // The texts of a job: as many as there are pictures, null for one that gets its own when it is its turn. nth: which one is on the page.
 const textsFor=(texts,total,vary,nth)=>total>1&&vary?Array.from({length:total},(_,n)=>texts[n]??null):[texts[nth]||texts.find(Boolean)];
 // What counts as his own in a version: the pictures of a set that get their words now are written from it. It is his sentence with what he changed by hand, or for a look only what he wanted of it.
 // find: the version with an id. plan: request() and wishes() of plan.js. ns: the pictures that get their words now, by number. A set has one request for all of them.
 // What he changed in one picture was not for another one that had words then. So it counts only when none of these had any.
 function his(v,find,plan,ns=[]){
  const from=v.from?find(v.from):null,text=v.texts.find(Boolean)??'',before=()=>from?his(from,find,plan,ns):v.look?'':v.typed??v.sentence;
  if(v.how==='hand'){
   if(ns.some(n=>v.texts[n]&&v.texts[n]===from?.texts[n]))return before();
   const n=v.texts.findIndex((t,i)=>t&&from?.texts[i]&&t!==from.texts[i]),was=from?.texts[n];if(!was)return v.look?before():text; // Words that came to an empty place are none of his.
   return v.look?plan.wishes(before(),was,v.texts[n]):plan.request(before(),was,v.texts[n]);
  }
  if(v.hint){ // Nobody can tell which words of it the hint is in, so a whole text counts: rather one of these pictures, and one that he had not changed before.
   if(v.look)return [before(),v.hint].filter(Boolean).join('，');const had=ns.filter(n=>v.texts[n]),mine=from?byHand(from,find):[];return v.texts[had.find(n=>!mine[n])??had[0]]??text;
  }
  return v.how==='more'||v.how==='auto'&&from||v.how==='half'&&from&&text.startsWith(from.texts.find(Boolean)??text+' ')?before():v.look?'':v.typed??v.sentence;
 }
 // Whether this version was written on from the words before it, and not from the sentence. A stop does not say which. When all that was left of them is the sentence, any text may begin like that.
 const goesOn=(v,was)=>v.how==='more'||['half','hint'].includes(v.how)&&!(v.sentence??'').startsWith(was.trim());
 // Which texts of a version he changed by hand, now or in one that it goes on from. What a model wrote in their place since, or in an empty one, is not his.
 function byHand(v,find){
  const from=v.from?find(v.from):null,had=from?byHand(from,find):[];
  return v.texts.map((t,n)=>{const was=from?.texts[n];return !!t&&(v.how==='hand'&&(!from||!!was&&t!==was)||!!had[n]&&(t===was||goesOn(v,was)&&t.startsWith(was)));});
 }
 // What must not appear, as whoever wrote this text was told, see filled() in noctq_writing.py. news: what came to that since. usual: what stands there every time.
 const toldOf=(v,n)=>v.older?.[n]??v.avoid??'',each=text=>text.split(/[,，、;；\n]/).map(w=>w.trim().toLowerCase()).filter(Boolean);
 const news=(now,told,usual='')=>{const had=new Set([...each(told),...each(usual)]);return each(now).some(w=>!had.has(w));};
 // What the person means by the words of picture n, for the check of the finished picture: his sentence with what he changed by hand in these words. When something of the writer went, all of the words, see measure() in plan.js.
 function meant(v,n,find,plan){
  const from=v.from?find(v.from):null,text=v.texts[n],was=from?.texts[n],before=()=>from?meant(from,n,find,plan):v.typed??v.sentence;
  // There was nothing to change in this place, so its words are none of his: they got here later, written from what he means by the one that he changed, see his() and filled() in noctq_writing.py.
  if(v.how==='hand'&&from&&!was){const i=v.texts.findIndex((t,i)=>t&&from.texts[i]&&t!==from.texts[i]);return i<0?before():meant(v,i,find,plan);}
  if(from&&text===was)return before();
  if(v.how==='hand')return !from?text:plan.measure(before(),was,text);
  if(v.how==='hint')return text; // He asked for something else, and nobody can tell which words of it that is.
  return v.how==='more'||v.how==='auto'&&from||v.how==='half'&&was&&text?.startsWith(was)?before():v.typed??v.sentence;
 }
 // END PURE

 const by=id=>document.getElementById(id),newId=()=>crypto.randomUUID().replaceAll('-',''),HEAD={'Content-Type':'application/json','X-NoctQ-Board':'1'},SILENT=16000,GONE=60000;
 const STORE='noctq.words',OWED='noctq.words.owed',LEFT='noctq.words.left',LOADS='noctq.words.loads',SIZE='noctq.words.size';
 const read=(key,usual)=>{try{return JSON.parse(localStorage.getItem(key))??usual;}catch{return usual;}},keep=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));return true;}catch{return false;}};
 const sheets=new Map(Object.entries(read(STORE,{})).filter(([,rows])=>Array.isArray(rows)).map(([id,rows])=>[id,{rows,asked:false}])),runs=new Map(); // {sheet: {rows, asked}}, {sheet: the writing}
 const LOW=matchMedia('(max-height:500px) and (orientation:landscape)');
 let owed=read(OWED,[]),left=read(LEFT,{}),size=read(SIZE,'line')==='line'?'line':'some',list=false,editing=false,open=false,fresh='',failed=null,drawing=null,busy=false,sent={key:'',said:null,at:0},was='',held='',kept=size; // was: the sheet that was in the box. held: the version that was just written, whose room stays as it was.

 // ---------- the versions ----------
 const sheetOf=id=>{if(!sheets.has(id))sheets.set(id,{rows:[],asked:false});return sheets.get(id);};
 const marks=()=>[studio?.box('new').written,studio?.box('change').written,wordsBack?.mark,...noctqApart.marks(),...[...sentWords.values()].map(s=>s.written)].filter(m=>m?.sheet);
 function store(){const now=new Set(marks().map(m=>m.sheet)),all=[...sheets].filter(([id,s])=>now.has(id)&&s.rows.length).map(([id,s])=>[id,s.rows]);if(!keep(STORE,Object.fromEntries(all)))keep(STORE,{});} // Without room here the workbench is asked again.
 function put(sheet,rows){const s=sheetOf(sheet),known=new Map(s.rows.map(v=>[v.id,v]));for(const v of rows)known.set(v.id,v);s.rows=[...known.values()];store();}
 async function fetchSheet(id){
  const s=sheetOf(id);if(s.asked)return;s.asked=true;
  try{const r=await fetch('/api/words/'+id,{cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error();const rows=(await r.json()).versions,mine=s.rows.filter(v=>!rows.some(x=>x.id===v.id)&&owed.some(o=>o.id===v.id));s.rows=[...rows,...mine];s.here=true;store();draw();}
  catch{setTimeout(()=>{s.asked=false;draw();},4000);}
 }
 // Versions that this page made go to the workbench, again and again until it has them.
 let paying=false;
 async function pay(){
  if(paying||!owed.length)return;paying=true;
  try{while(owed.length){const {sheet,...v}=owed[0],r=await fetch('/api/words/'+sheet,{method:'POST',headers:HEAD,signal:AbortSignal.timeout(15000),body:JSON.stringify(v)});if(!r.ok&&r.status!==400)throw Error();owed=owed.filter(x=>x.id!==v.id);keep(OWED,owed);if(r.ok&&sheets.has(sheet)){put(sheet,[await r.json()]);draw();}}}
  catch{setTimeout(()=>void pay(),5000);}finally{paying=false;}
 }
 function add(v,like=about()){const sheet=need(),row={id:newId(),...like,...v};put(sheet,[row]);owed.push({sheet,...row});keep(OWED,owed);void pay();return row;}
 // Which finished picture is the base now, by its number: the one that he took, or the one whose file came back with the settings of a job, see restore() in board.js, also after a reload. null for a photo of his own and for a new picture.
 const baseNow=()=>usesText()?null:previous?.id??slots[0]?.of??null;
 // What the version was written for.
 const asks=()=>finalText().trim(),avoids=()=>usesText()||!writes.avoid?'':avoidInEdit();
 const about=()=>({sentence:asks(),typed:prompt.value.trim(),helper:helper.value,...(artNow()?.name?{style:artNow().name}:{}),...(avoids()?{avoid:avoids()}:{}),...(usesText()&&noctqPlaces.count()?{places:noctqPlaces.whole(noctqPlaces.now())}:{}),...(baseNow()?{base:baseNow()}:{})});
 const wants=v=>(v.look?'':v.sentence.trim())===asks()&&(usesText()||(v.avoid??'')===avoids()||!avoids()&&!v.avoid);

 const onlyAvoid=v=>(v.look?'':v.sentence.trim())===asks(); // Then only what must not appear is another one, or a setting.

 // ---------- the settings ----------
 // What the writer is told beside the sentence, as it is now. What an edit is to leave out is kept with every text, see toldOf().
 // base: the base picture of an edit. With another one the words stay, as they always did, so what hangs on it (wears: whether it is in the style already, area: whether a part of it is marked) is compared for the same picture only. A part that he marks counts on any. is: what counts with any.
 // Nothing while the lists of the workbench are not here, or the second picture, for then nobody can tell.
 const toldNow=()=>optionsState!=='done'||artAllowed()&&artUse().key&&!artEntry()||!usesText()&&slots[1]&&!slots[1].file?undefined:{base:usesText()?'':String(baseNow()??slots[0]?.label??''),wears:!usesText()&&wearsArt(),area:!usesText()&&!!regionFile,
  is:JSON.stringify([artNow()?.text??'',lengthNow(),keepWords.checked,backdropNow(),...(usesText()?[aspectNow(),[...new Set(each(negativeNow()??''))].filter(w=>!each(negativePrompt).includes(w)).sort()]:[slots[1]?[slots[1].label,slots[1].file.size]:0])])};
 // Whether they are others than the ones that were noted when a version was written or chosen. A version that he turns to is noted anew, so it goes out as it is.
 const stale=was=>{const now=was&&toldNow();return !!now&&(was.is!==now.is||(was.base===now.base?was.wears!==now.wears||was.area!==now.area:now.area&&!was.area));};
 const brought=()=>{if(mark()?.at)set({made:toldNow()},true);}; // A finished picture brought its words back together with its settings.

 // ---------- the mark ----------
 const mark=()=>written?.sheet?written:null,rows=()=>{const m=mark();return m?sheetOf(m.sheet).rows:[];},rowOf=id=>rows().find(v=>v.id===id)??null;
 const run=()=>{const m=mark(),r=m&&runs.get(m.sheet);return r&&!r.end?r:null;};
 // still: nobody changed the draft, so words that are being sent at this moment are not an older draft because of it.
 function set(change,still=false){written={...written,...change};for(const k in written)if(written[k]===undefined)delete written[k];if(still)noctqShared.touched();else touchDrawing();}
 const goingOf=r=>({asks:r.asks,avoid:r.avoid,made:r.made,typed:r.typed,watch:r.watch,many:r.many,kind:r.kind,...(r.how?.hint?{how:{hint:r.how.hint}}:r.how?.more?{how:{more:true}}:{})}),OVER={run:undefined,going:undefined};
 function watches(r,on){r.watch=on;if(mark()?.run===r.id)set({going:goingOf(r)},true);}
 const need=()=>{if(!written?.sheet)written={...written,sheet:newId()};return written.sheet;};
 function after(){count();save();setButton();} // Everything that shows how it is drawn.
 // The words of the version with what was changed by hand.
 const texts=v=>{const m=mark(),all=m?.of&&m.at===v.id&&!v.texts.includes(m.of)?[m.of,...v.texts.slice(1)]:v.texts;return all.map((t,n)=>m?.hand?.[n]?.trim()?m.hand[n]:t);}, // of: the words of the picture that came back, until its version is known to have them.
  changed=()=>{const m=mark(),v=m?.at&&rowOf(m.at);return !!v&&Object.entries(m.hand??{}).some(([n,t])=>t.trim()&&t!==v.texts[n]);};

 const own=v=>{const m=mark(),hand=m?.at===v.id?m.hand:null,all=byHand(v,rowOf);return texts(v).map((t,n)=>all[n]||!!hand?.[n]?.trim()&&t!==v.texts[n]);};

 // ---------- what is drawn ----------
 // The texts that go out as they stand, or null when none does. Other settings, and in a change of a picture other exclusions, send the words of a model back to it, and those that he changed by hand stay as they are.
 function goes(v){
  const old=stale(mark().made);if(wants(v)&&!old)return texts(v);
  if(!wants(v)&&!(rewords()&&onlyAvoid(v)))return null;
  const mine=own(v),out=texts(v).map((t,n)=>t&&(mine[n]||!old&&toldOf(v,n)===avoids())?t:null);const many=countNow()||1;return (many>1&&varyWords.checked?out.slice(0,many).some(Boolean):out[nth()])?out:null;
 }
 // Whether the words that he is waiting for are for other settings than these.
 const outdated=r=>!!r&&r.watch&&r.asks===asks()&&(r.avoid!==avoids()||stale(r.made));
 // The settings are others and nothing of the words that he has or waits for goes out: they are written anew, also where an edit is not written by itself. So is what only must not appear.
 const renews=()=>{const m=mark(),v=m?.at?rowOf(m.at):null;if(v&&goes(v))return false;return outdated(run())||!!v&&onlyAvoid(v);};
 // {plain}: the sentence as it is. {v, texts, kept}: this version, kept: although its writer was told of other exclusions. {run, v}: the words that are on their way. null: as if there were no card.
 function picked(){
  const m=mark();if(!m)return null;const r=run(),v=m.at?rowOf(m.at):null,all=v&&goes(v),mine=all?v:null;
  if(r&&r.watch&&r.asks===asks()&&r.avoid===avoids()&&!stale(r.made))return {run:r,v:mine,texts:all};
  return m.at===0?{plain:true}:mine?{v:mine,texts:all,kept:!wants(mine)||texts(mine).some((t,n)=>!!t&&!all[n])}:null; // kept: only a part of the version goes out as it is.
 }
 const settled=()=>{const p=picked();return !!p&&!p.run;},version=()=>{const p=picked();return p&&!p.run&&!p.plain?p:null;},brings=()=>{const p=picked();return !!p&&!p.plain;};
 // Who hears of what must not appear only now, after these words: '' where there is nothing to say, 'none' or 'others' of the set. An edit is drawn by a model that does not read it, and so is a new picture with few steps or with pictures of a style.
 const late=(v,n)=>usesText()?negativeNow()!==null&&(turboNow()||sentPictures().length>0)&&news(negativeNow(),toldOf(v,n),negativePrompt):rewords()&&news(avoids(),toldOf(v,n));
 function unheard(){
  const p=version();if(!p)return '';const all=varied(),sent=textsFor(p.texts,countNow()||1,all,nth()),missed=sent.map((t,n)=>!!t&&late(p.v,all?n:nth()));
  return !missed.some(Boolean)?'':missed.every(Boolean)?'none':'others';
 }
 // Whoever has to know how long the text is that goes out.
 const longest=()=>{const p=version();return p?Math.max(...p.texts.map(t=>t?.length??0)):null;};
 const varied=()=>(countNow()||1)>1&&varyWords.checked&&varies(),nth=()=>mark()?.nth??0;
 // The workbench has to know a writing before the job that waits for it comes.
 const begun=id=>[...runs.values()].find(r=>r.id===id)?.begun;
 // What the pictures that get their words now are written from, see his(). ns: which ones they are. A writing that goes on from a version has what counts there, and the hint.
 function ownOf(p,ns,plan=noctqPlan){
  const how=p.run?.how,v=!p.run||how?.hint||how?.more?p.v:null,own=v?his(v,rowOf,plan,ns):'';if(!how?.hint)return own;
  return writeKind()==='look'?[own,how.hint].filter(Boolean).join('，'):plan.request(own||prompt.value.trim(),'',how.hint);
 }
 // For the check of the finished picture, where he means other words than those that he typed: {words of a picture: what he means by them, '': the same for one that gets its words later}. sent: the words that go out. own: see ownOf(), with measure() of plan.js in the place of request().
 function meantOf(p,sent,own){
  if(p.run)return own&&own!==prompt.value.trim()?{'':own}:undefined;
  const v=p.v;if(!v||v.look)return;
  const said=v.typed??v.sentence,later=sent.includes(null)&&!!own&&own!==said,all=later?{'':own}:{};
  p.texts.forEach((t,n)=>{if(!t||!sent.includes(t))return;const is=v.texts[n]?meant(v,n,rowOf,noctqPlan):said;if(later||is!==said)all[t.trim()]=is;});
  return Object.keys(all).length?all:undefined;
 }
 // What a job is sent with. Words that were changed by hand are a version from here on.
 function take(total){
  keepHand();const p=picked(),m=mark();if(!p)return usesText()||writesDetails()?{sheet:need()}:m?{sheet:m.sheet}:null;
  if(p.plain)return {plain:true,sheet:m.sheet};
  const texts=p.texts?textsFor(p.texts,total,varied(),nth()):[],out=p.texts?{texts,version:p.v.id,look:!!p.v.look}:{};
  const later=texts.flatMap((t,n)=>t?[]:[n]),theirs=ownOf(p,later),check=meantOf(p,texts,ownOf(p,later,{request:noctqPlan.measure,wishes:noctqPlan.wishes}));
  return {...out,sheet:m.sheet,own:theirs,...(check?{meant:check}:{}),...(p.run?{writing:p.run.id,look:false}:{})};
 }
 // A picture that is taken back brings its sheet. Which one of a set it was is known as soon as its versions are here.
 const markOf=j=>j?.options?.sheet&&j.options.version?{sheet:j.options.sheet,at:j.options.version,...(j.options.expanded||j.options.expand?{of:j.options.style_only&&j.options.style_details||j.prompt}:{})}:j?.options?.sheet&&!j.options.expanded&&!j.options.expand?{sheet:j.options.sheet,zero:true}:null; // zero: it was drawn from the sentence alone, which is a choice only when there are versions.

 // ---------- writing ----------
 const can=()=>canWrite()&&!sending&&!restoring&&!pollingError&&!(intent==='style'&&!adoptedStyle)&&!artNow()?.problem;
 // how: {hint}, {more} or {other}. None of them: for the first time.
 async function write(how={}){
  if(busy||run()||!can())return;if(!testSeed.validity.valid){reveal(testSeed);testSeed.reportValidity();return;}
  failed=null;fresh=held='';list=false;editing=open=false;busy=true;let r=null,told=null;
  try{
   if(aheadHere())use();else keepHand();
   const m=mark(),v=m?.at?rowOf(m.at):null,had=v&&wants(v)&&(how.hint||how.more)?v.texts:null,sheet=need(),many=usesText()&&varied()&&!how.hint&&!how.more?countNow():1;
   r={id:newId(),sheet,asks:asks(),avoid:avoids(),made:toldNow(),typed:prompt.value.trim(),how,state:{state:'wait'},texts:[],sure:[],watch:true,at:Date.now(),last:Date.now(),old:v?.id??null,many:had?had.filter(Boolean).length:many,kind:studio.kind(),guests,begun:new Promise(f=>{told=f;})};
   runs.set(sheet,r);set({run:r.id,going:goingOf(r),nth:undefined});if(size==='line')size='some';dropAhead();after();el('paperText').scrollTop=0;
   const body=await draftBody(effectiveEdit(),false),full=withHelper({...body,typed:r.typed,expand:true,...(many>1?{count:many,vary:true}:{}),id:r.id,sheet,...(v?{from:v.id}:{}),...(baseNow()?{base:baseNow()}:{}),...(had?{texts:had}:{}),...how});
   const answer=await fetch('/api/writing',{method:'POST',headers:HEAD,signal:AbortSignal.timeout(60000),body:JSON.stringify(how.hint?full:withLength(full))});
   if(!answer.ok)throw Error((await answer.json().catch(()=>({}))).error||'工作台沒有接受，請再試一次。');
   void follow(r);
  }catch(e){if(r)end(r,{failed:reason(e,'請再試一次。')});else err(reason(e,'補寫沒有開始。'));}
  finally{told?.();busy=false;after();}
 }
 // The lines of a stream, one object each. It throws when nothing came for a while, for then the connection is gone.
 async function lines(r,cut,hear){
  let last=Date.now(),rest='';const dog=setInterval(()=>{if(Date.now()-last>SILENT)cut.abort();},1000);
  try{const reader=r.body.pipeThrough(new TextDecoderStream()).getReader();for(;;){const {done,value}=await reader.read();if(done)return;last=Date.now();const all=(rest+value).split('\n');rest=all.pop();for(const line of all)if(line.trim())hear(JSON.parse(line));}}
  finally{clearInterval(dog);}
 }
 function hear(r,part){
  if(part.state){
   if(r.state.state==='load'&&part.state!=='load'&&r.since){const all=read(LOADS,{}),s=(Date.now()-r.since)/1000;if(s>2){all[r.state.helper??'']=Math.round(s);keep(LOADS,all);}}
   r.state=part;r.since=Date.now();if(part.ran!==undefined)r.began??=Date.now()-part.ran*1000;
  }else if('n' in part){
   const n=r.now=part.n;if('whole' in part)r.texts[n]=part.whole;else if('add' in part)r.texts[n]=(r.texts[n]??'')+part.add;r.first??=Date.now();if('sure' in part)r.sure[n]=part.sure;r.last=Date.now();
  }else if('done' in part)end(r,{done:part.done});else if('failed' in part)end(r,{failed:part.failed});
 }
 let rested=null;const pause=ms=>new Promise(ok=>{const t=setTimeout(ok,ms);rested=()=>{clearTimeout(t);ok();};});
 // One writing until its end, also over a connection that breaks.
 async function follow(r){
  for(let tries=0;!r.end;){
   const cut=r.cut=new AbortController();
   try{
    const reply=await fetch('/api/writing/'+r.id,{cache:'no-store',signal:cut.signal});
    if(reply.status===404)return end(r,{failed:'',lost:true});if(!reply.ok)throw Error();
    tries=0;r.off=false;await lines(reply,cut,part=>{hear(r,part);soon();});if(!r.end)throw Error();
   }catch{if(r.end)return;r.off=true;draw();await pause(Math.min(5000,500*2**tries++));}
  }
 }
 function end(r,how){
  if(r.end)return;r.end=how;if(how.done)put(r.sheet,[how.done]);if(!mark()||mark().sheet!==r.sheet){if(r.stopping)toast('補寫已停止。');return;} // Its box finds the end when it is on the screen again.
  arrive();after();
 }
 // What a writing left behind for the box that is on the screen.
 function arrive(){
  const m=mark(),r=m?.run&&runs.get(m.sheet);if(!r?.end||r.id!==m.run)return;runs.delete(m.sheet);
  const v=r.end.done,quick=Date.now()-(r.first??0)<2000;if(v){if(r.watch&&quick)requestAnimationFrame(()=>{by('paperText').scrollTop=0;}); // It came all at once, so nobody has read it yet.
   if(r.watch){keepHand(true);set({...OVER,at:v.id,made:r.made,nth:Math.min(!quick&&live.run===r?live.n:m.nth??0,v.texts.length-1)||undefined,hand:undefined},true);held=v.id;}else{fresh=v.id;set(OVER,true);}return;}
  set(OVER,true);if(r.end.done===null){toast('已停止，還沒有寫好的句子。'+(rows().length?'之前寫的都還在。':''));return;}
  failed={sheet:r.sheet,asks:r.asks,says:r.end.lost?'工作台重新啟動，這次沒寫完':'沒寫成：'+(r.end.failed||'請再試一次。').replace(/^補寫失敗：/,'')};if(r.how?.hint&&!by('paperHint').value)by('paperHint').value=r.how.hint;
 }
 function stop(r=run()){if(!r||r.stopping)return;r.stopping=true;draw();void fetch('/api/writing/'+r.id+'/stop',{method:'POST',headers:HEAD,signal:AbortSignal.timeout(25000),body:'{}'}).catch(()=>{r.stopping=false;draw();});}
 // From the island: the one that is on its way, wherever its sentence is by now. Another device may have begun it.
 let halting='';
 function halt(){const r=[...runs.values()].find(r=>!r.end),id=data.writing?.id;if(r)return stop(r);if(!id||halting===id)return;halting=id;void fetch('/api/writing/'+id+'/stop',{method:'POST',headers:HEAD,signal:AbortSignal.timeout(25000),body:'{}'}).then(()=>void poll(),()=>{halting='';});}

 // ---------- words that were written while he typed ----------
 const aheadHere=()=>!picked()&&!run()&&usesText()&&!!prompt.value.trim()&&writesDetails()&&aheadReady()&&!!ahead.text,aheadGoes=()=>!picked()&&!run()&&usesText()&&!!prompt.value.trim()&&writesDetails()&&ahead.going&&!!(ahead.live||ahead.state);
 // The answer to a request for them: letters first, and what came of it as the last line.
 async function aheadLines(r,mine){
  if(!/ndjson/.test(r.headers.get('Content-Type')??''))return r.json();
  const texts=[];let out={};await lines(r,new AbortController(),part=>{if('ready' in part)out=part;else if(part.state&&(part.state!=='wait'||part.text)){if(mine()){ahead.state=part;soonAhead();}}else if('n' in part){texts[part.n]='whole' in part?part.whole:(texts[part.n]??'')+(part.add??'');if(mine()&&!part.n){ahead.live=texts[0];soonAhead();}}});return out;
 }
 let aheadAt=0;const soonAhead=()=>{aheadAt||=setTimeout(()=>{aheadAt=0;draw();},120);};
 // They are used, so they are a version like any other.
 function use(){const list=negativeNow(),all=ahead.texts?.some(Boolean)?ahead.texts:[ahead.text],v=add({how:'auto',texts:all,whole:!keepWords.checked,...(list!==null&&list!==negativePrompt?{avoid:list.trim()}:{})});set({at:v.id,made:toldNow(),hand:undefined});return v;}
 function keepHand(still=false){
  const m=mark(),v=m?.at?rowOf(m.at):null;if(!m?.hand)return;
  if(!v||!changed()){set({hand:undefined},still);return;}
  const {id,changed:_,stayed,seconds,rounds,failed,...rest}=v,mine=texts(v),same=rows().findLast(x=>x.sentence===v.sentence&&x.texts.length===mine.length&&x.texts.every((t,n)=>t===mine[n]));
  set({at:same?.id??add({...rest,how:'hand',hint:undefined,from:id,texts:mine},{}).id,hand:undefined},still); // Changed back to words that are there already, it is that version again.
 }
 // A sentence of his that no version has. It would be gone for good when another one takes its place, so one can turn to it like to a version.
 const known=text=>rows().some(v=>!v.look&&(v.typed??v.sentence).trim()===text),others=()=>(mark()?.mine??[]).filter(x=>!known(x.text)&&x.text!==prompt.value.trim());
 function keepMine(){const text=prompt.value.trim();if(text&&!known(text)&&!others().some(x=>x.text===text))set({mine:[...others(),{text,places:noctqPlaces.now()}]});}

 // ---------- turning ----------
 // Everything one can turn to, the oldest first.
 function items(){
  const all=rows().map(v=>({v}));if(changed())all.push({v:rowOf(mark().at),hand:true});all.push(...others().map(mine=>({mine})));
  const r=run();if(r)all.push({run:r});else if(aheadHere()||aheadGoes())all.push({ahead:true});return all;
 }
 function where(all=items()){
  const p=picked(),m=mark(),last=all.at(-1);if(p?.run)return all.length-1;if(last?.ahead)return all.length-1;if(m?.at===0)return all.length;if(changed())return all.findIndex(x=>x.hand);
  const at=all.findIndex(x=>x.v&&x.v.id===m?.at&&!x.hand);return at<0?all.length:p?at:at+.5; // Written for another sentence: the way back leads to it.
 }
 function go(to){
  if(!to)return;editing=false;list=false;failed=null;const r=run();
  if(to.run){watches(to.run,true);after();return;}
  if(to.hand)return;if(to.ahead)return; // They are on the page already.
  const next=to.plain?null:to.v;keepHand();if(r)watches(r,false);if(next&&fresh===next.id)fresh='';
  if(to.mine){keepMine();if(to.mine.places)noctqPlaces.put(to.mine.places);putWords(to.mine.text,{...written});after();return;}
  if(to.plain)set({at:0,hand:undefined});
  else{
   set({at:next.id,hand:undefined,nth:next.texts[nth()]?mark().nth:undefined});
   if(!wants(next)){ // It was written for another sentence, which comes back with it.
    const other=!next.look&&prompt.value.trim()!==(next.typed??next.sentence).trim();if(other)keepMine();const m=written;if(next.places)noctqPlaces.put(next.places);if(other)putWords(next.typed??next.sentence,m);
   }
  }
  if(next)set({made:toldNow()}); // He chose it, so it goes out as it is, whatever it was written for.
  after();by('paperText').scrollTop=0;
 }
 function turn(step){const all=items(),at=where(all),to=step<0?Math.ceil(at)-1:Math.floor(at)+1;go(all[to]);draw();}

 // ---------- the hand ----------
 function edit(){
  if(editing)return leave();if(run()&&picked()?.run)return;if(aheadHere())use();if(!version()&&!mark()?.at)return;
  const box=by('paperText'),field=by('paperHand'),v=rowOf(mark().at);if(!v?.texts[nth()])return;
  if(narrow.matches&&size!=='all'){size='all';step(true);}else if(size==='line')size='some';list=false;editing=true;field.value=texts(v)[nth()];const top=box.scrollTop;after();field.focus({preventScroll:true});const at=Math.min(field.value.length,picksAt??field.value.length);field.setSelectionRange(at,at);field.scrollTop=top;picksAt=null;
 }
 let picksAt=null; // The letter that was pressed, so that the cursor stands there.
 function leave(){if(!editing)return;const top=by('paperHand').scrollTop;editing=false;keepHand();after();by('paperText').scrollTop=top;} // Every change that he ends is a version.
 // ---------- none, once or from now on ----------
 const alone=()=>{const r=run(),old=outdated(r);if(old||mark()?.at&&(usesText()||renews())){if(old)watches(r,false);keepHand();set({at:0});}},anew=()=>{if(mark()?.at===0)set({at:undefined});}; // anew: the sentence alone is not what he wants any more.
 function none(){
  const box=by('writeDetails'),was=written;keepHand();if(box.checked){box.checked=false;box.onchange();}if(mark()?.at)set({at:0});after();
  toast('這句和之後的新圖都不補寫。',()=>{box.checked=true;box.onchange();if(was?.at&&mark())set({at:was.at});after();},'照常補寫');
 }

 // ---------- the text that is really sent ----------
 async function ask(){
  const p=picked();if(run()&&p?.run)return;
  const total=countNow()||1,at=varied()?nth():0,key=JSON.stringify([composerRevision,p?.v?.id,p?.texts,at,total,varied(),backdropNow(),turboNow()]);if(sent.key===key)return;sent={key,said:null,at:Date.now()};
  try{
   const v=p?.v,seen=!v?.look?null:varied()?p.texts[nth()]:textsFor(p.texts,1,false,nth())[0],body=await draftBody(v?.look?seen??'':effectiveEdit(),true,()=>'-'),steps=turboNow()?'turbo':fineNow()?'fine':'all';if(seen)body.look=true;
   const full=withSteps({...body,...(p?.plain||!p&&!writesDetails()||seen?{}:{expand:true}),...(p?.texts&&!v?.look?{texts:textsFor(p.texts,total,varied(),nth())}:{}),...(total>1?{count:total,...(varied()?{vary:true}:{})}:{}),...(at?{nth:at}:{})},steps);
   const r=await fetch('/api/sent',{method:'POST',headers:HEAD,signal:AbortSignal.timeout(20000),body:JSON.stringify(withHelper(full))}),out=await r.json();if(sent.key!==key)return;sent.said=r.ok?out:{text:'',parts:[],later:[out.error??'現在算不出來。']};
  }catch(e){if(sent.key===key)sent.said={text:'',parts:[],later:[reason(e,'現在算不出來。')]};}
  draw();
 }
 function drawSent(x){
  const box=by('paperSent'),said=sent.said,name='實際送出的字'+(open&&said?.text?' · '+letters(said.text.length):'');by('sentOpen').setAttribute('aria-expanded',String(open));label(by('sentName'),name);by('sentBody').hidden=!open;by('sentCopy').hidden=!open||!said?.text;
  if(!open)return;box.classList.toggle('waits',!said);if(!said||box.dataset.key===sent.key)return;box.dataset.key=sent.key;
  const line=(name,text,cls)=>{const p=document.createElement('p'),b=document.createElement('small');b.textContent=name;p.append(b,text);if(cls)p.className=cls;return p;};
  by('sentBody').replaceChildren(...said.parts.map(p=>line(p.name,p.text)),...(said.negative?[line('不要出現',said.negative)]:said.unread?[line('不要出現',x.left?'沒有寫進這些字，'+(x.left==='none'?'這次用不到':'只有其他張會避開'):'加速時只有補寫會照做')]:[]),...said.later.map(t=>line('還沒定',t,'quiet')));
 }

 // ---------- the sentences around it: letters, gaps, what is to stay out ----------
 let avoiding=false;
 function around(){
  const news=usesText(),said=prompt.value.trim(),inside=news?noctqPlan.letters(said):[],gaps=artNow()?.gaps??[],list=news?negativeNow():avoidNow(),out=news?list!==null&&list!==negativePrompt?addedOut(list,negativePrompt.trim())||(list.trim()?null:''):null:list.trim()||null; // The usual ones stand there every time, so the line names what came to them.
  const line=[inside.length&&'畫面上會寫：'+inside.join('、'),gaps.length&&'畫風的空格會自己補：'+gaps.join('、')].filter(Boolean).join(' · '),offers=!by('negativeBox').dataset.off;
  label(by('addsSays'),line);by('addsSays').hidden=!line;
  const b=by('avoidOpen'),left={none:'這次用不到',others:'只有其他張會避開'}[unheard()];b.hidden=!offers;by('negativeHint').hidden=!offers||!avoiding;if(avoiding)note(by('avoidSays'),['不要出現',...left?[left]:avoidNote]);else label(by('avoidSays'),out===null?'＋ 不要出現':out?'不要出現：'+out.replace(/\s+/g,' ')+(left?'（'+left+'）':!news&&avoidWaits()&&!writesDetails()&&!settled()?'（補寫關著）':''):'不要出現：不排除東西');b.classList.toggle('set',out!==null);b.setAttribute('aria-expanded',String(avoiding));
  by('addsRow').hidden=!line&&!offers;by('addsRow').classList.toggle('says',out!==null||avoiding);by('negativeBox').hidden=!avoiding||!!by('negativeBox').dataset.off;
 }
 function avoid(on=!avoiding){avoiding=on;draw();if(on)caret(by('negativeText'));}

 // ---------- the card ----------
 const label=(node,text)=>{if(node.textContent!==text)node.textContent=text;};
 // The note tells a few things, one after the other. On a narrow page each of them is there whole or not at all, see paper.css.
 function note(node,parts){
  const told=[].concat(parts||[]).filter(Boolean).map((part,i)=>(i?' · ':'')+part);if(node.children.length===told.length&&node.textContent===told.join(''))return;
  node.replaceChildren(...told.map(part=>{const one=document.createElement('bdi');one.textContent=part;return one;}));
 }
 // Whether a part of it found no room.
 const lacks=node=>{const end=node.getBoundingClientRect().bottom-1;return [...node.children].some(part=>part.getBoundingClientRect().top>=end);};
 const icon=(b,name,path)=>{if(b.title===name)return;b.replaceChildren();setIcon(b,name,path);};
 const names=id=>HELPERS[id]??HELPERS[helper.value]??'';
 // Letters come in at the end and fade in. Nothing before them is touched, so a text that is read or marked stays as it is.
 let live={run:null,n:0,has:'',sure:0};
 function letter(box,r,n){
  const text=r.texts[n]??'',sure=r.sure[n]??0;let a=box.querySelector('.sure'),b=box.querySelector('.pale');
  if(live.run!==r||live.n!==n||!a||!text.startsWith(live.has)||sure!==live.sure){a=document.createElement('span');b=document.createElement('span');a.className='sure';b.className='pale';a.textContent=text.slice(0,sure);b.textContent=text.slice(sure);const c=document.createElement('i');c.className='writes';c.ariaHidden='true';box.replaceChildren(a,b,c);}
  else if(text.length>live.has.length){
   const now=performance.now();for(const x of [...b.querySelectorAll('span')])if(now-x.dataset.at>400){x.before(x.textContent);x.remove();}b.normalize();
   const x=document.createElement('span');x.className='in';x.dataset.at=now;x.textContent=text.slice(live.has.length);b.append(x);
  }
  box.querySelector('.writes').hidden=n!==(r.now??0);live={run:r,n,has:text,sure};
 }
 // While a set is written the card goes along with the work, from text to text. It stays at one that he chose, and at one that he reads further up.
 let chosen=null;
 function along(r){
  if(chosen===r)return nth();
  const at=r.now??0,here=live.run===r?live.n:nth(),to=r.texts[at]?at:here,box=by('paperText'); // Until its first letters come, the one before is there to read.
  return live.run===r&&here!==to&&box.scrollHeight-box.clientHeight-box.scrollTop>=30?here:to;
 }
 function still(box,text,old){
  live.run=null;const key=text+'\u0000'+(old??'');if(box.dataset.key===key&&!box.querySelector('.writes'))return;box.dataset.key=key;
  box.replaceChildren(...(old?changes(text,old).map(p=>{if(!p.fresh)return p.text;const m=document.createElement('mark');m.textContent=p.text;return m;}):[text]));
 }
 const styleSaid=v=>v.style&&v.style!==(artNow()?.name??'')?'照'+v.style+'寫的':!v.style&&artNow()?.name&&usesText()?'沒有照畫風寫':'';
 const baseSaid=v=>v.base&&!usesText()&&baseNow()!==v.base?'另一張底圖':'';
 // What stands in the card now.
 function view(){
  const m=mark(),r=run(),p=picked(),n=nth();if(failed&&(failed.sheet!==m?.sheet||failed.asks!==asks()))failed=null;
  if(r&&r.watch&&(p?.run||!p)){const n=along(r),text=r.texts[n]??'',at=r.now??0,done=r.texts[at]?.length??0,ran=r.began?Math.floor((Date.now()-r.began)/1000):0,old=!text&&r.old?rowOf(r.old)?.texts[n]??rowOf(r.old)?.texts[0]:'';
   const secs=read(LOADS,{})[r.state.helper??''];return {kind:'live',run:r,n,text,old,says:r.stopping?'正在停…':r.off?'連線中斷，電腦會繼續寫':stateOf({...r.state,model:names(r.state.helper),seconds:secs,at,many:r.many},done,Date.now()-r.last),note:r.stopping||r.off?'':[p?'':r.asks===asks()?'給改之前的設定':'給改之前的句子',roundOf(r.state),ran>0?ran+' 秒':'']};}
  if(aheadHere()){const t=ahead.texts?.[n]??(n?'':ahead.text);return {kind:'ahead',text:t,says:'先寫好了'+(size==='line'?'':' · '+letters(t.length))};}
  if(aheadGoes())return {kind:'coming',text:ahead.live,says:ahead.live?'先寫著…':'先寫著 · '+(farOf(ahead.state.state,0)||stateOf({...ahead.state,model:names(ahead.state.helper)},0))};
  if(m?.at===0)return {kind:'plain',text:asks(),says:'照你寫的畫'};
  const v=m?.at?rowOf(m.at):null;
  const instead=!usesText()?'改':'畫',again=writesDetails()?'送出時會再寫一次':'送出時照原句'+instead;
  if(!v)return failed?{kind:'failed',text:'',says:failed.says,note:again}:m?.at?{kind:'coming',text:'',says:'讀取中…'}:null;
  const t=texts(v)[n]??'',mine=changed(),long=t.length+artLength()>limits.prompt,from=v.from?rowOf(v.from):null;
  const drawn=varied()?countNow():Infinity,kept=!!p?.kept,out=n<drawn,old=stale(m.made),which=old?'設定':'不要出現',behind=old&&wants(v),stays=kept&&out&&rewords()&&!!p.texts[n]&&toldOf(v,n)!==avoids(),redo=kept&&out&&!p.texts[n]&&!!t,left=p&&t&&out&&!redo&&late(v,n)?unheard():'',stay=redo?p.texts.slice(0,drawn).flatMap((t,n)=>t?[n]:[]):[]; // out: this one goes out. There may be more texts than pictures now.
  const other=(onlyAvoid(v)?which:'句子')+'改了，會',broke=p&&!failed&&!long&&!m.hand?.[n]?brokeOff(v):'';
  const says=failed?failed.says:!p?other+(writesDetails()?'重寫':'照原句'+instead):redo?which+'改了，這張會重寫':stays&&!long?'你改過的字照送':broke||(long?letters(t.length)+'，最多 '+limits.prompt.toLocaleString('en-US'):!t?'第 '+(n+1)+' 張還沒寫':mine||v.how==='hand'||!usesText()&&own(v)[n]?'你改過 · '+letters(t.length):v.how==='half'?'停在這裡 · '+letters(t.length):'寫好了 · '+letters(t.length));
  return {kind:p&&!redo?'done':'old',v,text:t,old:from?.texts[n]??from?.texts[0],says,long,kept,behind,left,late:!!left||stays||redo,note:failed?p?left?'送出時照這一版'+instead+'，裡面沒有新的「不要出現」':'送出時照這一版'+instead:again:redo?'你改過的'+numbers(stay)+' 張照送':left?'新的「不要出現」'+(LOW.matches?'':'沒寫進去，')+(left==='none'?LOW.matches?'用不到':'這次用不到':'只有其他張會避開'):stays?'字是照之前的「不要出現」寫的':broke?v.texts.every(Boolean)?'舊的還在':'輪到時會再寫':[baseSaid(v),styleSaid(v),...p&&t?madeParts(v,HELPERS[v.helper]):[]],failed:!!failed||!!broke};
 }
 function draw(){
  if(!studio||drawing)return;drawing=true;
  try{
   if(kept!==size)keep(SIZE,kept=size); // It is as large after a reload as it was.
   resume();around();if((list||open&&settled()&&!editing)&&size==='some'&&LOW.matches){size='all';step(true);} // On a low screen these need all of it.
   const x=view(),card=by('paper'),desk=by('desktop'),had=card.contains(document.activeElement)?document.activeElement:null;watchSheet();
   const pen=by('writeFirst'),line=!x||x.kind==='coming'&&!mark()?.at,there=!!x&&(x.kept||!['coming','old','failed'].includes(x.kind));
   // The pen is always at its place, so nothing in its row moves. With words there it makes the card larger and smaller.
   pen.hidden=false;pen.disabled=!there&&(!can()||busy);pen.classList.toggle('idle',pen.disabled||there&&x.kind!=='ahead');pen.title=x?.kind==='failed'?'再寫一次':!there||x.kind==='ahead'?'先補寫':size==='line'?'看補寫':'收起補寫';pen.setAttribute('aria-label',there||x?.kind==='failed'?pen.title:'先補寫，看過再畫');
   card.hidden=!x;if(!x){delete desk.dataset.paper;editing=list=false;if(had&&!finger.matches)pen.focus({preventScroll:true});return;}
   // Whoever writes the sentence on a phone, or has a low screen, gets one line of it. So does what must not appear while its field is open on a low one.
   const low=avoiding&&LOW.matches||finger.matches&&document.activeElement===prompt||line||x.kind==='plain'&&!list&&!open||!!x.failed&&!x.v||x.kind==='failed',now=low?'line':size;card.dataset.size=desk.dataset.paper=now;card.dataset.kind=x.kind;card.classList.toggle('list',list&&now!=='line');card.classList.toggle('held',!!held&&held===mark()?.at&&x.kind==='done');
   const small=now==='line',going=x.kind==='live',words=small&&!x.failed&&!x.late&&['ahead','coming','done'].includes(x.kind)&&x.text?x.text.replace(/\s+/g,' ').slice(0,80):'';
   label(by('paperSays'),x.says);if(words)label(by('paperNote'),words);else note(by('paperNote'),x.note);card.classList.toggle('wrong',!!x.failed||x.kind==='failed');card.classList.toggle('late',!!x.late);by('paperSays').classList.toggle('over',!!x.long||!!x.failed||x.kind==='failed');by('paperTitle').setAttribute('aria-expanded',String(!small));
   const told=going?x.says.replace(/ · (?:[\d,]+ 字|整理一下)$/,''):x.kind==='coming'?'':x.says;label(by('paperTell'),told);
   if(going&&(by('paperSays').scrollWidth>by('paperSays').clientWidth+1||lacks(by('paperNote'))))label(by('paperSays'),told); // Where the room is short the number of letters goes first, and then the last part of the note.
   by('paperStop').hidden=!going;by('paperStop').disabled=!!x.run?.stopping;by('paperMore').hidden=going||x.kind==='coming';
   by('paperEdit').hidden=going||small||list||!(x.v||x.kind==='ahead')||!x.text;by('paperEdit').setAttribute('aria-pressed',String(editing));icon(by('paperEdit'),editing?'改好了':'改這些字',editing?'M5 12.500l4.500 4.500L19 7.500':'M4 20h4L19 9l-4-4L4 16zM13 7l4 4');
   const box=by('paperText'),hand=by('paperHand'),atEnd=box.scrollHeight-box.clientHeight-box.scrollTop<30;
   if(editing&&(!x.v||!x.text))editing=false;box.hidden=editing||list;hand.hidden=!editing||list;
   if(!small||going){
    box.classList.toggle('waits',going&&!x.text&&!!x.old);
    if(going&&x.text){letter(box,x.run,x.n);if(atEnd)box.scrollTop=box.scrollHeight;}else still(box,x.text||(going?x.old||(x.n>(x.run.now??0)?'等待中':''):x.kind==='done'||x.kind==='old'?'輪到時才寫':''),x.kind==='done'&&x.text?x.old:null);
   }
   by('paperWide').hidden=going&&!x.text||small||list||x.kind==='plain'||!x.text;by('paperWide').setAttribute('aria-pressed',String(size==='all'));icon(by('paperWide'),size==='all'?'收小':'放大來讀',size==='all'?'M20 4l-6 6M14 5v5h5M4 20l6-6M5 14h5v5':'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7');
   drawSet(x);drawFoot(x);drawList();faded();by('paperSent').hidden=!open||small||list||going||editing||x.kind==='old'||x.kind==='coming';const whole=!by('paperSent').hidden;card.classList.toggle('sent',whole);drawSent(x);if(whole)void ask();
   if(had&&(had.disabled||!had.checkVisibility()))[by('paperNow'),by('paperTitle')].find(b=>!b.disabled&&b.checkVisibility())?.focus({preventScroll:true}); // A button that goes takes no focus with it.
  }finally{drawing=false;}
 }
 // The pictures of a set, when each of them gets words of its own.
 function drawSet(x){
  const many=Math.max(varied()&&x.kind!=='plain'?Math.min(100,countNow()||1):0,x.v?.texts.length??0,x.run?.texts.length??0),row=by('paperSet');row.hidden=many<2||by('paper').dataset.size==='line'||list;if(row.hidden)return;
  if(row.children.length!==many)row.replaceChildren(...Array.from({length:many},(_,n)=>btn(String(n+1),()=>{const r=run();leave();chosen=r&&n!==(r.now??0)?r:null;live.run=null;set({nth:n||undefined});after();by('paperText').scrollTop=0;},'')));
  const has=n=>x.run?!!x.run.texts[n]:x.v?!!texts(x.v)[n]:x.kind==='ahead'?!!(ahead.texts?.[n]??(!n&&ahead.text)):false;
  [...row.children].forEach((b,n)=>{b.setAttribute('aria-pressed',String(n===(x.run?x.n:nth())));b.classList.toggle('none',!has(n));b.setAttribute('aria-label','第 '+(n+1)+' 張'+(x.run&&n===(x.run.now??0)?'，補寫中':has(n)?'':x.run?'，等待中':'，輪到時才寫'));});
 }
 function drawFoot(x){
  const small=by('paper').dataset.size==='line',foot=by('paperFoot'),pair=by('paperTurn'),live=x.kind==='live',up=LOW.matches&&small&&!!x.late;if(by('paperAgain').parentNode===foot===up)up?by('paperEdit').before(by('paperAgain')):foot.append(by('paperAgain')); // up: all that the foot would have is one button.
  foot.hidden=up||small&&x.kind!=='old'&&x.kind!=='plain'&&!x.late&&!x.failed&&x.kind!=='failed'||editing&&finger.matches;
  if(LOW.matches){if(pair.parentNode===foot)by('paperTitle').after(pair);}else if(pair.parentNode!==foot)foot.prepend(pair); // On a low screen the foot has no room, and the head has.
  if(foot.hidden&&(!LOW.matches||editing)){if(LOW.matches)pair.hidden=true;return;}
  const all=items(),at=where(all),n=all.length,going=!!run();
  const now=Number.isInteger(at)&&at<n?at+1:0;
  const anew=afresh(x);
  by('paperTurn').hidden=n<2&&x.kind!=='old'&&x.kind!=='plain';label(by('paperNow'),(now||'–')+' / '+n);by('paperPrev').disabled=Math.ceil(at)-1<0;by('paperNext').disabled=Math.floor(at)+1>=n;by('paperNow').setAttribute('aria-expanded',String(list));by('paperNow').setAttribute('aria-label','版本 '+(now||'未選')+'，共 '+n+' 版。看全部');
  const ready=fresh&&all.findIndex(i=>i.v?.id===fresh);by('paperFresh').hidden=!(ready>=0)||!fresh;if(fresh&&ready>=0)label(by('paperFresh'),(ready+1)+' 寫好了 ›');
  by('paperHint').hidden=going&&!live||list||!by('paperFresh').hidden&&!by('paperHint').value||x.kind==='plain'||anew;by('paperAgain').hidden=going&&!live||list;by('paperAgain').disabled=going||!can()||busy; // While it is written they keep their room, so nothing moves when it is done. See paper.css.
  const words=!by('paperHint').hidden&&x.kind!=='coming'&&by('paperHint').value.trim();icon(by('paperAgain'),words?'照這樣重寫':anew||x.failed?'再寫一次':'換一種寫法','M19.500 12a7.500 7.500 0 1 1-2.200-5.300L20 9.400M20 4v5.400h-5.400');
 }
 // Whether another writing starts from the sentence again, and no wish goes with it. behind: only settings are others, see view(), so he can still have these words changed.
 const afresh=x=>!!x&&(x.kind==='failed'||!x.behind&&(!!x.kept||x.kind==='old'));
 const picture=v=>{const j=data.jobs.find(j=>j.options?.version===v.id&&j.result?.thumb_url&&!j.folder&&!j.archived_at);return j?.result.thumb_url??'';};
 function drawList(){
  const box=by('paperList');box.hidden=!list;if(!list)return;
  const all=items(),at=where(all),key=JSON.stringify([all.map(x=>[x.v?.id,x.mine?.text,x.hand,x.run?.id,x.ahead,x.v&&picture(x.v)]),at,mark()?.at,mark()?.hand]);if(box.dataset.key===key)return;box.dataset.key=key;
  const row=(num,name,words,size,now,press,src='')=>{const li=document.createElement('li'),b=btn('',press,''),parts=[['b',num],['span',name],['small',words],['i',size]].map(([tag,t])=>{const e=document.createElement(tag);e.textContent=t;return e;});b.append(...parts);if(src){const img=document.createElement('img');img.src=src;img.alt='畫好的圖';img.loading='lazy';b.append(img);}if(now)b.setAttribute('aria-current','true');li.append(b);return li;};
  box.replaceChildren(...all.map((x,i)=>{
   if(x.run)return row(i+1,'補寫中','',' ',i===at,()=>{go(x);draw();});if(x.ahead)return row(i+1,'先寫好的',ahead.text?.slice(0,60)??'',letters(ahead.text?.length??0),i===at,()=>{list=false;draw();});
   if(x.mine)return row(i+1,'你寫的句子，還沒補寫',x.mine.text.replace(/\s+/g,' ').slice(0,60),letters(x.mine.text.length),i===at,()=>{go(x);draw();});
   const t=(x.hand?texts(x.v):x.v.texts),first=t.find(Boolean)??'',before=all[i-1]?.v?.texts.find(Boolean),other=x.v.sentence.trim()!==asks()?'另一句：'+(x.v.typed??x.v.sentence).slice(0,30):'';
   return row(i+1,[x.hand?HOW.hand:howOf(x.v),styleSaid(x.v),baseSaid(x.v)].filter(Boolean).join(' · '),other||(i?differs(first,before):first).slice(0,60),letters(first.length),i===at,()=>{if(x.hand){list=false;draw();}else{go(x);draw();}},x.hand?'':picture(x.v));
  }).reverse(),row('','只用你寫的',asks().slice(0,60),letters(asks().length),mark()?.at===0,()=>{need();go({plain:true});draw();}));
 }

 // ---------- what goes on beside it ----------
 // After a reload, or on another device, the mark still names the writing, and says which sentence it is for: that may not be the one in the box any more.
 const asked=new Set();
 function resume(){
  if(written?.from&&!quietly)bring(); // An older release put the words into the box. They become the first version, and his own sentence stands there again.
  const m=mark();if(!m)return;void fetchSheet(m.sheet);
  if(m.run&&!runs.has(m.sheet)){const g=m.going??{},r={id:m.run,sheet:m.sheet,asks:g.asks??asks(),avoid:g.avoid??avoids(),made:g.made,typed:g.typed??prompt.value.trim(),how:g.how??{},many:g.many??1,kind:g.kind??studio.kind(),state:{state:'wait'},texts:[],sure:[],watch:g.watch??true,at:Date.now(),last:Date.now(),old:m.at||null};runs.set(m.sheet,r);void follow(r);}
  if(runs.get(m.sheet)?.end)arrive();
  if(m.zero&&sheetOf(m.sheet).here){const {zero,...rest}=written;written={...rest,...(rows().length?{at:0}:{})};}
  if(m.of&&rowOf(m.at)){
   const v=rowOf(m.at),s=sheetOf(m.sheet),n=v.texts.indexOf(m.of),done=change=>{written={...written,...change};delete written.of;};
   if(n>=0)done(n?{nth:n}:{});
   else if(!asked.has(m.of)){asked.add(m.of);s.asked=s.here=false;void fetchSheet(m.sheet);} // The picture got its words when it was its turn, so this page may only have the older state.
   else if(s.here){const same=rows().find(x=>x.texts.includes(m.of)),{id,changed:_,hint,stayed,alike,failed,seconds,rounds,...rest}=v;done(same?{at:same.id,nth:same.texts.indexOf(m.of)||undefined}:{at:add({...rest,how:'auto',texts:[m.of]},{}).id});}
  }
 }
 // A draft of an older page: the words stood in the box, and the sentence behind them.
 function bring(){
  if(!written?.from||!written.text||!reviewed()||composing())return;const {text,from,look,own,sheet}=written,now=prompt.value.trim(),hand=now!==text.trim(),as={whole:!own,...(look?{look:true}:{})};
  if(sheet&&!sheetOf(sheet).here)return void fetchSheet(sheet); // The words of a picture that came back may be a version there already.
  written=sheet?{sheet}:null;prompt.value=from;const v=rows().find(v=>v.texts.length===1&&v.texts[0]===now)??(hand?add({...as,how:'hand',texts:[now],from:add({...as,how:'first',texts:[text]}).id}):add({...as,how:'first',texts:[now]}));set({at:v.id,made:toldNow()});after();
 }
 const composing=()=>document.activeElement===prompt&&finger.matches;
 // A sheet that no sentence has any more goes after a minute. Until then a press brings the sentence back with all of its versions. The workbench keeps it as long as a picture or an open sentence names it.
 function watchSheet(){const now=mark()?.sheet??'';if(was&&was!==now){left[was]=Date.now()+GONE;keep(LEFT,left);}was=now;}
 function sweep(){
  const used=new Set(marks().map(m=>m.sheet));
  for(const [id,at] of Object.entries(left)){if(Date.now()<at)continue;if(used.has(id)){left[id]=Date.now()+GONE;keep(LEFT,left);continue;}delete left[id];keep(LEFT,left);sheets.delete(id);runs.delete(id);store();void fetch('/api/words/'+id,{method:'POST',headers:HEAD,signal:AbortSignal.timeout(15000),body:'{"gone":true}'}).catch(()=>{left[id]=Date.now()+GONE;keep(LEFT,left);});}
 }
 // The words of a picture that writes for itself, below the place where it will be. Of a set it writes those of the other pictures too. n: whose words came last. state: what the writer tells of itself, see app/noctq_live.py.
 let job=null;
 function watch(j){
  const id=j?.status==='running'&&(j.options?.expand||/^補寫/.test(j.stage??''))?j.id:'';if(j?.step>0){if(job)job.text='';return '';} // It is being drawn, and the words are done.
  if(!id){if(job&&job.id!==j?.id){job.cut?.abort();job=null;}return job?.text??'';}
  if(job?.id!==id){
   job?.cut?.abort();const mine=job={id,text:'',cut:null,texts:[],n:0,state:{},last:Date.now(),began:0};
   void (async()=>{for(let n=0;n<40&&job===mine&&!mine.end;n++){const cut=mine.cut=new AbortController();try{const r=await fetch('/api/writing/job:'+id,{cache:'no-store',signal:cut.signal});if(!r.ok)throw Error();await lines(r,cut,p=>{if('whole' in p)mine.texts[p.n]=p.whole;else if('add' in p)mine.texts[p.n]=(mine.texts[p.n]??'')+p.add;else if('done' in p||'failed' in p)mine.end=true;if('state' in p){mine.state=p;if(p.ran!==undefined)mine.began=Date.now()-p.ran*1000;}if('n' in p){mine.n=p.n;mine.last=Date.now();mine.text=mine.texts[p.n]??'';}if('n' in p||'state' in p)tellJob();});}catch{}if(job===mine&&!mine.end)await pause(700);}})();
  }
  return job.text;
 }
 let jobAt=0;const tellJob=()=>{jobAt||=requestAnimationFrame(()=>{jobAt=0;const e=by('canvasAsked');if(job?.text&&!e.closest('[hidden]')){const end=e.scrollHeight-e.clientHeight-e.scrollTop<30;label(e,job.text);e.classList.add('writes');if(end)e.scrollTop=e.scrollHeight;}wordsCame();});};
 // What came of them so far, for doing() in board.js.
 function heard(j){
  if(!job||job.id!==j?.id)return null;const {state,helper,text}=job.state,quiet=Date.now()-job.last;
  return {state,model:names(helper),why:text??'',n:job.n,texts:job.texts,ran:job.began?Math.floor((Date.now()-job.began)/1000):0,again:roundOf(job.state),far:n=>farOf(state,n,quiet)};
 }
 // For the island. seen: the card itself is in sight and says it.
 const going=()=>{
  const r=[...runs.values()].find(r=>!r.end),b=data.writing;if(!r&&!b)return null;const n=r?(r.texts[r.now??0]??'').length:0,model=names(r?.state.helper);
  return {...(r&&writerDoes({...r.state,model,n:r.now??0},r.many)||doingAs(r?'補寫排隊中':'補寫中')),far:r?farOf(r.state.state,n,Date.now()-r.last):'',detail:r?stateOf({...r.state,model,at:r.now??0,many:r.many},n):b.typed?.slice(0,40)??'',stopping:!!r?.stopping||!r&&halting===b.id,seen:!!r&&r===run()&&!by('paper').hidden&&by('paper').checkVisibility()};
 };
 function show(){
  const r=[...runs.values()].find(r=>!r.end),b=data.writing,sheet=r?.sheet??b?.sheet,kind=['new','change'].find(k=>studio.box(k).written?.sheet===sheet);
  if(kind&&kind!==studio.kind())studio.goFor(kind);if(kind==='change')studio.goOn?.(true);
  // Its sentence was wiped, or it is one of another device. It comes back, and what stands there now is one that can be turned to.
  if(!kind&&sheet){
   if(stepsBack()&&wordsBack.mark?.sheet===sheet)goBack();
   else{
    const to=r?.kind==='change'&&studio.box('change').slots?.[0]?'change':'new',text=r?.typed??b.typed??'';if(to!==studio.kind())studio.goFor(to);const now=prompt.value.trim();
    if(text)replacePrompt(text,'句子放回來了。',{sheet,run:r?.id??b.id,going:r?goingOf(r):{asks:text,avoid:'',typed:text,watch:true},...(r?.old?{at:r.old}:{}),...(now&&now!==text?{mine:[{text:now,places:noctqPlaces.now()}]}:{})},r?.guests??NO_GUESTS);
   }
  }
  if(size==='line')size='some';if(r&&r.sheet===mark()?.sheet)watches(r,true);after();by('paper').scrollIntoView({block:'nearest'});
 }

 // ---------- the hands ----------
 let due=0;const soon=()=>{due||=requestAnimationFrame(()=>{due=0;const r=run();if(r&&r.watch&&!list)draw();});};
 const grow=()=>{if(view()?.kind==='failed')return;if(avoiding&&LOW.matches){avoiding=false;size='line';}list=false;held='';leave();if(size==='all')return void smaller();if(size==='some'&&!by('paperText').checkVisibility()&&!editing&&narrow.matches)return wide();size=size==='line'?'some':'line';if(size==='some'&&finger.matches&&document.activeElement===prompt)prompt.blur();draw();};
 const smaller=()=>{if(list)list=false;else if(size==='all'){size='some';step(false);}else if(size==='some')size='line';else return false;away(false);leave();draw();return true;};
 const wide=()=>{if(size==='all'||editing)return;size='all';step(true);if(finger.matches&&isField(document.activeElement))document.activeElement.blur();draw();};
 // While he reads on, what stands below the text goes, and it comes back with a stroke the other way or at the end. The text has that room as an empty end then, so it never jumps.
 let from=0;
 function away(on){
  const desk=by('desktop'),card=by('paper');if(desk.hasAttribute('data-away')===on)return;const box=by('paperText'),high=box.clientHeight;
  desk.toggleAttribute('data-away',on);if(on)box.style.paddingBottom=Math.max(0,box.clientHeight-high)+'px';else box.style.paddingBottom='';void card;
 }
 function scrolled(){
  const box=by('paperText'),top=box.scrollTop,end=box.scrollHeight-box.clientHeight-top<box.clientHeight*.12;if(size!=='all'||!narrow.matches||editing)return away(false);
  if(end)away(false);else if(top>from+24)away(true);else if(top<from-6)away(false);if(top<from||top>from+24)from=top;
 }
 const faded=()=>{const box=by('paperText');box.classList.toggle('more',box.scrollHeight-box.clientHeight-box.scrollTop>8);}; // There is more of it below.
 // What the three dots, the right button and a finger that rests on the head offer.
 function deeds(){
  const x=view();if(!x||x.kind==='live')return null;
  const about=x.v?[howOf(x.v),madeOf(x.v,HELPERS[x.v.helper]),letters(x.text.length)].filter(Boolean).join(' · '):'';
  const sent=()=>{open=true;if(size==='line')size='some';by('paperSent').dataset.key='';draw();by('sentBody').scrollTop=0;if(!finger.matches)by('sentOpen').focus({preventScroll:true});};
  return {id:'paperMenu',label:'補寫的做法',groups:[
   [about&&[about,'M12 11v5M12 8h.01M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18',null]],
   [['複製','M9 9h11v11H9zM15 9V4H4v11h5',()=>void copy(x.text,'已複製補寫的字。'),!!x.text],['接著寫長一點','M4 6h16M4 11h16M4 16h8M18 13v7M14.500 16.500h7',()=>void write({more:true}),can()&&!!x.text&&x.kind!=='plain'&&(x.behind||!x.kept&&x.kind!=='old')],['實際送出的字','M4 12h13M12 6l6 6-6 6',sent,!['old','failed','coming'].includes(x.kind)]],
   [['不補寫','M6 6l12 12M18 6L6 18',none]],
  ]};
 }
 // Where the words on the page are none that a wish could go on from, the wish stays in its field until they are there.
 const again=()=>{const x=view(),first=afresh(x),hint=!first&&x?.kind!=='coming'&&by('paperHint').value.trim();if(by('paperAgain').disabled)return;if(hint)by('paperHint').value='';if(finger.matches)by('paperHint').blur();void write(first?{}:hint?{hint}:{other:true});};
 // The way back of a phone makes the card smaller before it leaves the place, so the text over the whole screen is a step of its own.
 let swallow=0;
 const plainState=()=>{const {paper,...state}=history.state??{};return state;};
 function step(on){if(on===!!history.state?.paper)return;if(on){if(narrow.matches)history.pushState({...history.state,paper:1},'');}else{swallow++;history.back();}}
 function stepped(){if(swallow){swallow--;return true;}if(size!=='all'||by('paper').hidden)return false;size='some';away(false);draw();return true;}
 // What was in the card went along with the job.
 function gone(){if(history.state?.paper)history.replaceState(plainState(),'');size='line';list=editing=open=avoiding=false;fresh=held='';failed=null;away(false);draw();}
 function wire(){
  const card=by('paper'),box=by('paperText'),hand=by('paperHand'),hint=by('paperHint');
  if(history.state?.paper)history.replaceState(plainState(),'');by('addsRow').after(by('negativeBox'));by('avoidOpen').onclick=()=>avoid();
  by('writeFirst').onmousedown=e=>e.preventDefault();by('writeFirst').onclick=()=>{prompt.blur();const x=view();if(aheadHere()){size=size==='line'?'some':'line';draw();}else if(x&&(x.kept||!['coming','old','failed'].includes(x.kind)))grow();else void write();}; // The keyboard goes, and what is written has the room.
  by('paperTitle').onclick=grow;by('paperStop').onclick=()=>stop();by('paperEdit').onmousedown=e=>e.preventDefault();by('paperEdit').onclick=edit;noctqMenu.dots(by('paperMore'),deeds);noctqMenu.of(by('paperHead'),deeds);
  by('paperPrev').onclick=()=>turn(-1);by('paperNext').onclick=()=>turn(1);by('paperNow').onclick=()=>{leave();list=!list;if(size==='line')size='some';by('paperList').dataset.key='';draw();by('paperList').scrollTop=0;};by('paperFresh').onclick=()=>{go({v:rowOf(fresh)});draw();};
  by('paperAgain').onmousedown=e=>{if(document.activeElement===hint)e.preventDefault();};by('paperAgain').onclick=again;hint.oninput=()=>draw();hint.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&!e.ctrlKey&&!e.metaKey){e.preventDefault();again();}};
  // The question in the field is there as a whole. Where the letters are too large for it, a shorter one is.
  new ResizeObserver(([e])=>{const letters=e.contentRect.width/parseFloat(getComputedStyle(hint).fontSize);hint.placeholder=letters<3.9?'修改':letters<4.9?'怎麼改？':'想怎麼改？';}).observe(hint);
  // A finger that taps opens the text to read it. A mouse puts the cursor where it pressed.
  box.onclick=e=>{if(!getSelection().isCollapsed)return;if(!finger.matches&&e.pointerType!=='touch'){if(view()?.kind==='live')return;const at=document.caretPositionFromPoint?.(e.clientX,e.clientY)??null;if(at&&box.contains(at.offsetNode)){const r=document.createRange();r.setStart(box,0);r.setEnd(at.offsetNode,at.offset);picksAt=r.toString().length;}edit();}else wide();};
  box.onkeydown=e=>{if(e.key==='Enter'&&view()?.kind!=='live'){e.preventDefault();edit();}};box.addEventListener('scroll',()=>{scrolled();faded();},{passive:true});by('paperWide').onclick=()=>size==='all'?void smaller():wide();
  hand.oninput=()=>{const m=mark(),v=m?.at&&rowOf(m.at);if(!v)return;const all={...m.hand,[nth()]:hand.value};if(hand.value===v.texts[nth()]||!hand.value.trim())delete all[nth()];set({hand:Object.keys(all).length?all:undefined});after();};
  hand.onblur=()=>{if(document.hasFocus())setTimeout(()=>{if(editing&&document.activeElement!==hand)leave();},0);};
  card.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.isComposing){if(editing){leave();box.focus({preventScroll:true});}else if(!smaller())return;e.preventDefault();e.stopPropagation();}else if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.isComposing&&!submit.disabled){e.preventDefault();by('form').requestSubmit(submit);}});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.defaultPrevented&&!e.isComposing&&(list||size==='all')&&!card.hidden&&card.checkVisibility()&&by('setBox').hidden&&!document.querySelector('dialog[open]')&&smaller())e.preventDefault();});
  by('paperTurn').addEventListener('keydown',e=>{const step={ArrowLeft:-1,ArrowRight:1}[e.key];if(!step||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey)return;e.preventDefault();e.stopPropagation();turn(step);});
  // A pull at the head makes the card one size smaller.
  let pulled=null;by('paperHead').addEventListener('pointerdown',e=>{pulled=e.pointerType==='touch'?{y:e.clientY,done:false}:null;});
  by('paperHead').addEventListener('pointermove',e=>{if(pulled&&!pulled.done&&e.clientY-pulled.y>28){pulled.done=true;smaller();}});
  by('paperHead').addEventListener('click',e=>{if(pulled?.done){pulled=null;e.preventDefault();e.stopPropagation();}},true);
  by('sentOpen').onclick=()=>{open=false;draw();if(!finger.matches)by('paperMore').focus({preventScroll:true});};setIcon(by('sentCopy'),'複製送出的字','M9 9h11v11H9zM15 9V4H4v11h5');by('sentCopy').onclick=()=>void copy(sent.said?.text??'','已複製實際送出的字。');
  prompt.addEventListener('focus',()=>{if(size==='all'){size='some';step(false);}away(false);draw();});prompt.addEventListener('blur',()=>setTimeout(draw,0));
  for(const q of [LOW,narrow])q.addEventListener('change',()=>draw());
  addEventListener('online',()=>{rested?.();void pay();});document.addEventListener('visibilitychange',()=>{if(!document.hidden){for(const r of runs.values())if(!r.end&&Date.now()-r.last>SILENT)r.cut?.abort();rested?.();}});
  noctqShared.parts.push({rows:()=>[],news:(out,about)=>{if(out.words===undefined&&!about.moved)return;for(const id of about.moved?[...sheets.keys()]:out.words)if(sheets.has(id))sheets.get(id).asked=false;draw();},answered(){}});
  setInterval(()=>{const r=run();if(r&&r.watch&&!document.hidden)draw();if(job&&!job.end&&!document.hidden)tellJob();sweep();if(!data.writing&&r&&r.off)rested?.();},700);void pay();
 }
 return Object.freeze({draw,wire,picked,settled,version,brings,longest,take,markOf,brought,renews,write,none,alone,anew,avoid,ahead:aheadLines,watch,heard,letters,going,show,halt,begun,smaller,stepped,sent:gone,changes,differs,howOf,stateOf,textsFor,his,meant,unheard});
})();
