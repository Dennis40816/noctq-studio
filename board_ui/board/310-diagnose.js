// The new words of a diagnosis go into the box with the picture that they are for, see diagnose.js. One press takes all of it back.
// name, id, of, family: which picture. Without an id a new picture is drawn. What was chosen for the quality, the seed and the number of pictures stays.
async function takeNext(text,{name='',id='',of='',family=''}={}){
 if(id&&!data.jobs.some(j=>j.id===id))await wholeFamily(family).catch(()=>{}); // It is older than what is loaded.
 let file=null,job=id&&of==='result'?data.jobs.find(j=>j.id===id&&j.result&&!j.missing&&!j.archived_at):null,gone='';
 if(id&&!job)try{if(of==='result')throw Error();file=await priorFile('/'+of+'/'+id,name+'.png');}catch{gone=name;}
 const before=snapshotDraft(),was=studio.current(),wall=studio.onWall(),writing=studio.making();
 const change=!!(job||file||gone&&slots[0]&&!studio.home());studio.goFor(change?'change':'new');const other=studio.box(change?'new':'change'),mine=snapshotDraft(),area=!!regionFile;epoch++; // Each kind has its own sentence, and the other one is not touched.
 // The words are written for this one picture. A second picture and a wider format of an older draft would make another edit of it.
 const rest=!id||gone?[]:[slots[1]&&'參考圖',size.value&&'延伸的範圍'].filter(Boolean);if(rest.length){setSlot(1);el('file2').value='';size.value='';}
 if(job){intent='edit';pin=null;setBase(job,true);studio.show(job);}
 else if(file){
  // The job that brought this picture still has it, so the new one stays in its group. That needs a job without a second picture or an area.
  const from=data.jobs.find(j=>j.id===id);previous=pin=null;intent='edit';setSlot(0,file);slots[0].look=null;layAside();
  if(from&&!from.reference2_url&&!from.options?.region_mask)reuse={id,slots:[...slots],region:null};
 }else if(!change)intent='edit';
 putWords(text,{text});controls(true);count();save();
 studio.library(false);studio.info(false);if(file)studio.source();else studio.make(true);
 if(caret())prompt.setSelectionRange(text.length,text.length);
 toast((gone?after(gone)+(change?'已經不在，底圖沒有換。文字已放進輸入框。':'已經不在。文字已放進輸入框，會畫新圖。'):name?'已放進輸入框，底圖是'+name+'。還沒開始畫。':'已放進輸入框，會畫新圖。還沒開始畫。')+(rest.length?'原本的'+rest.join('和')+'先拿掉了。':'')+(area&&!regionFile?'舊選區已移除。':''),back);
 el('form').addEventListener('submit',()=>{if(undoAction===back)hideToast();},{once:true}); // Now it is drawn.
 // The draft of before, and the screen of before: all pictures, the one that was looked at, or the box.
 function back(){
  putDraft(mine);studio.lay(other);
  if(before.kind==='new')studio.goFor('new');else{const j=data.jobs.find(j=>j.id===was);if(wall)studio.toWall();else if(j)studio.show(j);if(writing)studio.make(true);}
  toast('已復原原本的草稿。');
 }
}
