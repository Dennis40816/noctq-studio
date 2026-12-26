'use strict';
// What can be done with the picture in the large view. The canvas already knows how: the large view closes, the same picture lies on the canvas,
// and its own button is pressed there. So both places always do the same, and what comes next is seen.
window.noctqLarge=(()=>{
 const by=id=>document.getElementById(id),menu=by('imagePreviewMenu');
 const leave=()=>{menu.open=false;imagePreview.close();noctqRead.leave();if(!by('history').hidden)by('historyClose').click();for(const d of document.querySelectorAll('.batch-dialog[open],#diagnoseDialog[open]'))d.close();};
 const go=run=>()=>{const j=previewJob;if(!j?.id)return;leave();studio.show(j);run(j);};
 // The size that the picture has after it was made larger, or null when that cannot be done with it.
 const larger=j=>j?.id&&!j.archived_at&&!j.result.alpha&&j.options?.backdrop!=='tile'&&j.result.size?refineSize(limits.refine,...j.result.size):null;
 // Every deed is a sign with its name below it.
 const SIGNS={
  previewRefineDeed:['放大精修','M11 4l1.800 5.200L18 11l-5.200 1.800L11 18l-1.800-5.200L4 11l5.200-1.800zM18.500 15.500v5M16 18h5'],
  previewAgain:['再畫一張','M19.500 12a7.500 7.500 0 1 1-2.200-5.300L20 9.400M20 4v5.400h-5.400'],
  previewCut:['去背','M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M12 7.500a2.200 2.200 0 1 0 0 4.400 2.200 2.200 0 0 0 0-4.400M8 17.500c0-2.200 1.800-3.500 4-3.500s4 1.300 4 3.500'],
  previewRoot:['從原圖改','M4 5v5h5M4.600 10a8 8 0 1 1-.6 4M12 8v4l3 2'],
  previewSame:['同樣設定','M4 7h9m4 0h3M4 17h3m4 0h9M15 5v4M9 15v4'],
  previewStyle:['借畫風','M12 3.500a8.500 8.500 0 1 0 0 17c1.500 0 2-1 1.600-2.200-.500-1.500.400-2.800 2-2.800h2c1.700 0 2.900-1.300 2.900-3C20.500 7.300 16.700 3.500 12 3.500zM7.800 12.500v.01M9.500 8.300v.01M14.300 7.800v.01'],
  previewGroup:['看整組','M4.500 4.500h6v6h-6zM13.500 4.500h6v6h-6zM4.500 13.500h6v6h-6zM13.500 13.500h6v6h-6z'],
  previewInfo:['提示詞','M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18m0-10v6m0-9.500v.500'],
  previewTalk:['加入對話','M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-7l-5 4v-4H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z'],
  previewDiagnose:['診斷','M3 12h4l2.500-6 5 12 2.500-6h4'],
  imagePreviewOriginal:['另開原圖','M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5'],
 };
 const sign=(id,name=SIGNS[id][0])=>{const b=by(id),said=document.createElement('span');said.textContent=name;b.replaceChildren();setIcon(b,name,SIGNS[id][1]).append(said);};
 function draw(){
  const j=previewJob,here=!!j?.id&&!j.archived_at,plain=here&&!j.result.alpha&&j.options?.backdrop!=='tile',to=larger(j),many=here?groupAll(familyOf(j),placeOf(j)):0;
  for(const id of ['previewRefine','previewRefineDeed'])by(id).hidden=!to;
  if(to)by('previewRefineDeed').title=by('previewRefine').title='放大精修：構圖不變，放大到 '+to.join(' × ');
  by('previewCut').hidden=!plain;by('previewAgain').hidden=by('previewRedo').hidden=by('previewStyle').hidden=by('previewSame').hidden=by('previewInfo').hidden=by('previewTalk').hidden=by('previewDiagnose').hidden=!here;
  by('previewRoot').hidden=!here||!noctqChain.hasRoot(j);
  by('previewGroup').hidden=many<2;if(many>1)sign('previewGroup','整組 '+many+' 張');
  const sizes=plain&&j.result.size?Object.keys(ASPECT_NAMES).filter(r=>extendSize(presets[preset.value],...j.result.size,r)):[];
  by('previewExtend').hidden=!sizes.length;by('previewRatios').replaceChildren(...sizes.map(r=>btn(r,go(x=>void sendNow({previous:x.id,extend:r})),'button direct')));setButton();
 }
 const group=()=>{const {id}=previewJob;leave();window.noctqBatchView.openVersions(id,by('canvasVersions'));};
 function wire(){
  for(const id of Object.keys(SIGNS))sign(id);
  setIcon(by('previewRefine'),...SIGNS.previewRefineDeed);setIcon(by('previewRedo'),...SIGNS.previewAgain);setIcon(by('previewEdit'),'改這張','M4 20h4L19 9l-4-4L4 16zM13 7l4 4');
  by('previewRefine').onclick=by('previewRefineDeed').onclick=go(()=>by('refineNow').click());
  by('previewCut').onclick=go(()=>by('cutoutNow').click());by('previewAgain').onclick=by('previewRedo').onclick=go(()=>by('canvasAgain').click());
  by('previewRoot').onclick=go(()=>by('fromRoot').click());by('previewSame').onclick=go(j=>redo(j));
  by('previewStyle').onclick=go(j=>{studio.change(j);by('intentStyle').click();});
  by('previewInfo').onclick=go(()=>studio.info(true));
  by('previewGroup').onclick=by('previewTurn').onclick=group;
  menu.addEventListener('toggle',()=>{if(menu.open)draw();});
 }
 // The menu of the canvas has the same signs. What a deed does is said when it is held, and to a reader.
 function tiles(){
  for(const [id,own] of [['refineNow','previewRefineDeed'],['cutoutNow','previewCut'],['fromRoot','previewRoot'],['deedTalk','previewTalk'],['canvasDiagnose','previewDiagnose'],['sameAgain','previewAgain']]){
   const b=by(id),holder=document.createElement('span');setIcon(holder,'',SIGNS[own][1]);b.prepend(holder.firstElementChild);
   const say=()=>{b.title=b.querySelector('small').textContent;};say();new MutationObserver(say).observe(b.querySelector('small'),{childList:true,characterData:true,subtree:true});
  }
 }
 return Object.freeze({draw,wire,tiles});
})();
document.addEventListener('DOMContentLoaded',()=>{noctqLarge.wire();noctqLarge.tiles();},{once:true});
