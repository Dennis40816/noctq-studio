// The body of a job, up to the choices that only matter once a picture is drawn.
const sentPictures=()=>artNow()?.text&&usesText()&&!backdropNow()?artPictures():[];
async function draftBody(text,drawn=true){
 await looksReady;
 const mode=intent,mask=regionFile,again=reusable(),look=artNow(),seed=testSeed.value,ready=isLook(),examples=drawn?sentPictures():[];
 if(usesText()&&isOwn(aspectNow())&&!ownNow())throw Error(ownRange());
 const body=await makeImageBody({text,mode,style:adoptedStyle,quality:preset.value,extend:extendTo(),backdrop:backdropNow(),ratio:again?'':aspectNow(),source:again?null:previous?.id,files:again?[]:slots.map(s=>s?.file)},bytes);
 if(again)body.reference_from=again;
 else if(mask&&mode==='edit'){body.region_mask=await bytes(mask);if(mask.pose)body.pose=await bytes(mask.pose);}
 if(mask&&mode==='edit')body.region_exact=!el('regionReach').checked;
 if(look?.gaps)body.style_gaps=true;
 if(look?.text)body.style={name:look.name,text:look.text,...lookWays(look)};
 // The picture is in this style already. With another file of the style and no words, the file is the change.
 if(look?.text&&wearsArt()&&(text||sameFile()))body.kept=true;
 if(!look&&slots[0]?.look)body.plain=true; // the person took the style off
 if(examples.length)body.style_pictures=await Promise.all(examples.map(bytes));
 if(ready)body.look=true;
 if((mode==='style'||!slots[0])&&wantedNegative!==null&&wantedNegative!==negativePrompt)body.negative=wantedNegative.trim(); // The writer hears of it too.
 if(seed!=='')body.seed=Number(seed);
 return body;
}
// The pose of a photo. The area, the figure and the words arrive together, and nothing is drawn before the user has seen them.
// The figure belongs to its area: it goes wherever that file goes, so a draft, a redo and an edited area all keep it.
let poseWords='';
el('poseBox').hidden=!PAGE.pose;
el('posePick').onclick=()=>el('poseFile').click();
el('poseFile').onchange=async()=>{
 const input=el('poseFile'),photo=input.files?.[0],base=slots[0],picked=regionFile&&!regionFile.pose?regionFile:null;input.value='';
 if(!photo||!base)return;
 if(!valid(photo)){err('請選 '+limits.upload_mib+' MiB 以下的 PNG、JPG 或 WebP 照片。');return;}
 if(isBusy()){err('請等目前的工作完成，再選姿勢照片。');return;}
 const source=prompt.value,revision=composerRevision,note=el('regionStatus').textContent,png=(text,name)=>new File([Uint8Array.from(atob(text),c=>c.charCodeAt(0))],name,{type:'image/png'});
 assisting=true;setButton();err();el('regionStatus').textContent='正在讀取姿勢，還不會開始畫…';void poll();let done=false;
 try{
  const body={photo:await bytes(photo),...(previous?{previous:previous.id}:{upload:await bytes(base.file)}),...(picked?{region_mask:await bytes(picked)}:{})};
  const r=await fetch('/api/pose',{method:'POST',signal:AbortSignal.timeout(190000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(body)});
  const j=await r.json();if(!r.ok)throw Error(j.error??'沒有讀到姿勢。');
  if(prompt.value!==source||revision!==composerRevision||slots[0]!==base){toast('草稿已變更，沒有套用姿勢。');return;}
  const text=poseWords&&source.includes(poseWords)?source.replace(poseWords,()=>j.words):source.trim()?source.trim()+'\n'+j.words:j.words;
  if(text.length>limits.prompt)throw Error('加入姿勢後會超過 '+limits.prompt.toLocaleString()+' 字，請先縮短。');
  touchComposer();regionFile=png(j.mask,'pose-area.png');regionFile.pose=png(j.figure,'pose.png');poseWords=j.words;done=true;
  el('regionFile').value='';el('regionClear').hidden=false;el('regionStatus').textContent='已照照片圈好範圍、寫好文字。看過再開始畫。';
  replacePrompt(text,'姿勢準備好了，還沒開始畫。',{text,look:false});
  el('regionPanel').open=false; // The part and the bones show on the picture.
 }catch(e){err(e.name==='TimeoutError'?'讀取姿勢逾時，草稿沒有變更。':reason(e,'沒有讀到姿勢，草稿沒有變更。'));}
 finally{assisting=false;if(!done)el('regionStatus').textContent=note;controls(true);visionControls();void poll();}
};
el('writePreview').onclick=async()=>{
 if(el('writePreview').disabled)return;
 el('writeMenu').open=false;
 if(!testSeed.validity.valid){reveal(testSeed);testSeed.reportValidity();return;}
 const source=prompt.value,revision=composerRevision,text=effectiveEdit();
 assisting=true;setButton();err();el('shortTextNote').textContent='正在補寫，不會送出生圖…';void poll();
 try{
  const more=reviewed(),sent=withLength(withHelper({...await draftBody(text,false),more}));
  const r=await fetch('/api/write-preview',{method:'POST',signal:patience(160000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(sent)});
  const result=await r.json();if(!r.ok)throw Error(result.error??'補寫沒有完成。');
  if(prompt.value!==source||revision!==composerRevision){toast('草稿已變更，沒有套用補寫。');return;}
  // The page adds its own sentences again when the job is sent, so only the new part goes behind the user's words.
  const full=source.trim()&&sent.prompt&&result.text.startsWith(sent.prompt)?source.trim()+result.text.slice(sent.prompt.length):result.text;
  if(full.length>limits.prompt)throw Error('補寫後會超過 '+limits.prompt.toLocaleString()+' 字，請先縮短。');
  replacePrompt(full,'補寫好了，共 '+full.length.toLocaleString()+' 字，還沒生圖。',{text:full,look:!text||!!sent.look,own:source.trim().length});caret();
 }catch(e){err(e.name==='TimeoutError'?'補寫逾時，你的提示詞沒有變更。':reason(e,'補寫沒有完成，你的提示詞沒有變更。'));}
 finally{
  assisting=false;
  if(data.vision?.stage==='prompt'){data={...data,analyzing:false,vision:null};listingTag=null;listingBody=null;}
  setButton();count();visionControls();void poll();
 }
};
function renderPromptHelp(busy=false){
 const canUndo=originalPrompt&&prompt.value===originalPrompt.applied;
 el('promptHelp').hidden=!promptEnabled&&!canUndo;
 el('promptTranslate').hidden=!promptEnabled;
 const n=prompt.value.trim().length;
 el('promptTranslate').disabled=busy||!n||n>500;
 el('promptTranslate').title=n>500?'中英對照上限 500 字；可原文直送':'使用本機助手產生預覽，不會送出生圖';
 el('promptTranslate').textContent=n>500?'中英對照最多 500 字':'產生中英對照'; // a finger sees no title
 el('promptRestore').hidden=!originalPrompt||prompt.value!==originalPrompt.applied;
 if(!promptEnabled||!promptPair||prompt.value!==promptPair.source)el('promptPair').hidden=true;
}
