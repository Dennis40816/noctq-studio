// While a picture is edited, the base picture is the finished one on the canvas, unless the person keeps it.
// pin: true or false is the person's own choice. null leaves it to the page: a file they brought stays until the picture made from it is there, a finished picture does not.
let pin=null;
const pinned=()=>pin??ownPhoto(slots[0]);

function setBase(j,keepView){previous={id:j.id,url:j.result.url};setSlot(0,null,'沿用歷史成品',j.result.url,keepView,j.result);slots[0].look=lookOf(j);return wearLook(j);}
const undoBase=before=>()=>{putDraft(before);toast('已復原原本的底圖。');};
function asPrevious(j,keepView=false){
 studio.goFor('change');
 const hadDraft=!!prompt.value.trim(),before=regionFile||slots[0]?.file?snapshotDraft():null,area=!!regionFile;
 if(!slots[0]||intent!=='edit')pin=null;
 epoch++;intent='edit';
 const aside=setBase(j,keepView);controls();
 const now=artNow(),worn=now?.text?wearsArt()?'，會維持它的畫風「'+now.name+'」':'，會改成「'+now.name+'」畫風':'',off=!before&&worn&&!wearsArt();
 err();count();save();scrollCompose();
 // The base stands above the words, so there is only something to say when more has changed.
 if(aside&&!before)ownWay('改圖時維持這張圖原本的樣子，'+(hadDraft?'草稿也還在。':''),aside);
 else if(worn||area||before)toast((area?'成品已設為底圖，舊選區已移除':'成品已設為底圖')+worn+(hadDraft?'，已保留目前草稿。':'。'),before?undoBase(before):off&&(()=>{setArt({...NO_ART});toast('改圖時維持這張圖原本的樣子。');}),off?'不換畫風':undefined);
}
// The wider format and the cut-out of this base picture that were already sent. A job that failed did not use them up.
const shapeSent=()=>!!reuse&&reuse.slots[0]===slots[0]&&reuse.size===size.value&&reuse.backdrop===backdrop&&data.jobs.find(j=>j.id===reuse.id)?.status!=='failed';
// Work that belongs to this base picture alone and would be lost with it.
const tied=()=>regionFile||regionWaits||window.noctqUnapplied?.()?'area':size.value&&!shapeSent()?'size':'';
// Words, reference picture, style and number of pictures stay as they are.
let followed=null;
function swapBase(j){
 const was=previous,revision=composerRevision,sent=shapeSent(),cut=sent?'':backdrop,read=reportSlot;
 reportSlot=null;setBase(j,true);reportSlot=read===0?-1:read; // An analysis took a while, so looking at another picture does not throw it away.
 if(read===0&&styleText)el('styleHeading').textContent='之前的'+el('styleHeading').textContent;
 if(sent)size.value='';backdrop=cut;composerRevision=revision; // Nobody changed the draft.
 followed={id:j.id,was};controls(true);count();save();
}
// A sentence keeps what it was written for, whatever the person looks at or lands meanwhile. Only a new version of that same picture goes on with it.
// It also lets go of the part that was circled for it: that change is done, and the next sentence is about the whole picture. See chain.js.
function followBase(j,lands=false){
 const grew=noctqChain.grew(j),used=grew&&!!regionFile&&reuse?.region===regionFile&&!window.noctqUnapplied?.();
 if(prompt.value.trim()&&!(lands&&grew))return;
 if(!j?.result||j.archived_at||j.missing||!slots[0]||intent!=='edit'||previous?.id===j.id||restoring||assisting||reading)return;
 if(pin===true||pinned()&&!grew)return; // Only a pin that was set by hand holds against a new version.
 const holds=tied();if(holds&&!(holds==='area'&&used))return;
 const own=!!slots[0].file,before=own?snapshotDraft():null;
 swapBase(j);
 if(used)toast('圈的地方改好了，下一句改整張。',noctqChain.fits()?noctqChain.sameSpot:undefined,'同一塊再改');
 else if(before)toast(grew?'接著改新的這張。':'底圖已換成正在看的圖。',undoBase(before),grew?'改回原照片':undefined);
}
// A picture that was only looked at and then thrown away gives the base back to the one before it.
function leaveBase(){
 const j=followed&&previous?.id===followed.id&&!pinned()&&!tied()&&data.jobs.find(j=>j.id===followed.was?.id&&j.result&&!j.missing);if(j)swapBase(j);
}
async function priorFile(url,label,signal){
 if(!/^\/(reference|style_ref)2?\/[a-f0-9]{32}$/.test(url))throw Error('找不到原參考圖。');
 const res=await fetch(url,{signal});if(!res.ok)throw Error('原參考圖無法讀取。');
 return new File([await res.blob()],label,{type:'image/png'});
}
// The server still has these pictures from an earlier job, so they need no second upload.
let reuse=null;
const reusable=()=>intent==='edit'&&slots[0]&&reuse&&reuse.slots[0]===slots[0]&&reuse.slots[1]===slots[1]&&reuse.region===regionFile?reuse.id:null;
function snapshotDraft(){
 return {kind:studio.kind(),text:prompt.value,intent,adoptedStyle,previous,pin,region:regionFile,reach:el('regionReach').checked,slots:slots.map(s=>s&&{file:s.file,url:s.blob?null:s.shut??s.url,label:s.label,look:s.look,result:s.result??s.hid,waits:s.waits,shut:!!s.shut,sent:noctqChain.keep(s)}),
  negative:wantedNegative,preset:wantedPreset,aspect:wantedAspect,size:size.value,backdrop,allSteps,seed:testSeed.value,lent:noctqChain.lentNow(),quantity:quantity.value,written,
  writes:{...writes},wroteAs,lengths:{...lengths},helper:helper.value,think:helperLevels.of(helper.value),art,artPicked,artBefore};
}
function putDraft(d){
 epoch++;studio.goFor(d.kind);clearRefs();intent=d.intent;adoptedStyle=d.adoptedStyle;
 d.slots.forEach((s,i)=>{if(s?.waits)draftBox.photo(i,s);else if(s){setSlot(i,s.file,s.label,s.url,false,s.result);slots[i].look=s.look;noctqChain.back(slots[i],s.sent);if(s.shut)draftBox.close();}});previous=d.previous;pin=d.pin;
 if(d.region){regionFile=d.region;el('regionClear').hidden=false;el('regionStatus').textContent='已還原選區。';}
 el('regionReach').checked=d.reach;
 prompt.value=d.text;written=d.written;wantedNegative=d.negative;wantedPreset=d.preset;wantedAspect=d.aspect;renderChoices();size.value=d.size;backdrop=d.backdrop;allSteps=d.allSteps;testSeed.value=d.seed;noctqChain.borrow(!!d.lent);quantity.value=d.quantity;
 writes={...d.writes};wroteAs=d.wroteAs;lengths={...d.lengths};setHelper(d.helper,d.think);art=d.art;artPicked=d.artPicked;artBefore=d.artBefore;
 controls(true);count();save();setButton();if(!slots[0])studio.make(false);
}
async function restore(j,images=0){
 const ticket=++restoreRequest;restoreController?.abort();
 const controller=new AbortController();restoreController=controller;
 const key=++epoch,revision=composerRevision,changed=()=>key!==epoch||revision!==composerRevision;
 const cancelled=()=>{
  const message='草稿或設定已變更，未套用歷史設定。';if(el('error').hidden)err(message);toast(message);
  const dialog=el('drawDialog');if(dialog?.open){let note=el('restoreCancelNotice');if(!note){note=document.createElement('p');note.id='restoreCancelNotice';note.className='error';note.setAttribute('role','alert');el('drawMessage').before(note);}note.textContent=message;}
 };
 restoring=true;setButton();err();
 try{
  const [a,b,m,...examples]=await Promise.all([j.reference_url?priorFile(j.reference_url,'原 pic1.png',controller.signal):null,j.reference2_url?priorFile(j.reference2_url,'原 pic2.png',controller.signal):null,j.options?.region_mask?fetch('/api/jobs/'+j.id+'/mask',{signal:controller.signal}).then(async r=>{if(!r.ok)throw Error('原遮罩無法讀取。');const file=new File([await r.blob()],'歷史遮罩.png',{type:'image/png'});if(j.options.pose){const p=await fetch('/api/jobs/'+j.id+'/pose',{signal:controller.signal});if(!p.ok)throw Error('原本的姿勢無法讀取。');file.pose=new File([await p.blob()],'pose.png',{type:'image/png'});}return file;}):null,...(j.style_urls??[]).map((url,i)=>priorFile(url,'畫風 '+(i+1)+'.png',controller.signal))]);
  if(ticket!==restoreRequest)return;
  if(changed()){cancelled();return;}
  studio.goFor(a?'change':'new'); // Into the box of its own kind.
  const before=snapshotDraft(),styled=!a&&(splitStyle(j.options?.composed)||splitStyle(j.prompt));
  restoreController=null;epoch++;
  intent='edit';adoptedStyle='';clearRefs();if(a){setSlot(0,a);slots[0].look=j.options?.kept?j.options.style:j.options?.wears??null;}if(b)setSlot(1,b);if(m){regionFile=m;el('regionReach').checked=!j.options.region_exact;el('regionClear').hidden=false;el('regionStatus').textContent='已帶回歷史遮罩，尚未送出。';el('regionPanel').open=true;}
  const look=j.options?.style_only&&!j.options.expanded&&j.options.style_details||'';
  prompt.value=look?look:j.options?.extend_only||j.options?.cutout_only||j.options?.style_only?'':styled?styled.text:j.options?.typed||j.prompt;
  if(styled){intent='style';adoptedStyle=styled.style;}
  const seed=j.result?.seed??j.options?.seed;testSeed.value=Number.isInteger(seed)&&!images?String(seed):'';noctqChain.borrow(!!testSeed.value);if(images)quantity.value=String(images);
  wantedPreset=Object.hasOwn(presets,j.options?.preset??'')?j.options.preset:'quality';
  if(!a)wantedNegative=typeof j.options?.negative==='string'?j.options.negative:null;
  if(a)reuse={id:j.id,slots:[...slots],region:regionFile};
  if(!a)wantedAspect=Object.hasOwn(ASPECT_NAMES,j.options?.aspect??'')||ownSize(j.options?.aspect,ownLimits)?j.options.aspect:'16:9';
  renderChoices();
  size.value=j.options?.extend??'';backdrop=j.options?.backdrop??'';art=artFrom(j.options?.style,a?null:examples);artPicked=true;artBefore=null;
  allSteps=!j.options?.turbo||!!j.options.refine; // A picture is always made larger the fast way, so that says nothing about the choice.
  // Words that were drawn as they are give the same picture again only without new details. The switch keeps the user's choice.
  written=null;
  if(j.options?.expanded||j.options?.write_note||j.options?.expand){bringWrites(true);lengths[writeKind()]=knownLength(j.options.detail)?j.options.detail:'usual';}
  else if(prompt.value.trim())written={text:prompt.value.trim(),look:!!look};
  else if(wantsDetails())bringWrites(false);
  if(j.options?.helper||wrote(j))setHelper(j.options.helper??'',j.options.think); // Nobody wrote for the others, and the choice of the person stays.
  controls(true);count();save();scrollCompose();toast('已帶回設定'+(testSeed.value?'，含種子 '+testSeed.value:'')+'，尚未送出。',()=>{putDraft(before);toast('已復原原本的草稿。');});
 }catch(e){if(ticket===restoreRequest){if(changed())cancelled();else err(e.message);}}
 finally{if(ticket===restoreRequest){restoreController=null;restoring=false;setButton();}}
}
// A refined picture has no draft to go back to, so it simply runs again.
const redoLabel=(j,usual)=>j.options?.refine?'再精修一次':usual;
const redo=j=>j.options?.refine?sendNow({reference_from:j.id,refine:true,prompt:j.prompt}):void restore(j);
