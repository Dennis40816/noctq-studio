'use strict';
/* A picture that is pasted on the main page, or dropped anywhere on it. Read after board.js, whose names it uses.
   The page never decides alone what it is for: while files are dragged two fields ask, and after a paste a message offers the other use.
   The conversation and every window take their pictures themselves, see talk.js. */
(()=>{
 const fields=el('dropFields'),carries=e=>!!e.dataTransfer?.types?.includes('Files'),alone=()=>!document.querySelector('dialog[open]');
 const USES={
  second:['當參考圖','M4 6.500h10v10H4zM17 9.500h3v10H10v-1.500'],base:['換成改這張','M4 8h13l-3-3M20 16H7l3 3'],
  change:['改這張圖','M4 20h4L19 9l-4-4L4 16zM13 7l4 4'],look:['學它的畫風','M12 3.500a8.500 8.500 0 1 0 0 17c1.500 0 2-1 1.600-2.200-.500-1.500.400-2.800 2-2.800h2c1.700 0 2.900-1.300 2.900-3C20.500 7.300 16.700 3.500 12 3.500zM7.800 12.500v.01M9.500 8.300v.01M14.300 7.800v.01'],
 };

 // ---- the draft of before, and the screen of before. Words that were typed since then stay one press away.
 function memory(){
  const draft=snapshotDraft(),was=studio.current(),wall=studio.onWall(),writing=studio.making();
  return ()=>{
   const typed=prompt.value,mark=written,came=guests;putDraft(draft);if(typed.trim()&&typed!==draft.text)wordsBack={text:typed,mark,guests:came,now:draft.text,undone:true};
   const j=data.jobs.find(x=>x.id===was);if(wall)studio.toWall();else if(j)studio.show(j);if(writing)studio.make(true);fitWriting();
  };
 }
 const undo=back=>()=>{back();toast('已復原。');};
 function change(f,look=false,back=studio.home()||!slots[0]?null:memory()){
  const area=!!regionFile,worn=artBefore;addFile(0,f);if(slots[0]?.file!==f)return; // It was no picture, and the page says so.
  if(look)el('intentStyle').click();
  if(back)toast('底圖換成新的這張'+(area?'，舊選區已移除':'')+(!worn&&artBefore?'，畫風先收起來':'')+'。',undo(back));
 }
 // offer: nobody was asked, so the message has the other use.
 function second(f,offer=false){
  // It helps the picture on the screen. What waits for another one is put away first, as the bar below the picture does it.
  if(!studio.making())studio.begin();
  const had=slots[1],back=memory();addFile(1,f);if(slots[1]?.file!==f)return;studio.make(true);
  if(had)toast('參考圖換成新的這張。',undo(back));else if(offer)toast('已當參考圖。',()=>{back();change(f);},'換成改這張');else toast('已當參考圖。',undo(back));
 }
 function two([base,other]){
  if(!valid(base)||!valid(other)){err('請選每張 20 MiB 以下的 PNG、JPG 或 WebP。');return;}
  const back=studio.home()||!slots[0]?null:memory();addFile(0,base);addFile(1,other);if(back)toast('底圖和參考圖都換了。',undo(back));
 }
 function take(files,use=''){
  if(files.length>2)return err('一次最多兩張。');
  studio.library(false);if(files.length===2)return two(files);
  if(use==='second'||!use&&studio.changes())second(files[0],!use);else change(files[0],use==='look');
 }

 // ---- pasted. A table comes with a picture of itself, and its words are what is meant.
 document.addEventListener('paste',e=>{
  const files=[...e.clipboardData?.files??[]];
  if(!files.length||e.defaultPrevented||e.clipboardData.types.includes('text/plain')||!alone()||!el('talk').hidden)return;
  e.preventDefault();take(files);
 });

 // ---- dragged. Without the two fields, as on a phone, it is the same as a paste.
 let ends=0;const LOST=1500; // Some browsers say nothing when a drag is called off.
 const hide=()=>{clearTimeout(ends);fields.hidden=true;fields.replaceChildren();};
 function show(){
  clearTimeout(ends);ends=setTimeout(hide,LOST);if(!fields.hidden)return;
  fields.replaceChildren(...(studio.changes()?['second','base']:['change','look']).map(use=>{
   const half=document.createElement('div'),card=document.createElement('div'),name=document.createElement('strong');
   half.dataset.use=use;name.textContent=USES[use][0];card.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+USES[use][1]+'"/></svg>';card.append(name);half.append(card);
   half.addEventListener('drop',e=>{const files=[...e.dataTransfer?.files??[]];e.preventDefault();hide();if(files.length)take(files,use);});
   return half;
  }));
  fields.style.right=el('talk').hidden?'':innerWidth-el('talk').getBoundingClientRect().left+'px'; // The conversation beside the page takes its own.
  fields.hidden=false;
 }
 for(const kind of ['dragenter','dragover'])window.addEventListener(kind,e=>{
  if(!carries(e)||!alone()||narrow.matches||finger.matches)return;show();
  for(const half of fields.children){const r=half.getBoundingClientRect();half.classList.toggle('over',e.clientX>=r.left&&e.clientX<r.right);}
 });
 window.addEventListener('dragleave',e=>{if(!e.relatedTarget)hide();});
 for(const kind of ['drop','dragend','blur'])window.addEventListener(kind,hide);
 const page=el('desktop');
 page.addEventListener('dragover',e=>{if(!e.defaultPrevented&&carries(e)){e.preventDefault();page.classList.add('drag');}});
 page.addEventListener('dragleave',e=>{if(!page.contains(e.relatedTarget))page.classList.remove('drag');});
 page.addEventListener('drop',e=>{
  page.classList.remove('drag');const files=[...e.dataTransfer?.files??[]];if(e.defaultPrevented||!files.length)return;
  e.preventDefault();take(files);
 });
})();
