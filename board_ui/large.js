'use strict';
// Work on the picture in the viewer. Browsing leaves the editor and its draft alone.
window.noctqLarge=(()=>{
 const by=id=>document.getElementById(id);
 function leave(){
  detailsSheet.close();imagePreview.close();noctqRead.leave();island?.close();studio.library(false);window.noctqDiagnose?.leave();
  for(const d of document.querySelectorAll('.batch-dialog[open]'))d.close();
 }
 const go=run=>()=>{const j=previewJob;if(!j?.id)return;leave();run(j);};
 // The signs of what can be done with a picture. The row below it has the first three, and the menu has them all, see desk.js.
 const repeat='M19.500 12a7.500 7.500 0 1 1-2.200-5.300L20 9.400M20 4v5.400h-5.400';
 const SIGNS={
  refine:'M11 4l1.800 5.200L18 11l-5.200 1.800L11 18l-1.800-5.200L4 11l5.200-1.800zM18.500 15.500v5M16 18h5',
  redo:repeat,similar:repeat,edit:'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  cut:'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M12 7.500a2.200 2.200 0 1 0 0 4.400 2.200 2.200 0 0 0 0-4.400M8 17.500c0-2.200 1.800-3.500 4-3.500s4 1.300 4 3.500',
  root:'M4 5v5h5M4.600 10a8 8 0 1 1-.6 4M12 8v4l3 2',
  same:'M4 7h9m4 0h3M4 17h3m4 0h9M15 5v4M9 15v4',
  style:'M12 3.500a8.500 8.500 0 1 0 0 17c1.500 0 2-1 1.600-2.200-.500-1.500.400-2.800 2-2.800h2c1.700 0 2.900-1.300 2.900-3C20.500 7.300 16.700 3.500 12 3.500zM7.800 12.500v.01M9.500 8.300v.01M14.300 7.800v.01',
  group:'M4.500 4.500h6v6h-6zM13.500 4.500h6v6h-6zM4.500 13.500h6v6h-6zM13.500 13.500h6v6h-6z',
  compare:'M12 4v16M4 6h5v12H4zM15 6h5v12h-5z',
  keep:'M4 12l5 5L20 6',
  tiles:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  use:'M9 5H5v15h14V5h-4M9 3h6v4H9zM8 12h8M8 16h5',
  info:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18m0-10v6m0-9.500v.500',
  talk:'M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-7l-5 4v-4H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
  video:'M3.500 8.500a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3zM10.500 9.500v5l4-2.500z',
  diagnose:'M3 12h4l2.500-6 5 12 2.500-6h4',
  original:'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
 };
 function canUse(j){
  const d=studio.box('change');
  return d.text.trim()?!d.slots[0]||d.intent!=='edit'||d.previous?.id!==j.id:!!noctqApart.last();
 }
 function draw(){
  const j=previewJob,here=!!j?.id&&!j.archived_at,ready=here&&!!j.result;
  const size=ready&&j.options?.backdrop!=='tile'&&!j.result.alpha&&j.result.size,to=size&&refineSize(limits.refine,...size);
  const repeatRefine=ready&&j.options?.refine&&!to;
  by('previewRefine').hidden=!to&&!repeatRefine;
  if(repeatRefine)by('previewRefine').dataset.hint='再精修一次';
  by('previewRefine').ariaLabel=repeatRefine?'再精修一次':'放大精修';
  by('previewRefine').onclick=go(repeatRefine?redo:x=>void sendNow({previous:x.id,refine:true,prompt:x.reference_url?'':x.prompt}));
  if(to)by('previewRefine').dataset.hint='放大精修：構圖不變，放大到 '+to.join(' × ')+(PAGE.turboLora?'。約 20 秒。':'。約 1 分鐘。');
  by('previewRedo').hidden=!ready;setButton();
 }
 // How many stand in the group of the picture. 0: it has none, or the group stands beside it already.
 const others=(j=previewJob)=>{if(!j?.id||j.archived_at||window.noctqBatchView?.railed())return 0;const n=window.noctqBatchView?.position(j.id)?.[1]??groupAll(familyOf(j),placeOf(j));return n>1?n:0;};
 function group(){
  if(!others())return;const {id}=previewJob,trigger=previewTrigger;
  imagePreview.close();window.noctqBatchView.openVersions(id,trigger);
 }
 function tile(){
  const box=by('previewPattern');box.hidden=!box.hidden;
  box.style.backgroundImage=box.hidden?'':'url("'+previewJob.result.url+'")';
 }
 function wire(){
  for(const [id,name,sign] of [['previewRefine','放大精修','refine'],['previewRedo','再畫一張','redo'],['previewEdit','改這張','edit']]){by(id).replaceChildren();setIcon(by(id),name,SIGNS[sign]);}
  by('previewRedo').dataset.hint='再畫一張：設定不變，換一個種子。少了東西時，會特別交代。';
  by('previewRedo').onclick=go(j=>void drawAgain(j,noctqRepair.weighs(j)?'/api/redraw':'/api/again'));
  by('previewDots').onclick=()=>noctqDesk.large();
  by('previewTurn').onclick=by('previewNth').onclick=group;
 }
 // The editor also works with a local photo that has no job yet.
 function tiles(){
  for(const [id,own,name] of [['refineNow','refine','放大精修'],['cutoutNow','cut','去背']]){
   const b=by(id),holder=document.createElement('span');setIcon(holder,'',SIGNS[own]);b.prepend(holder.firstElementChild);
   b.setAttribute('aria-label',name);
   const say=()=>{b.title=b.dataset.hint=b.querySelector('small').textContent||name;};say();new MutationObserver(say).observe(b.querySelector('small'),{childList:true,characterData:true,subtree:true});
  }
 }
 return Object.freeze({draw,wire,tiles,leave,group,others,tile,canUse,SIGNS});
})();
document.addEventListener('DOMContentLoaded',()=>{noctqLarge.wire();noctqLarge.tiles();},{once:true});
