'use strict';
/* One question about a picture that came along: what is it for? The answers are ways that were there before, in four menus.
   Read before board.js, whose names it uses only when it is called. */
const noctqTake=(()=>{
 const by=id=>document.getElementById(id),role=()=>document.querySelector('.v154-roles select');
 const SECOND=[['','看句子'],['person','加進去'],['art','學畫風'],['pose','學姿勢'],['more','其他']];
 let wants=null,asked=null,more=false; // wants: the picture whose look is read as soon as the card is free. asked: the one that is being read.

 function setRole(value){const box=role();if(box.value===value)return;box.value=value;box.dispatchEvent(new Event('change',{bubbles:true}));}
 // With the model for poses the figure is read from the photo and shown, before anything is drawn. Without it, and when it finds nobody, a sentence says the same.
 async function pose(){
  const photo=slots[1]?.file;setRole('pose');draw();if(!photo||by('poseBox').hidden||isBusy())return;
  const list=new DataTransfer();list.items.add(photo);by('poseFile').files=list.files;await by('poseFile').onchange();
  if(regionFile?.pose&&slots[1]?.file===photo){setSlot(1);controls();save();}
 }
 function draw(){
  const row=by('takeRow'),refs=!!slots[0],style=intent==='style',pair=refs&&!style&&!!slots[1],box=role();
  row.hidden=!refs&&!style;if(row.hidden){wants=null;return;}
  if(wants&&(!style||slots[0]!==wants||adoptedStyle))wants=null;
  by('takeAsks').textContent=pair?'第二張拿來':'拿來';by('takeFirst').hidden=pair;by('takeSecond').hidden=!pair;
  if(box){
   if(!pair)more=false;const named=SECOND.some(x=>x[0]===box.value),now=more||!named?'more':box.value,second=by('takeSecond');
   if(!second.children.length)second.replaceChildren(...SECOND.map(([value,name])=>{const b=btn(name,()=>{if(value==='more')more=true;else{more=false;if(value==='pose'){void pose();return;}setRole(value);}draw();},'');b.dataset.pick=value;return b;}));
   for(const b of second.children)b.setAttribute('aria-pressed',String(b.dataset.pick===now));
   document.querySelector('.v154-roles').classList.toggle('aside',now!=='more');
  }
  by('takeWords').disabled=by('describeFull').disabled;
  if(style&&wants)by('intentHint').textContent=reading&&!data.vision?.waits?'正在讀這張的畫風。先寫你想畫什麼。':'顯卡有空就讀這張的畫風。先寫你想畫什麼。';
  if(wants&&!by('describe1').disabled&&!reading)queueMicrotask(()=>{if(wants&&!reading){asked=wants;void describe(0);}});
 }
 // The look was asked for with one press, so it is taken over when it is read. True: this answer needs no window.
 function took(slot,text){
  if(asked!==slot)return false;
  asked=null;if(wants!==slot||intent!=='style'||slots[0]!==slot)return true; // Something else was chosen meanwhile.
  wants=null;touchComposer();adoptedStyle=text;controls(true);count();save();return true; // The row below the picture says it.
 }
 const failed=()=>{if(!asked)return;wants=asked=null;renderIntent();};
 function wire(){
  by('intentStyle').addEventListener('change',()=>{if(slots[0]&&!adoptedStyle){wants=slots[0];draw();}});
  by('takeWords').onclick=()=>by('describeFull').click();
 }
 return Object.freeze({draw,took,failed,wire});
})();
