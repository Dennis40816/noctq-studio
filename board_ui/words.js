'use strict';
// The words of a picture and of the steps before it: copy them, or put them into the box again with their writing state.
window.noctqWords=(()=>{
 const before=el('wordsBefore'),steps=el('wordsSteps');
 const COPY='M9 9h11v11H9zM5 15H4V4h11v1',PUT='M4 5h16v14H4zM8 9h8M8 13h5',AFTER='M4 5h16M4 10h10M4 15h6m7-2v8m-4-4h8';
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
  ].filter(Boolean);
 }
// END PURE
 const there=part=>{const has=(studio.making()?prompt.value:studio.box(purpose(made)).text).trim();return !!has&&has!==part.text.trim();};
 function take(part,append){
  const job=made;
  noctqRead.leave();studio.toBox(job);
  const old=prompt.value.trimEnd(),on=!!old&&append,text=on?old+'\n'+part.text:part.text;
  replacePrompt(text,on?'已接在後面。':'已放進輸入框。',on&&!part.mark?written:part.mark,on?guests:cameWith(job)); // What had to stay out of that picture comes with its words.
  studio.make(true);if(caret())prompt.setSelectionRange(text.length,text.length);
 }
 // Two signs beside a heading. When there are words in the box already, a small menu asks what becomes of them.
 function deeds(part){
  const one=setIcon(btn('',()=>void copy(part.text,'已複製'+part.name+'文字。'),'ghost inline-icon words-copy'),'複製：'+part.name,COPY);
  const put=setIcon(btn('',()=>there(part)?noctqDesk.menu(put,'輸入框裡已經有字',[[['換掉輸入框裡的字',PUT,()=>take(part,false)],['接在後面',AFTER,()=>take(part,true)]]]):take(part,false),'ghost inline-icon words-put'),'放進輸入框：'+part.name,PUT);
  return [one,put];
 }
 function row(part){
  const node=document.createElement('section'),head=document.createElement('div'),name=document.createElement('h3'),text=document.createElement('p');
  name.textContent=part.name;head.className='words-head';head.append(name,...deeds(part));text.textContent=part.text;text.className='words-text';node.append(head,text);
  return node;
 }
 // Keep the disclosure and the selection across live progress updates.
 function show(job){
  made=job;parts=job?partsOf(job):[];
  const prior=stepsTo(job).slice(0,-1).reverse();
  const earlier=prior.flatMap((j,i)=>{
   const n=prior.length-1-i,name=n?'第 '+n+' 次改':'原圖',all=partsOf(j);
   if(!all.length)all.push({name:saysOf(j),labelOnly:true});
   return all.map(p=>({...p,name:name+'，'+p.name}));
  });
  const now=JSON.stringify(earlier);if(now===key)return;key=now;
  before.replaceChildren(...earlier.map(p=>{
   if(!p.labelOnly)return row(p);
   const heading=document.createElement('h3');heading.textContent=p.name;return heading;
  }));
  steps.hidden=!earlier.length;
 }
 function reset(){key='';made=null;parts=[];steps.open=false;before.replaceChildren();}
 return {show,reset,deeds,of:partsOf,get parts(){return parts;}};
})();
