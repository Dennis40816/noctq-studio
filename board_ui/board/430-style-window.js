(()=>{
 const dialog=el('styleDialog'),choice=el('styleChoice'),name=el('recipeName'),source=el('recipeSource');
 const fields=el('recipeFields'),note=el('recipeNote'),apply=el('recipeApply'),mode=el('recipeMode');
 const preview=el('recipePreview'),saveButton=el('recipeSave'),remove=el('recipeDelete'),soft=el('recipeSoft');
 const lora=el('recipeLora'),strength=el('recipeStrength'),place=el('recipePath'),fetchFile=el('recipeFetch'),loraFile=el('loraFile'),PATH='+',FILE='*';
 // rows: the LoRA files of the look that is open, and used: the one in use, or ''. base: the words for all of them that have none of their own.
 let rows=[],used='',base='',plainSoft=false,fetching=null;
 const row=()=>rows.find(x=>x.file===used),own=()=>row()?.text!==undefined;
 // The fields show the words of the file in use. What was typed goes back to where it belongs.
 function stow(){if(own())Object.assign(row(),{text:source.value,soft:soft.checked});else{base=source.value;plainSoft=soft.checked;}}
 function look(){stow();return {name:name.value.trim(),text:base.trim()?base:source.value,...(plainSoft?{soft:true}:{}),loras:rows.map(x=>({...x})),lora:used};}
 function open(item){rows=(item?.loras??[]).map(x=>({...x}));used=item?.lora??'';base=item?.text??'';plainSoft=!!item?.soft;showLoras();}
 function useLora(file){stow();used=file;showLoras();rebuild(true);}
 function addLora(file,from=''){
  const known=trainedFiles.find(x=>x.file===file);
  if(!name.value.trim()&&known?.name)name.value=known.name;
  open(withLora(look(),file,{words:known?.text,source:from}));rebuild(true);
 }
 function showLoras(){
  const now=row(),from=now?.source;
  source.value=now?.text??base;soft.checked=own()?!!now.soft:plainSoft;strength.value=now?.strength??1;
  el('sourceFor').textContent=own()?'用「'+loraName(used,name.value.trim())+'」時':'';
  el('loraRows').hidden=!rows.length;
  el('loraRows').replaceChildren(...[...inOrder(rows.map(x=>x.file)),''].map(file=>{
   const line=document.createElement('div'),label=document.createElement('label'),radio=document.createElement('input'),said=document.createElement('span'),title=file?loraLabel(file,name.value.trim()):'不使用';
   line.className='lora-row';radio.type='radio';radio.name='recipe-lora';radio.value=file;radio.checked=file===used;radio.onchange=()=>{useLora(file);el('loraRows').querySelector(':checked').focus();};said.textContent=title;label.append(radio,said);if(file)sample(label,file,{text:base,loras:rows});line.append(label);
   if(file){
    const away=document.createElement('button');away.type='button';away.className='icon';away.textContent='×';away.title='從這個畫風拿掉，檔案會留著';away.setAttribute('aria-label','拿掉 '+title);
    away.onclick=()=>{stow();rows=rows.filter(x=>x.file!==file);if(used===file)used='';showLoras();rebuild(true);lora.focus();};line.append(away);
   }
   return line;
  }));
  el('loraFrom').hidden=!from;el('loraFrom').textContent=from?'來源：'+from+'。'+(loraLost(used)?'本機的那一份不見了，請選「從路徑讀入…」再讀一次。':'本機有一份，來源不在也能畫。'):'';
  const asks=lora.value===PATH,rest=trainedFiles.map(x=>x.file).filter(f=>!rows.some(x=>x.file===f));
  lora.replaceChildren(new Option('＋ 加入 LoRA…',''),...inOrder(rest).map(f=>new Option(loraName(f),f)),new Option('選檔案…',FILE),new Option('從路徑讀入…',PATH));
  lora.value=asks?PATH:'';showFile();
 }
 function showFile(){
  el('strengthRow').hidden=!used;el('strengthValue').textContent=Number(strength.value).toFixed(1);el('loraPath').hidden=lora.value!==PATH;
  fetchFile.disabled=!!fetching;fetchFile.textContent=fetching?'讀入中…':'讀入';
 }
 lora.onchange=()=>{
  const file=lora.value;
  if(file===FILE){lora.value='';showFile();return loraFile.click();}
  if(file===PATH){place.value=row()?.source??'';showFile();place.focus({preventScroll:true});el('loraPath').scrollIntoView({block:'nearest'});return;}
  lora.value='';addLora(file);el('loraRows').querySelector(':checked').focus();
 };
 strength.oninput=()=>{const now=row();if(now)now.strength=Number(strength.value);showFile();refresh();};
 loraFile.onchange=async()=>{
  const [file]=loraFile.files;loraFile.value='';if(!file)return;
  notify('正在存一份到本機…');
  try{const out=await sendStyle(file,n=>notify('正在存一份到本機… '+Math.floor(n*100)+'%'));if(!dialog.open)return void await keepStyle(out);if(out.kind!=='lora')return void await arrived(out);addLora(out.file);notify('已加入「'+loraName(out.file)+'」，儲存後生效。');}
  catch(e){notify(reason(e,'請再試一次。'),true);}
 };
 fetchFile.onclick=async()=>{
  if(fetching)return;
  if(!place.value.trim()){place.focus();return;}
  const turn=fetching=Symbol();showFile();notify('正在存一份到本機。雲端硬碟的檔案要等它下載。');
  try{
   const out=await onComputer('file',place.value);
   if(turn!==fetching)return void(out.kind==='lora'||await keepStyle(out));
   lora.value='';if(out.kind!=='lora')return void await arrived(out);
   addLora(out.file,out.path);notify('已讀入「'+loraName(out.file)+'」，儲存後生效。');
  }catch(e){if(turn===fetching)notify(reason(e,'請再試一次。'),true);}
  finally{if(turn===fetching){fetching=null;showFile();}}
 };
 place.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();fetchFile.click();}};
 let entries=[],selected='preset',before='',deleteArmed='',shots=[],shotsChanged=false,cover=null,coverChanged=false,unsaved=null,done=false,outdated=false;
 const shipped=key=>key==='preset'?GAME_LOOK:looks.find(x=>'s:'+x.id===key);
 const chosen=()=>shipped(selected)??entries[Number(selected)];
 const memory=new Map(),memoryKey=()=>entries[Number(selected)]?.name??selected;
 const inputs=()=>[...fields.querySelectorAll('input')];
 const values=()=>Object.fromEntries(inputs().map(i=>[i.dataset.key,i.value]));
 const SAVED='已儲存，在「畫風」選單就能選。',notify=(text,error=false)=>{note.textContent=text;note.className=error?'error':'quiet';};
 // Nothing in the window changes while a look is on its way to its folder.
 async function storing(work){
  const at=document.activeElement;dialog.inert=true;
  try{await work();}catch(e){notify(reason(e,'請再試一次。'),true);if(e.changed){outdated=true;void readOwnLooks().catch(()=>{});}}
  finally{dialog.inert=false;at?.focus({preventScroll:true});}
 }
 const shotBox=el('recipeShots'),shotAdd=el('shotAdd'),shotFile=el('shotFile');
 // The dialog has addresses of its own for the pictures, so it can let go of them when it closes.
 function setShots(files,changed=true){
  for(const x of shots)URL.revokeObjectURL(x.url);
  shots=files.map(file=>({file,url:pictureURL(file)}));shotsChanged=changed;
  shotBox.replaceChildren(...shots.map((x,i)=>{
   const item=document.createElement('span'),img=document.createElement('img'),away=document.createElement('button');
   item.className='shot';img.src=x.url;img.alt='參考圖 '+(i+1);away.type='button';away.className='icon';away.textContent='×';away.title='移除這張參考圖';away.setAttribute('aria-label','移除參考圖 '+(i+1));
   away.onclick=()=>{setShots(shots.filter(y=>y!==x).map(y=>y.file));refresh();shotAdd.focus();};
   item.append(img,away);return item;
  }));
  shotAdd.hidden=shots.length>=LOOK_PICTURES;showCover();
 }
 // The preview: its own picture, or the first style picture while there is none.
 const coverPick=el('coverPick'),coverFile=el('coverFile');let coverURL='';
 function showCover(){
  URL.revokeObjectURL(coverURL);coverURL=pictureURL(cover);
  const src=coverURL||shots[0]?.url,img=document.createElement('img');img.alt='';img.src=src??'';
  coverPick.replaceChildren(src?img:'＋');el('coverNow').hidden=!studio?.picture();
 }
 function setCover(file,changed=true){cover=file;coverChanged=changed;showCover();}
 async function takeCover(source){try{setCover(await smallPicture(await source));notify('預覽圖已換，儲存後生效。');}catch{notify('無法讀取這張圖。',true);}}
 coverPick.onclick=()=>coverFile.click();
 coverFile.onchange=()=>{const [file]=coverFile.files;coverFile.value='';if(!file)return;if(valid(file))void takeCover(createImageBitmap(file));else notify('請選 20 MiB 以下的 PNG、JPG 或 WebP。',true);};
 el('coverNow').onclick=()=>{const picture=studio.picture();if(picture)void takeCover(picture);};
 function addShots(files){
  const good=files.filter(valid);
  if(good.length<files.length)notify('請選每張 20 MiB 以下的 PNG、JPG 或 WebP。',true);
  else if(shots.length+good.length>LOOK_PICTURES)notify('一個畫風最多附 '+LOOK_PICTURES+' 張參考圖，多的沒有加入。',true);else notify('');
  if(!good.length)return;
  setShots([...shots.map(x=>x.file),...good].slice(0,LOOK_PICTURES));el('recipeEdit').open=true;
  if(!source.value.trim()){source.value='和參考圖相同的畫法：線條、上色方式、皮膚與材質的光澤、陰影和色調都一致。';source.dispatchEvent(new Event('input',{bubbles:true}));}
  refresh();
 }
 shotAdd.onclick=()=>shotFile.click();
 shotFile.onchange=()=>{addShots([...shotFile.files]);shotFile.value='';};
 dialog.addEventListener('paste',e=>{const files=[...e.clipboardData?.files??[]];if(files.length){e.preventDefault();addShots(files);}});
 dialog.addEventListener('drop',e=>{const files=[...e.dataTransfer?.files??[]];if(files.length){e.preventDefault();addShots(files);}});
 const brief=el('recipeBrief'),fill=el('recipeFill'),feedback=el('recipeFillStatus');
 let pending=null,revision=0;
 const report=text=>{feedback.textContent=text;feedback.hidden=!text};
 const blanks=()=>inputs().filter(x=>!x.value.trim());
 function updateFill(){
  const empty=blanks().length;
  el('recipeAssist').hidden=!styleFillAvailable||!inputs().length;
  fill.disabled=!styleFillAvailable||!!pending||!empty||!brief.value.trim();
  fill.textContent=pending?'補寫中…':empty?'補空欄 · '+empty:'已填好';
 }
 function change(){
  revision++;updateFill();
  if(!pending)report('');
 }
 dialog.addEventListener('style-capability',updateFill);
 brief.oninput=change;
 fields.addEventListener('input',change);
 fill.onclick=async()=>{
  if(!styleFillAvailable||pending||!brief.value.trim()||!blanks().length)return;
  if(occupied()||data.analyzing||sending||reading||assisting||candidates){report('請等目前任務結束後再補寫。');return}
  const version=revision,target=blanks(),request=Symbol();
  pending=request;updateFill();report('正在補空欄，已填的內容會保留。');
  const payload=withHelper({brief:brief.value.trim(),template:source.value,values:values()});
  try{
   const response=await fetch('/api/style-preview',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},
    body:JSON.stringify(payload),signal:patience(110000)});
   if(!dialog.open||request!==pending)return;
   if(response.status===404)throw Error('這個工作台尚未啟用風格補寫。');
   const out=await response.json();
   if(!response.ok)throw Error(out.error||'補寫未完成。');
   if(request!==pending||!dialog.open)return;
   if(version!==revision||prompt.value!==before){report('內容已變更，已略過舊回覆。');return}
   const additions=out.values;
   if(!additions||Object.keys(additions).length!==target.length||!target.every(input=>
    Object.hasOwn(additions,input.dataset.key)&&typeof additions[input.dataset.key]==='string'&&additions[input.dataset.key].trim()&&!input.value.trim()))
    throw Error('回覆不完整，保留原欄位。');
   const complete=styleTemplates.render(source.value.trim(),{...values(),...additions});
   const full=mode.value==='append'&&before.trim()?before.trim()+'\n\n'+complete:complete;
   if((intent==='style'&&adoptedStyle?composePrompt(full,intent,adoptedStyle):full).length>limits.prompt)
    throw Error('補寫後超過 '+limits.prompt.toLocaleString()+' 字，請縮短短句或範本。');
   for(const input of target)input.value=additions[input.dataset.key];
   refresh();report('已補 '+target.length+' 欄，可修改後再套用。');
  }catch(e){
   if(dialog.open&&request===pending)report(e.name==='TimeoutError'?'補寫逾時，已保留原欄位。':e.message);
  }finally{
   if(request===pending){pending=null;updateFill()}
   void poll();
  }
 };
 setIcon(remove,'刪除這個範本','M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5');
 // Whether it would be used as it was saved, in every field. Otherwise it is only for this time, and the window says so beside the button.
 // Another tab may have changed or deleted the look since this window opened, so it is the look of now that counts.
 function asSaved(){
  const entry=shipped(selected)??ownNamed(chosen()?.name),now=styleTemplates.drawn(look()),known=entry&&(!used||entry.loras?.some(x=>x.file===used))&&styleTemplates.drawn(entry,used);
  return !!known&&known.text===now.text&&sameWays(known,now)&&!shotsChanged;
 }
 function refresh(){
  const user=entries[Number(selected)];
  remove.hidden=!user;
  saveButton.textContent=user&&name.value.trim()===user.name?'更新範本':'另存範本';
  saveButton.disabled=!source.value.trim()||!name.value.trim()||[GAME_LOOK,...looks].some(x=>x.name===name.value.trim());
  const field=mode.value==='field',once=field&&!!source.value.trim()&&!asSaved()?(user?'改過的內容':'這個畫風')+'還沒儲存，按「用這個畫風」只會用這一次。要留下來，先'+(name.value.trim()?'':'在「名稱與內容」填名稱，再')+'按「'+saveButton.textContent+'」。':'';apply.textContent=field?'用這個畫風':'放進提示詞';
  if(el('recipeUnsaved').textContent!==once)el('recipeUnsaved').textContent=once;el('recipeUnsaved').hidden=!once;if(once&&note.textContent===SAVED)notify('');
  el('shotHelp').textContent=shots.length&&!field?'參考圖只在「當成畫風」時附上。':'';
  let result='';
  try{
   if(!source.value.trim())throw Error('請先寫畫風的內容。');
   const text=styleTemplates.render(source.value.trim(),values());
   result=mode.value==='append'&&before.trim()?before.trim()+'\n\n'+text:text;
   const final=intent==='style'&&adoptedStyle?composePrompt(result,intent,adoptedStyle):result;
   if(final.length+(field?before.length:0)>limits.prompt)throw Error('套用後超過 '+limits.prompt.toLocaleString()+' 字，請縮短文字。');
   el('recipeCount').textContent=final.length.toLocaleString()+' 字';
   preview.textContent=final;lacks('');apply.disabled=el('recipeReview').hidden=false;
   return result;
  }catch(e){
   el('recipeCount').textContent=preview.textContent='';const empty=source.value.trim()?inputs().filter(x=>!x.value.trim()).map(x=>x.dataset.key):[];lacks(empty.length?'還有 '+empty.length+' 個空欄：'+empty.slice(0,3).join('、')+(empty.length>3?'…':''):e.message);apply.disabled=el('recipeReview').hidden=true;return null;
  }
 }
 // What is still needed stands beside the button that waits for it. A press leads there.
 function lacks(text){el('recipeNext').textContent=text;el('recipeMissing').hidden=!text;}
 el('recipeNext').onclick=()=>{
  const empty=source.value.trim()?inputs().find(x=>!x.value.trim()):null;if(!empty)el('recipeEdit').open=true;
  const at=empty??source;at.scrollIntoView({block:'center'});at.focus({preventScroll:true});
 };
 function rebuild(keep){
  revision++;report("");
  const savedValues=keep?values():Object.create(null);
  fields.replaceChildren();
  for(const key of styleTemplates.fields(source.value)){
   const label=document.createElement('label'),input=styleField(key,Object.hasOwn(savedValues,key)?savedValues[key]:'');
   label.textContent=key;
   label.append(input);fields.append(label);
  }
  el('recipeClear').hidden=!fields.childElementCount;if(!fields.childElementCount)fields.textContent='沒有要填的欄位，可以直接用。';
  refresh();updateFill();
 }
 function fillChoices(key){
  choice.replaceChildren(new Option('＋ 新增畫風','new'));
  entries.forEach((v,i)=>choice.add(new Option(v.name,String(i))));
  for(const [key,v] of [['preset',GAME_LOOK],...looks.map(x=>['s:'+x.id,x])])choice.add(new Option('內建 · '+v.name,key));
  selected=choice.value=key;choice.dispatchEvent(new Event('filled'));
 }
 function choose(key){
  selected=choice.value=key;
  const entry=chosen();
  dialog.querySelector('[for=styleChoice]').textContent=entry&&!shipped(key)?'要編輯的畫風':'從哪個畫風開始';
  el('recipeEdit').open=key==='new'||!shipped(key)&&(!!entry?.loras||!styleTemplates.fields(entry?.text??'').length);
  name.value=shipped(key)?'':entry?.name||'';fetching=null;lora.value='';open(entry);el('styleExport').hidden=!entry||!!shipped(key);
  cover=entry?.cover??null;coverChanged=false;
  setShots(entry?.pictures??[],false);
  name.placeholder=shipped(key)?'輸入名稱，另存自己的版本':'例如 雨夜街景';
  notify('');
  rebuild(false);
  const old=memory.get(memoryKey());
  if(old){for(const input of inputs())if(old[input.dataset.key])input.value=old[input.dataset.key];refresh();updateFill();}
  deleteArmed='';
  if(unsaved?.key===memoryKey()){ // It goes on from the version that it began with. What another tab saved since then is not written over.
   const left=unsaved;unsaved=null;if(entry&&!shipped(key)&&left.version!==entry.version)entries[Number(key)]={...entry,version:left.version};bringBack(left);
  }
  dialog.querySelector('.style-editor').scrollTop=0;
 }
 // 新增 starts with an empty look, or with the shipped one that is chosen. 編輯 opens the look of one's own that is chosen.
 let editing=false;
 el('artEdit').onclick=()=>{editing=true;el('styleOpen').click();};
 el('styleOpen').onclick=()=>{
  const change=editing;editing=false;examples.open=false;before=prompt.value;brief.value=before.length<=500?before:'';
  for(const o of mode.options)o.hidden=o.disabled=o.value==='field'?!artAllowed():o.value==='append'&&!before.trim();
  mode.value=artAllowed()?'field':before.trim()?'append':'replace';
  entries=[...ownLooks];notify('');
  const mine=change?entries.findIndex(x=>'m:'+x.name===art.key):-1,key=mine>=0?String(mine):shipped(art.key)?art.key:art.key==='m:'+GAME_LOOK.name?'preset':'new';
  fillChoices(key);if(artEntry()&&artKeys().length)memory.set(memoryKey(),{...art.values});choose(key);
  if(mine>=0){el('recipeEdit').open=true;if(art.lora!==undefined)useLora(art.lora);}
  dialog.showModal();dialog.scrollTop=0;void readTrained().then(()=>{if(dialog.open){stow();showLoras();}});
 };
 choice.onchange=()=>choose(choice.value);
 source.oninput=()=>{stow();rebuild(true);};fields.oninput=name.oninput=mode.onchange=soft.onchange=refresh;
 // A style from a file is opened here, so the person sees what came.
 async function arrived(out){
  if(!dialog.open)return keepStyle(out);
  if(out.kind==='training')return notify('已匯入「'+out.name+'」，在「訓練」裡。');
  if(out.kind==='lora'&&!out.text){addLora(out.file,out.path);return notify('已加入「'+loraName(out.file)+'」，儲存後生效。');}
  const title=await (out.kind==='style'?takeLook(out):addTrained(out.name,out.text,out.file));
  entries=[...ownLooks];fillChoices(String(entries.findIndex(x=>x.name===title)));choose(selected);renderArt();
  notify('已匯入「'+title+'」'+(out.training?'和訓練用的圖片':'')+'。');
 }
 el('styleImport').onclick=()=>importStyle(arrived);
 el('styleExport').onclick=()=>{const entry=entries[Number(selected)];if(entry)void openPack(entry);};
 saveButton.onclick=()=>void storing(async()=>{
  const item=styleTemplates.clean(look()),i=Number(selected),was=entries[i]?.name===item.name?entries[i]:null;
  if(!was&&entries.some(x=>x.name===item.name))throw Error('範本名稱不可重複：'+item.name);
  if(!was||shotsChanged)item.pictures=await Promise.all(shots.map(x=>bytes(x.file)));
  if(cover&&(!was||coverChanged))item.cover=await bytes(cover);
  const kept=await saveLook(item,was);
  if(was)entries[i]=kept;else entries.push(kept);
  shotsChanged=coverChanged=false;fillChoices(String(entries.indexOf(kept)));refresh();el('styleExport').hidden=false;
  if(art.key==='m:'+item.name&&art.lora!==undefined)setArt({key:art.key,values:art.values});
  if(dialog.open)notify(SAVED);
 });
 el('recipeClear').onclick=()=>{memory.delete(memoryKey());for(const input of inputs())input.value='';fields.dispatchEvent(new Event('input',{bubbles:true}));};
 remove.onclick=()=>{
  const entry=entries[Number(selected)];if(!entry)return;
  if(deleteArmed!==entry.name){deleteArmed=entry.name;notify('再按一次就會刪除「'+deleteArmed+'」。',true);return;}
  void storing(async()=>{
   await deleteLook(entry);if(art.key&&!artEntry())setArt(NO_ART);
   entries=entries.filter(x=>x!==entry);fillChoices('preset');choose('preset');notify('已刪除。');
  });
 };
 el('styleClose').onclick=()=>dialog.close();
 // Whatever way it closes: what was changed and neither saved nor used comes back the next time the same style is opened.
 // After another tab saved the same one, the window was asked to be opened anew, and then shows what that tab saved.
 const changed=()=>name.value.trim()!==(shipped(selected)?'':chosen()?.name??'')||coverChanged||shotsChanged||!!source.value.trim()&&!asSaved();
 function bringBack({item,filled,files,newFiles,face,newFace}){
  open(item);name.value=item.name;setShots(files,newFiles);setCover(face,newFace);rebuild(false);for(const input of inputs())input.value=filled[input.dataset.key]??'';
  refresh();updateFill();el('recipeEdit').open=true;notify('上次沒儲存的內容帶回來了。');
 }
 dialog.onclose=()=>{
  if(!done&&!outdated&&changed()){unsaved={key:memoryKey(),version:chosen()?.version,item:look(),filled:values(),files:shots.map(x=>x.file),newFiles:shotsChanged,face:cover,newFace:coverChanged};toast('畫風的修改還沒儲存，先幫你留著。再開一次就會帶回。');}
  done=outdated=false;memory.set(memoryKey(),values());pending=fetching=null;revision++;brief.value='';fields.replaceChildren();cover=null;coverChanged=false;setShots([],false);name.value='';open(null);preview.textContent='';before='';};
 apply.onclick=()=>{
  const result=refresh();if(result===null)return;
  if(mode.value==='field'){
   const entry=chosen(),same=asSaved();
   setArt(same?{key:shipped(selected)&&selected!=='preset'?selected:'m:'+entry.name,values:values(),...(used!==(entry.lora??'')?{lora:used}:{})}:{key:'once',values:{},once:{name:name.value.trim()||'自訂畫風',...styleTemplates.drawn(look()),text:result,...(shots.length?{pictures:shots.map(x=>x.file)}:{})}});
   done=true;const made={item:look(),was:shipped(selected)?null:entry??null,filled:values(),files:shots.map(x=>x.file),newFiles:shotsChanged,cover,newCover:coverChanged,worn:art};
   dialog.close();scrollCompose();const said='已選畫風「'+artNow().name+'」';
   if(same)toast(said+'，尚未送出。');else toast(said+'。只用這一次，還沒存。',()=>void keepMade(made),'存起來');return;
  }
  if(prompt.value!==before){notify('原稿已變更，請關閉後重新預覽。',true);return;}
  if(result!==before)originalPrompt={before,applied:result};
  written={text:result}; // the fields were read here, and the look in the text stays as it is
  prompt.value=result;prompt.dispatchEvent(new Event('input',{bubbles:true}));
  done=true;dialog.close();scrollCompose();toast('已放進提示詞，尚未送出。');
 };
 // A look that was used without being saved. It is saved as the window would have done it, and what is chosen for the next picture is then the saved one.
 async function keepMade({item,was,filled,files,newFiles,cover:face,newCover,worn}){
  const ours=[GAME_LOOK,...looks].some(x=>x.name===item.name),update=!!item.name&&was?.name===item.name;
  if(!item.name||ours||!update&&ownNamed(item.name)){ // It needs a name of its own, so the window opens again with everything in it.
   el('styleOpen').click();choose('new');open(item);name.value=item.name;setShots(files);setCover(face,!!face);rebuild(false);
   for(const input of inputs())input.value=filled[input.dataset.key]??'';refresh();updateFill();caret(name);
   return notify(!item.name?'取個名稱，按「另存範本」。':ours?'這是內建畫風的名稱，請換一個。':'已經有同名的畫風，請換一個名稱。');
  }
  try{
   const look=styleTemplates.clean(item);
   if(!update||newFiles)look.pictures=await Promise.all(files.map(bytes));
   if(face&&(!update||newCover))look.cover=await bytes(face);
   await saveLook(look,update?was:null);
  }catch(e){if(e.changed)void readOwnLooks().catch(()=>{});return toastError('畫風「'+item.name+'」沒有存起來。'+reason(e,'請再試一次。'));}
  if(art===worn)setArt({key:'m:'+item.name,values:filled});else renderArt();toast('已儲存畫風「'+item.name+'」。');
 }
 el('keepStyle').onclick=()=>{
  el('styleOpen').click();choice.value='new';choice.dispatchEvent(new Event('change'));
  source.value=adoptedStyle;source.dispatchEvent(new Event('input',{bubbles:true}));caret(name);notify('取個名稱，按「另存範本」。');
 };
})();

