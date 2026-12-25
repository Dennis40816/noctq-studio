/* The words of a picture, to take along: what the person wrote, what was written from it, or both.
   Each of them can be copied, or put into the box for the next picture. Phone and desktop share this window. */
(() => {
 'use strict';
 const dialog=el('wordsDialog'),list=el('wordsList'),after=el('wordsAfter'),before=el('wordsBefore'),steps=el('wordsSteps');
 const COPY='M9 9h11v11H9zM5 15H4V4h11v1';
 let made=null;
 // Only for what is a step before the picture itself: what was asked for there.
 const nameOf=(n,all)=>!n?'原圖':'第 '+n+' 次改';
 // mark: what the box remembers with these words. Words that were written already are not written once more.
 function partsOf(job){
  const o=job.options??{};
  // Without any words the job only has a name for itself. What was sent is the description of the style.
  if(o.style_only){const text=o.style_details?.trim();return text?[{name:'補寫後的',text,mark:{text,look:true}}]:[];}
  const own=asked(job).trim(),long=o.expanded&&job.prompt!==asked(job)?job.prompt.trim():'';
  // The page itself put these words there, so they are nobody's request.
  const said=o.refine||o.extend_only||o.cutout_only?'':own;
  return [
   said&&{name:'你寫的',text:said,mark:o.expanded||o.expand?null:{text:said}},
   long&&{name:'補寫後的',text:long,mark:{text:long}},
   said&&long&&{name:'兩段一起',text:said+'\n\n'+long,mark:{text:said+'\n\n'+long},note:'你寫的在前面，補寫的接在後面。'},
  ].filter(Boolean);
 }
 function take(part){
  studio.library(false);studio.info(false);studio.toBox(made); // They go where words of their kind have their box.
  const old=prompt.value.trimEnd(),on=!!old&&after.checked,text=on?old+'\n'+part.text:part.text;
  dialog.close();if(imagePreview.open)imagePreview.close();document.querySelector('.batch-dialog[open]')?.close();
  replacePrompt(text,on?'已接在後面。':'已放進輸入框。',on&&!part.mark?written:part.mark);
  studio.make(true);
  if(!narrow.matches){prompt.focus();prompt.setSelectionRange(text.length,text.length);} // On a phone the keyboard stays away until somebody wants to type.
 }
 function row(part){
  const node=document.createElement('section'),head=document.createElement('div'),name=document.createElement('h3'),size=document.createElement('span'),words=document.createElement('p');
  const put=btn('',()=>take(part),'button words-put'),one=btn('',()=>void copy(part.text,'已複製'+part.name+(part.note?'。':'文字。')),'button inline-icon');
  setIcon(one,'複製：'+part.name,COPY);name.textContent=part.name;size.textContent=part.text.length.toLocaleString()+' 字';size.className='quiet';head.className='words-head';
  put.dataset.name=part.name;head.append(name,size,one,put);words.className='words-text';words.textContent=part.note??part.text;words.classList.toggle('quiet',!!part.note);
  node.append(head,words);
  if(!part.note){
   const more=btn('全文',()=>{const open=words.classList.toggle('open');more.textContent=open?'收起':'全文';more.setAttribute('aria-expanded',String(open));},'text-action');
   more.setAttribute('aria-expanded','false');more.hidden=true;node.append(more);
   new ResizeObserver(()=>{if(!words.classList.contains('open'))more.hidden=words.scrollHeight<=words.clientHeight+2;}).observe(words);
  }
  return node;
 }
 // Something is written already in the box that these words go to.
 const there=()=>!!(studio.making()?prompt.value:studio.box(purpose(made)).text).trim();
 function label(){
  const on=there()&&after.checked;
  for(const b of dialog.querySelectorAll('.words-put')){b.textContent=on?'接在後面':'放進輸入框';b.setAttribute('aria-label',b.textContent+'：'+b.dataset.name);}
 }
 function open(job){
  if(!job||dialog.open)return;
  made=job;after.checked=false;el('wordsAfterRow').hidden=!there();
  const all=stepsTo(job),earlier=all.slice(0,-1).map((j,n)=>({job:j,name:nameOf(n,all)})).reverse();
  list.replaceChildren(...partsOf(job).map(row));
  before.replaceChildren(...earlier.flatMap(({job:j,name})=>partsOf(j).filter(p=>!p.note).map(p=>row({...p,name:name+'，'+p.name}))));
  steps.hidden=!before.children.length;steps.open=!list.children.length;
  el('wordsNone').hidden=!!list.children.length||!steps.hidden;
  label();dialog.showModal();dialog.scrollTop=0;
 }
 after.onchange=label;
 dialog.addEventListener('close',()=>{made=null;list.replaceChildren();before.replaceChildren();});
 // The place that opens it: an icon where the words stand, or a button with a name.
 function wire(button,job,icon=true){
  if(icon)setIcon(button,'複製或再用這些字',COPY);
  button.onclick=()=>open(job());
 }
 const shown=()=>everyJob().find(j=>j.id===studio.current());
 window.noctqWords={open,wire,of:partsOf,job:()=>made};
 wire(el('previewCopy'),()=>previewJob);
 wire(el('infoWords'),shown,false);
})();
