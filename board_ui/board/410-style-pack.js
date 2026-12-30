// What goes into the file: always the words and the pictures of the look, then the LoRA files and the training that are ticked.
const openPack=(()=>{
 const dialog=el('packDialog'),list=el('packLoras'),whole=el('packTraining'),go=el('packGo'),note=el('packNote');
 let look=null,training=null,files=[],turn=0;
 const size=n=>n>=1e8?Math.round(n/1e6)+' MB':n>=1e6?(n/1e6).toFixed(1)+' MB':n?Math.ceil(n/1e3)+' KB':'';
 const ticked=()=>files.filter(x=>x.box.checked);
 function count(){
  const full=whole.checked&&training,sum=ticked().reduce((n,x)=>n+(x.bytes||0),0)+(full?training.bytes:0);
  go.disabled=!look&&!full;go.textContent='匯出'+(sum?' · 約 '+size(sum):'');note.textContent='';
 }
 whole.onchange=count;
 el('packClose').onclick=()=>dialog.close();
 el('packForm').onsubmit=async e=>{
  e.preventDefault();if(go.disabled)return;
  const mine=turn,loras=ticked().map(x=>x.row);go.disabled=true;note.className='quiet';note.textContent='準備中…';
  try{
   const r=await fetch('/api/style-pack',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({
    ...(look?{name:look.name,text:look.text,soft:!!look.soft,lora:look.lora??null,loras}:{}),training:whole.checked&&training?training.name:null})});
   const out=await r.json().catch(()=>({}));if(!r.ok)throw Error(out.error||'沒有匯出，請再試一次。');
   if(mine!==turn||!dialog.open)return;
   const link=document.createElement('a');link.href=out.url;link.download='';link.click();
   dialog.close();toast('開始下載「'+(look?.name??training.name)+'」。');
  }catch(x){if(mine===turn){count();note.className='error';note.textContent=reason(x,'請再試一次。');}}
 };
 // look: a look of one's own, or null for a training without a result. from: the training to offer, and to tick.
 return async(chosen,from='')=>{
  turn++;look=chosen;training=null;whole.checked=!!from;
  const mine=turn,learned=from?Promise.resolve():readTrained(),asked=fetch('/api/training',{cache:'no-store',signal:AbortSignal.timeout(8000)}).then(r=>r.ok?r.json():{styles:[]}).catch(()=>({styles:[]}));
  const {styles}=await asked;await learned;if(mine!==turn)return;
  files=(look?loraOffers(look):[]).map(file=>{
   const known=trainedFiles.find(x=>x.file===file),away=loraLost(file)||known?.bytes===null,had=look.loras?.find(x=>x.file===file);
   const row=had??withLora({...look,loras:[]},file,{words:known?.text}).loras[0],label=document.createElement('label'),box=document.createElement('input'),name=document.createElement('span'),more=document.createElement('small');
   box.type='checkbox';box.checked=!!had&&!away;box.disabled=away;box.onchange=count;name.textContent=loraName(file,look.name);
   more.className='quiet';more.textContent=away?'不在工作台的資料夾，帶不走':[file===look.lora?'使用中':'',size(known?.bytes)].filter(Boolean).join(' · ');
   label.className='pack-row';label.append(box,name,more);if(!away)sample(label,file,look);return {box,label,bytes:known?.bytes,row:{file,strength:row.strength,text:row.text??'',soft:!!row.soft}};
  });
  list.replaceChildren(...files.map(x=>x.label));el('packLoraBox').hidden=!files.length;
  const names=[from,madeBy(look?.lora??'')?.name,look?.name,...(look?.loras??[]).map(x=>madeBy(x.file)?.name)];
  training=names.map(n=>styles.find(s=>s.name===n&&s.pictures)).find(Boolean)??null;
  el('packTrainingRow').hidden=!training;el('packPictures').textContent=training?training.pictures+' 張 · '+size(training.bytes):'';
  el('packTitle').textContent='匯出「'+(look?.name??from)+'」';el('packAlways').hidden=!look;
  count();dialog.showModal();
 };
})();

