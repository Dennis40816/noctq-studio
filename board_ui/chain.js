'use strict';
/* Changes add up: what a picture grew from, which part was circled last, and a seed that was only borrowed.
   Read before board.js. It uses the names of board.js only when it is called. */
const noctqChain=(()=>{
 const by=id=>document.getElementById(id);
 // The jobs that were sent with this very base picture. A file of the person has no number of its own.
 const sentWith=new WeakMap(),files=new Map(); // files: {id of a picture: the file it was made from}, while the page is open
 function sent(slot,id){if(!slot)return;sentWith.set(slot,(sentWith.get(slot)??new Set()).add(id));if(slot.file)files.set(id,slot.file);}
 const keep=slot=>sentWith.get(slot),back=(slot,ids)=>{if(slot&&ids)sentWith.set(slot,ids);};
 // Was this picture made from the base in the box? A second try and every one of a series count too.
 function grew(j){
  const o=j?.options??{},ids=slots[0]&&sentWith.get(slots[0]);if(!j||!slots[0]||j.result?.behind)return false;
  if(previous)return [o.previous,o.redraw_of].includes(previous.id);
  return !!ids&&[j.id,o.redraw_of,...(seriesOf(j)?.ids??[])].some(id=>ids.has(id));
 }

 // ---- a sentence that is sent while the change before it is still being drawn. It goes on with what that one brings, see noctq_onward.py.
 let split=null; // The change that the person does not want to go on with.
 function awaited(){ // The newest change of this base that has no picture yet. Another way for a base that changed nothing is one too, see noctq_ladder.py.
  if(intent!=='edit'||!slots[0]||pin===true)return null;
  const mine=sentWith.get(slots[0]),ids=[data.active,...lineNow().map(x=>x.id)].filter(Boolean).reverse();
  return ids.find(id=>{const o=data.jobs.find(j=>j.id===id)?.options;return mine?.has(id)||!!previous&&!!o&&[o.previous,o.after,o.ladder?.root].includes(previous.id);})??null;
 }
 const asked=id=>data.jobs.find(j=>j.id===id)?.options?.ladder?.root??id; // The ways follow one another, and a choice about the change is meant for all of them.
 const after=()=>{const id=awaited();return asked(id)===split?null:id;};
 function drawAfter(){
  const id=awaited(),row=by('afterRow'),on=asked(id)!==split;row.hidden=!id;if(!id)return;
  by('afterSays').textContent=on?'接在上一句後面':'和上一句分開改';by('afterFlip').textContent=on?'分開改':'接在後面';
 }

 // ---- the part that was circled. It is used once, and can be put on the next picture of the same size.
 let last=null;
 const plain=file=>file.pose?new File([file],file.name,{type:file.type}):file; // A posture belongs to the one change it was made for.
 const circled=(file,reach,size)=>{last={file:plain(file),reach,size:size.join()};};
 const fits=()=>!!last&&!!slots[0]&&intent==='edit'&&last.size===baseSize().join();
 function sameSpot(){
  if(!fits())return;touchComposer();regionFile=last.file;by('regionReach').checked=last.reach;by('regionClear').hidden=false;by('regionStatus').textContent='只重畫上次圈的地方。';
  controls(true);save();
 }
 const offer=()=>{by('regionAgain').hidden=!!regionFile||!fits();};

 // ---- from the first picture on
 const rootOf=j=>stepsTo(j)[0],hasRoot=j=>{const first=rootOf(j);return first!==j||!!first.reference_url;};
 async function fromRoot(j){
  let first=rootOf(j);
  try{
   if(first.options?.previous){ // The page has only the newer ones of the group.
    const r=await fetch('/api/families/'+familyOf(j),{cache:'no-store',signal:AbortSignal.timeout(12000)}),all=r.ok?(await r.json()).jobs??[]:[];
    for(let at=first,seen=new Set();at&&!seen.has(at.id);at=all.find(x=>x.id===at.options?.previous)){seen.add(at.id);first=at;}
    await wholeFamily(familyOf(j)).catch(()=>{}); // From now on it has them.
   }
   // It began with a photo of one's own, which the workbench has kept. The file itself is better, as long as the page has it.
   if(first.reference_url&&!first.options?.previous){
    const own=files.get(first.id),file=own??await priorFile(first.reference_url,'原圖.png'),before=snapshotDraft();
    studio.goFor('change');addFile(0,file);if(slots[0]?.file!==file)return;
    if(!first.options?.region_mask&&!first.reference2_url)reuse={id:first.id,slots:[...slots],region:null}; // So they stay one group.
    toast(own?'從原圖改。':'從原圖改，用的是存下來的那張。',()=>{putDraft(before);toast('已復原原本的底圖。');},'改回來');caret();return;
   }
   if(!first.result?.url||first.missing)throw Error('原圖的檔案不在了。');
   if(data.jobs.some(x=>x.id===first.id&&!x.archived_at))studio.show(first);
   asPrevious(first,true);
  }catch(e){toastError('沒有找到原圖。'+reason(e,'請再試一次。'));}
 }

 // ---- a seed that came with the settings of a picture counts once. One that was typed stays.
 let lent=false;
 const borrow=on=>{lent=on;},lentNow=()=>lent;
 function spent(){if(!lent)return;lent=false;testSeed.value='';renderSeed();}
 function wire(){
  by('afterFlip').onclick=()=>{const id=asked(awaited());split=split===id?null:id;touchComposer();drawAfter();};
  by('regionAgain').onclick=()=>{by('regionPanel').open=false;sameSpot();};
  by('regionPanel').addEventListener('toggle',offer);
 }
 return Object.freeze({sent,keep,back,grew,circled,fits,sameSpot,hasRoot,fromRoot,borrow,lentNow,spent,after,drawAfter,wire});
})();
