'use strict';
// The reader shows the words once. Its copy and reuse controls share these parts and their writing state.
window.noctqWords=(()=>{
 const list=el('wordsList'),after=el('wordsAfter'),before=el('wordsBefore'),steps=el('wordsSteps');
 const COPY='M9 9h11v11H9zM5 15H4V4h11v1';
 let made=null,parts=[],key='';
// BEGIN PURE
 function partsOf(job){
  const o=job.options??{};
  if(o.style_only){const text=o.style_details?.trim();return text?[{name:'補寫後的',text,mark:{text,look:true}}]:[];}
  // The page supplies these requests itself. They are not the person's words.
  const said=o.refine||o.extend_only||o.cutout_only?'':asked(job).trim();
  const long=o.expanded&&job.prompt!==asked(job)?job.prompt.trim():'';
  return [
   said&&{name:'你寫的',text:said,mark:o.expanded||o.expand?null:{text:said}},
   long&&{name:'補寫後的',text:long,mark:{text:long}},
   said&&long&&{name:'兩段一起',text:said+'\n\n'+long,mark:{text:said+'\n\n'+long},note:'你寫的在前面，補寫的接在後面。'},
  ].filter(Boolean);
 }
// END PURE
 const there=()=>!!(studio.making()?prompt.value:studio.box(purpose(made)).text).trim();
 function take(part,append){
  const job=made;
  noctqRead.leave();studio.toBox(job);
  const old=prompt.value.trimEnd(),on=!!old&&append,text=on?old+'\n'+part.text:part.text;
  replacePrompt(text,on?'已接在後面。':'已放進輸入框。',on&&!part.mark?written:part.mark);
  studio.make(true);if(caret())prompt.setSelectionRange(text.length,text.length);
 }
 function label(){
  for(const b of before.querySelectorAll('.words-append'))b.hidden=after.checked;
  for(const b of document.querySelectorAll('#readDialog .words-put')){
   b.textContent=after.checked?'接在後面':'放進輸入框';
   b.title=b.textContent+'：'+b.dataset.name;b.setAttribute('aria-label',b.title);
  }
 }
 function row(part,earlier=false){
  const node=document.createElement('section'),head=document.createElement('div'),name=document.createElement('h3'),size=document.createElement('span');
  const put=btn('',()=>take(part,after.checked),'button words-put'),one=btn('',()=>void copy(part.text,'已複製'+part.name+(part.note?'。':'文字。')),'ghost inline-icon');
  setIcon(one,'複製：'+part.name,COPY);
  name.textContent=part.name;size.textContent=part.text.length.toLocaleString()+' 字';size.className='quiet';head.className='words-head';
  put.dataset.name=part.name;head.append(name,size,one,put);node.append(head);
  if(earlier&&there())head.append(setIcon(btn('',()=>take(part,true),'ghost words-append'),'接在後面：'+part.name,'M4 5h16M4 10h10M4 15h6m7-2v8m-4-4h8'));
  if(earlier||part.note){
   const p=document.createElement('p');p.textContent=part.note??part.text;p.className=part.note?'quiet':'words-text';node.append(p);
  }
  return node;
 }
 // Keep the disclosure, selection and append choice across live progress updates.
 function show(job){
  made=job;
  const current=job?partsOf(job):[],prior=stepsTo(job).slice(0,-1).reverse();
  const earlier=prior.flatMap((j,i)=>{
   const n=prior.length-1-i,name=n?'第 '+n+' 次改':'原圖';
   const all=partsOf(j).filter(p=>!p.note);
   if(!all.length)all.push({name:saysOf(j),labelOnly:true});
   return all.map(p=>({...p,name:name+'，'+p.name}));
  });
  const has=!!job&&there(),now=JSON.stringify([current,earlier,has]);
  if(now===key)return;
  key=now;parts=current;
  el('wordsAfterRow').hidden=!has||!parts.length;if(!has)after.checked=false;
  list.replaceChildren(...parts.map(p=>row(p)));
  before.replaceChildren(...earlier.map(p=>{
   if(!p.labelOnly)return row(p,true);
   const heading=document.createElement('h3');heading.textContent=p.name;return heading;
  }));
  label();steps.hidden=!earlier.length;steps.open=!parts.length&&!steps.hidden;
  el('wordsNone').hidden=!!parts.length||!steps.hidden;
 }
 function reset(){
  key='';made=null;parts=[];after.checked=false;steps.open=false;list.replaceChildren();before.replaceChildren();
 }
 after.onchange=label;
 setIcon(el('previewCopy'),'複製或再用這些字',COPY);
 el('previewCopy').onclick=()=>noctqRead.from(previewJob,true);
 el('infoWords').onclick=()=>noctqRead.from(everyJob().find(j=>j.id===studio.current()),true);
 return {show,reset,of:partsOf,get parts(){return parts;}};
})();
