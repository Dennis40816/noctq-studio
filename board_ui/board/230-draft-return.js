let stopPending=false,settledAt=0;
// What the box held when it was sent. When that job is stopped or fails, it is put back, unless something new is in the box.
const sentWords=new Map();
let givenBack='';
// known: the job as the page last saw it. A job that left the line can be gone from the list before the answer is here.
function giveBack(id,batch,known){
 const job=data.jobs.find(j=>j.id===id)??known,o=job?.options??{},sent=sentWords.get(id)??sentWords.get(batch)??null;
 // Into the box of its own kind, wherever somebody is by now.
 const box=job&&studio.box(sent?.kind??purpose(job)),here=box?.kind===studio.kind();
 if(!job||box.text.trim()||!sent&&(o.refine||o.redraw_of||o.extend_only||o.cutout_only||o.style_only))return false;
 // Nobody asked for a failure, so settings that were changed since then stay.
 const failed=job.status==='failed'&&!wasStopped(job),text=sent?sent.text:asked(job),same=!failed||sent?.revision===box.revision,mark=sent?sent.written:o.expanded||o.expand?null:{text};
 if(!same&&!text.trim())return false;
 if(here){
  touchComposer();if(!slots[0]&&o.previous){const j=data.jobs.find(x=>x.id===o.previous&&x.result);if(j)draftBox.base(j);}
  if(sent&&same){art=sent.art;artPicked=true;if(sent.slots[0]===slots[0]){size.value=sent.size;backdrop=sent.backdrop;}}
  written=mark;prompt.value=text;
 }else studio.lay({text,written:mark,...(!box.slots[0]&&o.previous?{wants:{id:o.previous,since:0}}:{}),...(sent&&same&&sent.slots[0]===box.slots[0]?{size:sent.size,backdrop:sent.backdrop}:{})});
 if(sent&&same){quantity.value=sent.quantity;if(sent.seed&&!testSeed.value){testSeed.value=sent.seed;noctqChain.borrow(true);}}
 controls(true);count();save();setButton();givenBack=id;
 if(failed)toast(text.trim()?'提示詞已放回輸入框。':'設定已放回。');
 else if(job.status==='failed'&&data.active!==id)island?.ended(job); // The list was faster than the answer to the stop.
 return true;
}
// The words of an earlier job, as they were typed. The settings stay as they are now.
function sayAgain(j){
 if(!j)return;
 const sent=sentWords.get(j.id),text=sent?.text||asked(j),o=j.options??{};
 if(!text||prompt.value===text)return;
 replacePrompt(text,'已放回輸入框。',sent?sent.written:o.expanded||o.expand?null:{text});if(caret())prompt.setSelectionRange(text.length,text.length);
}
const lastWords=()=>data.jobs.find(j=>asked(j)&&!j.options?.redraw_of&&!j.options?.refine);
