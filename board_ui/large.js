'use strict';
// Work on the picture in the viewer. Browsing leaves the editor and its draft alone.
window.noctqLarge=(()=>{
 const by=id=>document.getElementById(id),menu=by('imagePreviewMenu');
 function leave(){
  menu.open=false;detailsSheet.close();imagePreview.close();noctqRead.leave();island?.close();studio.library(false);
  for(const d of document.querySelectorAll('.batch-dialog[open],#diagnoseDialog[open]'))d.close();
 }
 const go=run=>()=>{const j=previewJob;if(!j?.id)return;leave();run(j);};
 const send=body=>go(j=>void sendNow({previous:j.id,...body(j)}));
 // The menu has names under the signs. The row needs only the signs.
 const repeat='M19.500 12a7.500 7.500 0 1 1-2.200-5.300L20 9.400M20 4v5.400h-5.400';
 const SIGNS={
  previewRefine:['放大精修','M11 4l1.800 5.200L18 11l-5.200 1.800L11 18l-1.800-5.200L4 11l5.200-1.800zM18.500 15.500v5M16 18h5'],
  previewRedo:['再畫一張',repeat],
  previewEdit:['改這張','M4 20h4L19 9l-4-4L4 16zM13 7l4 4'],
  previewSimilar:['再畫一張很像的',repeat],
  previewCut:['去背','M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M12 7.500a2.200 2.200 0 1 0 0 4.400 2.200 2.200 0 0 0 0-4.400M8 17.500c0-2.200 1.800-3.500 4-3.500s4 1.300 4 3.500'],
  previewRoot:['從原圖改','M4 5v5h5M4.600 10a8 8 0 1 1-.6 4M12 8v4l3 2'],
  previewSame:['同樣設定','M4 7h9m4 0h3M4 17h3m4 0h9M15 5v4M9 15v4'],
  previewStyle:['借畫風','M12 3.500a8.500 8.500 0 1 0 0 17c1.500 0 2-1 1.600-2.200-.500-1.500.400-2.800 2-2.800h2c1.700 0 2.900-1.300 2.900-3C20.500 7.300 16.700 3.500 12 3.500zM7.800 12.500v.01M9.500 8.300v.01M14.300 7.800v.01'],
  previewGroup:['看整組','M4.500 4.500h6v6h-6zM13.500 4.500h6v6h-6zM4.500 13.500h6v6h-6zM13.500 13.500h6v6h-6z'],
  imageCompare:['對照','M12 4v16M4 6h5v12H4zM15 6h5v12h-5z'],
  previewKeep:['只留這張','M4 12l5 5L20 6'],
  previewTiles:['平鋪','M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z'],
  previewUse:['用寫好的那句改這張','M9 5H5v15h14V5h-4M9 3h6v4H9zM8 12h8M8 16h5'],
  previewInfo:['詳細','M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18m0-10v6m0-9.500v.500'],
  previewTalk:['加入對話','M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-7l-5 4v-4H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z'],
  previewVideo:['做成影片','M3.500 8.500a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3zM10.500 9.500v5l4-2.500z'],
  previewDiagnose:['診斷','M3 12h4l2.500-6 5 12 2.500-6h4'],
  imagePreviewOriginal:['另開原圖','M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5'],
 };
 function sign(id,name=SIGNS[id][0]){
  const b=by(id);b.replaceChildren();setIcon(b,name,SIGNS[id][1]);
  if(menu.contains(b)){const said=document.createElement('span');said.textContent=name;b.append(said);}
 }
 function canUse(j){
  const d=studio.box('change');
  return d.text.trim()?!d.slots[0]||d.intent!=='edit'||d.previous?.id!==j.id:!!noctqApart.last();
 }
 function draw(){
  const j=previewJob,here=!!j?.id&&!j.archived_at,ready=here&&!!j.result,pattern=ready&&j.options?.backdrop==='tile';
  const plain=ready&&!pattern&&!j.result.alpha,size=plain&&j.result.size,to=size&&refineSize(limits.refine,...size);
  const many=here?window.noctqBatchView?.position(j.id)?.[1]??groupAll(familyOf(j),placeOf(j)):0;
  const repeatRefine=ready&&j.options?.refine&&!to;
  by('previewRefine').hidden=!to&&!repeatRefine;
  if(repeatRefine)by('previewRefine').dataset.hint='再精修一次';
  by('previewRefine').ariaLabel=repeatRefine?'再精修一次':'放大精修';
  by('previewRefine').onclick=repeatRefine?go(redo):send(x=>({refine:true,prompt:x.reference_url?'':x.prompt}));
  if(to)by('previewRefine').dataset.hint='放大精修：構圖不變，放大到 '+to.join(' × ')+(PAGE.turboLora?'。約 20 秒。':'。約 1 分鐘。');
  by('previewCut').hidden=!plain;
  by('previewRedo').hidden=by('previewStyle').hidden=!ready;
  // Failed jobs already have their retry in the row. The others can reuse their settings, even while waiting.
  by('previewSame').hidden=!here||j.status==='failed'||!!repeatRefine;
  if(!by('previewSame').hidden)sign('previewSame',redoLabel(j,'同樣設定'));
  by('previewSimilar').hidden=!ready||!noctqRepair.weighs(j);
  by('previewRoot').hidden=!ready||!noctqChain.hasRoot(j);
  by('previewUse').hidden=!ready||!canUse(j);
  by('previewKeep').hidden=!ready||!window.noctqBatchView?.canKeep(j.id);
  by('previewTiles').hidden=!pattern;by('previewTiles').setAttribute('aria-pressed',String(pattern&&menu.open&&!by('previewPattern').hidden));
  by('previewInfo').hidden=!j?.id;
  by('previewTalk').hidden=!ready||!by('previewTalk').onclick;
  by('previewVideo').hidden=!ready||!document.documentElement.dataset.video;
  by('previewDiagnose').hidden=!here||!window.noctqDiagnose;
  by('previewGroup').hidden=many<2||!!window.noctqBatchView?.railed();if(many>1)sign('previewGroup','整組 '+many+' 張');
  const sizes=size?Object.keys(ASPECT_NAMES).filter(r=>extendSize(presets[preset.value],...size,r)):[];
  by('previewExtend').hidden=!sizes.length;
  by('previewRatios').replaceChildren(...sizes.map(r=>{
   const b=btn(r,send(()=>({extend:r})),'button direct');
   b.dataset.hint='延伸到 '+r+'，只補出畫面以外的內容。';b.setAttribute('aria-label','延伸到 '+r);return b;
  }));
  setButton();
 }
 function group(){ // Not when it stands beside the picture already.
  if(window.noctqBatchView.railed())return;const {id}=previewJob,trigger=previewTrigger;
  menu.open=false;imagePreview.close();window.noctqBatchView.openVersions(id,trigger);
 }
 function tile(){
  const box=by('previewPattern');menu.open=false;box.hidden=!box.hidden;
  box.style.backgroundImage=box.hidden?'':'url("'+previewJob.result.url+'")';
  by('previewTiles').setAttribute('aria-pressed',String(!box.hidden));
 }
 function wire(){
  for(const id of Object.keys(SIGNS))sign(id);
  by('previewRedo').dataset.hint='再畫一張：設定不變，換一個種子。少了東西時，會特別交代。';
  by('previewSimilar').dataset.hint='再畫一張很像的：句子和設定都不變，只換種子。';
  by('previewCut').dataset.hint='去背：只留下主體，存成透明 PNG。位置和大小不變。';
  by('previewCut').onclick=send(()=>({backdrop:'none'}));
  by('previewRedo').onclick=go(j=>void drawAgain(j,noctqRepair.weighs(j)?'/api/redraw':'/api/again'));
  by('previewSimilar').onclick=go(j=>void drawAgain(j,'/api/again'));
  by('previewRoot').onclick=go(j=>void noctqChain.fromRoot(j));by('previewSame').onclick=go(redo);
  by('previewStyle').onclick=go(j=>{studio.change(j);by('intentStyle').click();});
  by('previewUse').onclick=go(j=>studio.useHere(j));
  by('previewVideo').onclick=()=>location.assign('/video?from='+previewJob.id);
  by('previewTiles').onclick=tile;
  by('previewInfo').onclick=showDetails;
  by('previewGroup').onclick=by('previewTurn').onclick=by('previewNth').onclick=group;
  menu.addEventListener('toggle',()=>{if(menu.open)draw();});
 }
 // The editor also works with a local photo that has no job yet.
 function tiles(){
  for(const [id,own] of [['refineNow','previewRefine'],['cutoutNow','previewCut']]){
   const b=by(id),holder=document.createElement('span');setIcon(holder,'',SIGNS[own][1]);b.prepend(holder.firstElementChild);
   b.setAttribute('aria-label',SIGNS[own][0]);
   const say=()=>{b.title=b.dataset.hint=b.querySelector('small').textContent||SIGNS[own][0];};say();new MutationObserver(say).observe(b.querySelector('small'),{childList:true,characterData:true,subtree:true});
  }
 }
 return Object.freeze({draw,wire,tiles,leave});
})();
document.addEventListener('DOMContentLoaded',()=>{noctqLarge.wire();noctqLarge.tiles();},{once:true});
