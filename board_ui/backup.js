'use strict';
// The backup part of the settings, and one sentence on the page when backups stop working. The workbench does the work, so the page may be closed.
async function askBackup(path='',body){
 const r=await fetch('/api/backup'+path,{cache:'no-store',signal:AbortSignal.timeout(600000),...(body?{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(body)}:{})});
 const out=await r.json().catch(()=>({}));if(!r.ok)throw Error(out.error||'請再試一次。');
 return out;
}
const backups=(()=>{
 const ITEMS={styles:'自訂畫風',training:'訓練資料',loras:'選用中的 LoRA',history:'歷史紀錄、參考圖、草稿和對話',pictures:'畫好的圖',videos:'影片',settings:'工作台設定',results:'沒選用的 LoRA'};
 const LOCKED=['歷史紀錄','參考圖','草稿和對話的圖','圖片','影片'],KINDS={'訓練':'訓練資料','LoRA':'LoRA','圖片':'畫好的圖','設定':'工作台設定（放在旁邊，不會套用）'},ORDER=['設定','畫風','訓練','LoRA','歷史紀錄','參考圖','草稿和對話的圖','圖片','影片','沒選用的 LoRA'],CLOUD={google:'Google Drive',onedrive:'OneDrive'},OWN='own',
  OLD={same:'備份完成後，刪掉重複的檔案，例如已經另外存成加密的舊檔。每一次的版本都留著。',newest:'備份完成後，刪掉已有較新版本的檔案。電腦上已經沒有的圖和畫風會留著。',all:'不會自動刪掉任何檔案。這樣最占空間。'},
  TOLD='noctq-backup-told',ADVICE=['none','bare'];
 const dialog=el('settingsDialog'),place=el('backupPlace'),folder=el('backupFolder'),names=el('backupNames'),pick=el('backupPick'),date=el('backupDate'),secret=el('backupPassword');
 let now={},all={},following=false,typing=false,halted=false,latest;
 const count=n=>n.toLocaleString();
 const locks=()=>now.password||now.lost; // A password was set. Then nothing goes out without it, also when this computer cannot read it any more.
 const say=(id,text,failed=false)=>{const e=el(id);e.textContent=text;e.hidden=!text;e.className=failed?'error':'quiet';};
 const fail=(id,e,what)=>{const said=what+reason(e,'請再試一次。');say(id,said,true);if(!dialog.open)toastError(said);};
 // One line with its box. What is chosen for a moment has the box in front, and a setting is a switch at the end.
 function row(name,{on=false,note='',under=false,keeps=false}={}){
  const label=document.createElement('label'),box=document.createElement('input'),text=document.createElement('span'),small=document.createElement('small');
  label.className=(keeps?'on-off':'pack-row')+(under?' under':'');box.type='checkbox';box.checked=on;text.textContent=name;small.textContent=note;
  if(keeps){const said=document.createElement('span');said.append(text,small);box.className='toggle';box.setAttribute('role','switch');label.append(said,box);}else label.append(box,text,small);
  return {label,box};
 }
 function told(){
  const {running:r,done,failed}=now,where=now.where in CLOUD?'已放進 '+CLOUD[now.where]+' 的資料夾':'已存進備份資料夾';
  if(r?.do==='backup')return '正在備份'+(r.text?'：'+r.text+(r.total?'，'+count(r.done)+'／'+count(r.total)+' 個':''):'，先看有什麼變動')+(r.bytes?'，已複製 '+weight(r.bytes):'')+'。';
  if(!now.folder)return '還沒有備份。選一個位置就會開始，每天一次。';
  const said=[];
  if(failed)said.push('上次沒有成功（'+failed.time+'）：'+failed.text.replace(/。?$/,'。')+(now.daily?'大約一小時後會再試。':''));
  if(done){
   said.push('上次備份：'+done.time+'。'+(done.files?'多了 '+count(done.files)+' 個檔案（'+weight(done.bytes)+'），'+where+'。':'沒有新的東西要存。')+'備份一共 '+weight(done.used)+'。');
   if(done.missed.length)said.push('有 '+done.missed.length+' 個沒有存成，下次會再試：'+done.missed.slice(0,5).join('、')+'。');
   if(done.busy)said.push('「'+done.busy+'」正在處理，做完會補上。');
   if(done.checked)said.push('抽查了 '+count(done.checked)+' 個舊檔案'+(done.damaged?'。':'，都沒有壞。'));
   if(done.cleared)said.push('清掉 '+count(done.cleared)+' 個舊檔案，騰出 '+weight(done.freed||0)+'。'+(done.bared&&locks()&&now.where in CLOUD?'雲端的垃圾桶裡還有沒加密的舊檔，記得清空。':''));
   if(done.unknown)said.push('有 '+count(done.unknown)+' 個檔案看不出內容，所以留著。');
  }else if(!failed)said.push('還沒有備份過。'+(now.daily?'每天 '+now.at+' 會自動做，也可以現在就按「現在備份」。':'')+(all.items?'要備份的一共 '+weight(all.items.reduce((n,x)=>n+(x.on?x.bytes:0),0))+'。':''));
  if(!now.daily)said.push('每天自動備份沒有打開。');
  if(now.before)said.push(now.before.text);
  if(now.lost)said.push((now.cannot||'這台電腦存的密碼讀不出來了，')+'所以現在沒有備份。'+(now.cannot?'':'到下面的「密碼與私人的內容」再輸入一次，就會接著備份。'));
  else if(!now.password){const left=unlocked();if(left)said.push((now.cannot||'還沒有密碼，')+'所以沒有備份'+left+'。'+(now.cannot?'':'到下面的「密碼與私人的內容」設好密碼，就會一起備份。')+'其他的照常備份，但沒有加密。');
   else if(all.items?.some(x=>x.on))said.push((now.cannot||'還沒有密碼，')+'所以放過去的內容沒有加密。'+(now.cannot?'':'到下面的「密碼與私人的內容」設好密碼，全部都會先加密。'));}
  return said.join('\n');
 }
 // The style that was taken into use last. With a password it goes there with the ticked items only.
 function lastStyle({file,time,left=[]}){
  const names=left.map(id=>ITEMS[id]).join('和');
  return left.length>1?'最近選用的畫風 '+file+' 沒有備份，因為沒有打開'+names+'。':'最近選用的畫風：'+file+'，'+time+'。'+(names?'沒有打開'+names+'，所以少了這一項。':'');
 }
 // What there is, but does not go anywhere without a password.
 function unlocked(){
  const there=id=>all.items?.some(x=>x.id===id&&x.on&&x.files),waits=all.waits??now.done?.waits;
  return [...['history','pictures','videos'].filter(there).map(id=>ITEMS[id]),waits&&waits+' 份私人的畫風或訓練'].filter(Boolean).join('、');
 }
 // The same in a few words, beside the name of the group and of what is folded away.
 function how(){
  const broken=now.folder&&(now.failed||now.lost||now.warning&&!ADVICE.includes(now.warning.id)); // Backups that stand still matter more than a restore that was cut off.
  const left=all.exposed??now.done?.exposed,bare=Array.isArray(left)?left.length:left; // An older version kept the names.
  const [text,bad]=now.running?.do==='backup'?['正在備份']:now.running?['正在還原']:now.cut&&!broken?['還原沒有做完',true]:!now.folder?['還沒設定']:now.failed?['上次沒有成功',true]:now.lost?['密碼讀不出來了',true]:bare?[locks()?'有檔案沒有加密':'有私人的檔案沒有加密',true]
   :now.warning?.id.startsWith('damaged')?['有備份壞了',true]:now.warning&&now.warning.id!=='bare'?[now.done?'很久沒有備份':'還沒有備份過',true]:!now.done?['還沒有備份過']:now.bare?[now.bareVideos?'還有內容沒備份，要設密碼':'圖和歷史還沒備份，要設密碼',true]:['上次 '+now.done.time+(now.daily?'':'，不會自動做')];
  settingsWindow.tell('backupBox',text,bad);
  const fold=(id,said,failed=false)=>{el(id+'Now').textContent=said;el(id).classList.toggle('warned',failed);};
  fold('backupMore',(!now.folder?'選好位置就會做':now.daily?'每天 '+now.at:'不會自動做')+(all.items?' · '+all.items.filter(x=>x.on).length+' 項':''));
  const hidden=all.names?.filter(x=>x.private).length;
  fold('backupPrivate',(now.cannot?'這台電腦不能加密':now.lost?'密碼讀不出來了':now.password?'密碼已設好':'還沒有密碼')+(now.password?' · 全部加密':hidden?' · '+hidden+' 份私人':''),!!now.lost||!!now.bare&&!!now.done);
  fold('backupBack',now.cut?'還原沒有做完':latest===undefined?(now.done?'最近一次 '+now.done.time:'還沒有備份過'):latest?'最近一次 '+when(latest):'沒有可還原的備份',!!now.cut);
 }
 // What the last restore did, and one that is still not finished: [text, failed].
 const wayBack=()=>[[(!now.cut||now.restored?.failed)&&now.restored?.text,now.cut?.text].filter(Boolean).join('\n'),!!now.cut||!!now.restored?.failed];
 function show(){
  const busy=!!now.running;how();
  say('backupNote',told(),!!now.failed&&!busy);
  const hurt=now.done?.damaged;el('backupHurt').hidden=!hurt;
  say('backupDamaged',hurt?'有 '+count(hurt)+' 個備份檔案壞了，還原時會少掉裡面的內容。刪掉它們，下次備份就會重存電腦上還有的內容。':'',true);
  say('backupStyles',!now.folder?'':now.waiting?'還有 '+now.waiting+' 份選用的畫風沒有存過去'+(now.problem?'：'+now.problem:'')+'。連得上之後會自動補存。':now.last?lastStyle(now.last):'');
  el('backupNow').disabled=busy||!now.folder;el('backupStop').hidden=!busy;el('backupAnew').disabled=busy||removing;el('backupLock').hidden=!now.folder||!!locks()||!!now.cannot;el('backupRestore').disabled=busy||!pick.querySelector('input');el('backupGiveUp').hidden=busy||!now.cut;
  el('backupDaily').checked=now.daily;if(document.activeElement!==el('backupAt'))el('backupAt').value=now.at;
  const back=now.running?.do==='restore'?now.running:null;
  if(back)say('backupDone','正在還原'+(back.total?'：'+back.text+'，'+count(back.done)+'／'+count(back.total)+' 個':'')+'。');else if(now.cut||now.restored)say('backupDone',...wayBack());
 }
 function showAll(){
  const at=all.places.find(p=>p.path.toLowerCase()===now.folder.toLowerCase()),chosen=typing?OWN:at?.path??now.folder;
  setTip('backupTip','把畫風、訓練、歷史'+(all.videos?'、影片':'')+'和畫好的圖複製到另一個地方，每天一次。',now.password?'全部都會先用密碼加密。':'設好密碼，全部都會先加密。',old()==='all'?'只有你確認刪除時，工作台才會刪掉備份。':'備份完成後，會自動清掉'+(old()==='same'?'重複的檔案。':'已有較新版本的檔案。'),'用不到顯示卡，畫圖不會變慢。');
  const words='歷史紀錄、參考圖'+(all.videos?'、做好的影片':'')+'和畫好的圖',without=now.lost?'再輸入一次密碼之前，什麼都不會備份。':words+'不會備份，其他的會直接放過去，沒有加密。';
  el('backupItemsLock').textContent=now.password?'全部都會先加密。':now.cannot||now.lost?without:'現在沒有密碼：'+without+'在下面設好密碼，全部都會先加密。';
  el('backupPrivateLock').textContent=now.password?'全部都會加密，畫風、訓練、LoRA 和設定也一樣。檔名看不出內容。':(now.cannot||now.lost?'':'設好密碼，全部都會先加密再放過去，檔名也看不出內容。')+(now.lost?'':'沒有密碼時，')+without;
  el('backupNamesSay').textContent=locks()?'下面的開關現在用不到，但會記住：哪天沒有密碼，打開的就不會放過去。':'打開的就是私人的，沒有密碼時不會放過去。沒打開的會直接放過去，沒有加密，雲端硬碟的公司讀得到。';
  if(document.activeElement!==el('backupOld'))el('backupOld').value=old();say('backupOldSays',OLD[old()]);
  place.replaceChildren(new Option('不備份',''),...all.places.map(p=>new Option(p.kind in CLOUD?CLOUD[p.kind]+(p.name?'（'+p.name+'）':''):p.name+(p.same?'（和工作台同一顆硬碟）':''),p.path)),...(at||!now.folder?[]:[nameOption(now.folder,now.folder,30)]),new Option('選資料夾…',OWN));
  place.value=chosen;el('backupPath').hidden=!typing;if(document.activeElement!==folder)folder.value=now.folder;
  say('backupWhere',now.where in CLOUD?'檔案放在 '+now.folder+'，由 '+CLOUD[now.where]+' 程式上傳。'+(locks()?sealed():'沒有加密的檔案，'+cloud()+' 讀得到。'+(now.done||!all.names.length?'':'設好密碼就會全部加密，或先在下面標出私人的畫風。'))
   :now.folder?'檔案放在 '+now.folder+'。'+(at?.same?'這是同一顆硬碟，壞掉時會和工作台一起不見。':'')+(all.away?'現在連不上這個資料夾。':''):'');
  el('backupItems').replaceChildren(...all.items.map(item=>{
   const {label,box}=row(ITEMS[item.id],{keeps:true,on:item.on,note:item.files?count(item.files)+(item.id==='videos'?' 支':' 個')+' · '+weight(item.bytes):'沒有'});
   box.onchange=()=>void change({skip:all.items.filter(x=>x===item?!box.checked:!x.on).map(x=>x.id)});return label;}));
  names.replaceChildren(...all.names.map(name=>{
   const {label,box}=row(name.called,{keeps:true,on:name.private,note:(name.what.join('、')||'現在沒有')+(name.called===name.name?'':' · 資料夾「'+name.name+'」')});
   box.onchange=()=>void change({private:{[name.name]:box.checked}});return label;}));
  if(!all.names.length)names.textContent='現在沒有自訂的畫風，也沒有訓練。';
  say('backupExposed',bare(all.exposed),true);
  el('backupBare').hidden=!all.exposed.length;
  say('backupSecret',now.cannot?now.cannot+'所以這些內容不會備份。':now.password?'密碼已經存在這台電腦，只有你的 Windows 帳號讀得到。換了密碼，全部會用新密碼重新存一份。用舊密碼鎖的檔案會留著，還是要用舊密碼打開。':now.lost?'這台電腦存的密碼讀不出來了，換過 Windows 帳號或重新安裝時會這樣。請再輸入一次。用同一個密碼，已經放過的就不會重存。':'還沒有密碼。設好之後，全部都會備份，也都會加密。',!!now.lost&&!now.cannot);
 }
 const old=()=>now.old in OLD?now.old:'same',cloud=()=>now.where==='google'?'Google':'Microsoft';
 // With a password, on a cloud drive. A promise only when it was looked at, and holds for the names in the older lists too.
 function sealed(){
  const names=now.done?.named;
  return all.away?'之後放過去的內容都會加密。現在連不上這個資料夾，所以不知道裡面有沒有沒加密的檔案。':all.exposed.length||names==null?'之後放過去的內容都會加密。'
   :names?'檔案的內容都會加密。但有 '+count(names)+' 份舊清單沒有加密，'+cloud()+' 讀得到裡面的畫風、訓練和 LoRA 名稱。要清掉，把「舊的備份」改成「只留最新一份」，或到「備份裡的檔案」刪掉舊的「備份清單」。':'內容都會加密，'+cloud()+' 讀不到。';
 }
 // Files that lie there without a password. Whole folders are told in one line each. With a password everything should be locked, so then no single file is named.
 function bare(files){
  if(!files.length)return '';
  const kinds=locks()?[...new Set([...LOCKED,...files.filter(x=>x.includes('/')).map(x=>x.split('/')[0])])]:LOCKED;
  const folders=kinds.map(kind=>[kind,files.filter(x=>x.startsWith(kind+'/')).length]).filter(x=>x[1]),single=files.filter(x=>!kinds.some(kind=>x.startsWith(kind+'/')));
  return '備份的資料夾裡有 '+count(files.length)+' 個'+(locks()?'':'私人的')+'檔案沒有加密：\n'+[...folders.map(([kind,n])=>'「'+kind+'」資料夾裡的 '+count(n)+' 個檔案'),...single.slice(0,8),...(single.length>8?['…']:[])].join('\n')
   +'\n它們是舊版放的，或是在'+(locks()?'設密碼':'標成私人')+'之前放的。請先'+(now.password?'':now.lost?'再輸入一次密碼，再':'設密碼，再')+'按「現在備份」，存好加密的版本。'+(old()==='all'?'再到「備份裡的檔案」刪掉舊檔。':'存好之後，重複的舊檔會自動清掉。電腦上已經沒有的，和另一個工作台放的，會留著，要刪請到「備份裡的檔案」。')+'舊清單仍有檔名。'+(now.where in CLOUD?'記得清空雲端垃圾桶。':'');
 }
 // Two questions can be on their way at once. The answer to the earlier one never replaces what the later one brought.
 let asked=0,heard=0;
 async function ask(path,body){const turn=++asked,out=await askBackup(path,body);if(turn>heard){heard=turn;now=out;}return out;}
 async function read(files=true){
  const before=all.folder;all=await ask('?all=1');show();showAll();follow();
  if(before!==all.folder){
   el('backupFilesNow').textContent='展開查看';opened=null;latest=undefined;how();
   if(el('backupBack').open)await tryTo(listDates);
  }
  if(files&&fold.open)await loadFiles(opened?.kind);
 }
 async function change(what,id='backupNote'){
  try{await ask('',what);await read(!('old' in what));} // The files are the same until the next backup.
  catch(e){await read().catch(()=>{});fail(id,e,'沒有存下設定。');}
 }
 const soon=()=>!!now.cut?.alone; // The workbench goes on with it a few seconds after its start.
 // Until it has ended, also when the window was closed or a phone had no network meanwhile.
 async function follow(){
  if(following||!now.running&&!soon())return;
  following=true;const what=now.running?.do??'restore';let misses=0;
  while(now.running||soon()){
   await new Promise(done=>setTimeout(done,misses<10?1000:5000));
   try{await ask();misses=0;show();}catch{misses++;}
  }
  following=false;if(now.running)return;
  if(what==='backup'){latest=undefined;el('backupFilesNow').textContent='展開查看';}
  if(halted){halted=false;toast('已停止。做好的部分都留著。');}
  if(dialog.open){await read().catch(()=>{});if(el('backupBack').open)await listDates().catch(()=>{});if(what==='restore')el('backupDone').scrollIntoView({block:'nearest'});return;}
  const [said,bad]=what==='restore'?wayBack():[now.failed?.text??'備份好了。',now.failed];if(!said)return;
  if(bad)toastError(said);else toast(said.split('\n')[0]);
 }
 async function act(path,body={},id='backupNote',what='沒有開始。'){
  try{await ask(path,body);show();void follow();return true;}catch(e){fail(id,e,what);return false;}
 }
 // A folder with other things in it gets one more for the backup, called as in the list of the drives. One that holds a backup already goes on.
 const NAME='NoctQ 備份',holds=here=>here.trail.at(-1).name===NAME||here.folders.some(f=>f.name==='備份清單'),free=here=>!here.folders.length&&!here.pictures.length&&!here.others&&!here.words;
 // The folder of its own is only made with the first backup. So the window begins in the one around it.
 const around=path=>!path?null:path.endsWith(NAME)&&/[\\/]/.test(path.at(-NAME.length-1))?path.slice(0,-NAME.length).replace(/(?<!:)[\\/]$/,''):path;
 const within=here=>holds(here)||free(here)?here.path:here.path+(/[\\/]$/.test(here.path)?'':here.path.includes('\\')?'\\':'/')+NAME;
 place.onchange=()=>{
  typing=false;if(place.value!==OWN)return void change({folder:place.value});
  noctqPick(path=>void change({folder:path}),{title:'選放備份的資料夾',start:around(now.folder),at:within,left:showAll,
   about:here=>!here.path?'這些是工作台那台電腦上的資料夾。最好選另一顆硬碟，或雲端硬碟。':holds(here)?'這裡已經有備份，會接著放。':free(here)?'備份會直接放在這裡。':'這裡有別的東西，所以會放進裡面的「'+NAME+'」。',
   own:()=>{typing=true;showAll();caret(folder);}});
 };
 folder.onchange=()=>{typing=false;void change({folder:folder.value});};
 for(const [input,go] of [[folder,()=>folder.blur()],[secret,()=>el('backupKeep').click()],[el('backupOpen'),()=>el('backupRestore').click()]])input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();go();}}; // Enter would close the window.
 el('backupNow').onclick=()=>void act('/now');
 el('backupStop').onclick=()=>{halted=true;void act('/stop',{},'backupNote','沒有停止。');};
 el('backupLock').onclick=()=>{const part=el('backupPrivate');part.open=true;part.scrollIntoView({block:'start'});caret(secret);};
 el('backupDaily').onchange=()=>void change({daily:el('backupDaily').checked});
 el('backupOld').onchange=()=>void change({old:el('backupOld').value},'backupOldSays');
 el('backupAt').onchange=()=>{if(el('backupAt').value)void change({at:el('backupAt').value});else el('backupAt').value=now.at;};
 // 120 random bits. No letter looks like another one.
 el('backupMake').onclick=async()=>{
  const letters='0123456789abcdefghjkmnpqrstvwxyz',made=[...crypto.getRandomValues(new Uint8Array(24))].map(n=>letters[n%32]).join('').replace(/.{4}(?=.)/g,'$&-');
  secret.value=made;let copied=true;try{await navigator.clipboard.writeText(made);}catch{copied=false;secret.select();}
  say('backupSecret','密碼產生好了'+(copied?'，也複製好了':'，請先複製')+'。先貼進密碼管理器，再按「存下密碼」。');
 };
 el('backupKeep').onclick=async()=>{
  if(!secret.value)return say('backupSecret','請先填密碼，或按「產生密碼」。',true);
  if(await act('/password',{password:secret.value},'backupSecret','密碼沒有存下。')){secret.value='';await read().catch(()=>{});}
 };
 // ---------- the way back ----------
 async function listDates(){
  const {dates}=await askBackup('/dates'),was=now.cut?.date??date.value;
  latest=dates[0]||'';
  date.replaceChildren(...dates.map(d=>new Option(when(d),d)));if(dates.includes(was))date.value=was;
  el('backupDateTrash').hidden=!dates.length;
  if(!dates.length)el('backupVideoSkip').textContent='';
  if(!dates.length){pick.replaceChildren();say('backupGone','');say('backupCleared','');el('backupOpenRow').hidden=true;if(!now.restored&&!now.cut)say('backupDone',now.folder?'這個資料夾裡還沒有備份。':'請先在上面選放備份的位置。');}else await listItems();
  show();
 }
 async function listItems(){
  const chosen=date.value,out=await askBackup('/dates/'+encodeURIComponent(chosen));if(date.value!==chosen)return;
  el('backupVideoSkip').textContent=out.kinds.some(g=>g.kind==='影片')?'已有的影片會略過。其他項目':'';
  const rows=[],tops=[],add=(value,...told)=>{const {label,box}=row(...told);box.dataset.wanted=JSON.stringify(value);rows.push(label);return box;};
  // A locked file is known by its place, and by its name only on the computer that put it there. It stands with the others of its kind.
  const named={},rest=[],sum=list=>list.reduce((n,x)=>n+x.bytes,0);
  for(const x of out.private){const [kind,...name]=x.name.split('/');if(kind)(named[kind]??=[]).push({...x,name:name.join('/')});else rest.push(x);}
  for(const kind of new Set([...ORDER,...out.kinds.map(g=>g.kind),...Object.keys(named)])){
   const open=out.kinds.find(g=>g.kind===kind),g=open??{files:0,bytes:0,names:[],locked:true},locked=named[kind]??[];if(!open&&!locked.length)continue;
   const parts=g.names.length||locked.some(x=>x.name),files=g.files+locked.length;
   const top=add(parts?[]:[...(open?[kind]:[]),...locked.map(x=>x.at)],KINDS[kind]??kind,{on:true,note:(g.locked?'加密 · ':locked.length?'部分加密 · ':'')+(['歷史紀錄','設定'].includes(kind)?'':count(files)+(kind==='影片'?' 支':' 個')+' · ')+weight(g.bytes+sum(locked))});
   const under=!parts?[]:[...open&&!g.names.length?[add([kind],g.locked?'其他的':'沒有加密的',{on:true,under:true,note:count(g.files)+' 個'})]:[],
    ...g.names.map(name=>add([kind+'/'+name],name,{on:true,under:true})),...locked.map(x=>add([x.at],x.name||'看不出名稱的',{on:true,under:true,note:weight(x.bytes)}))];
   top.onchange=()=>under.forEach(box=>{box.checked=top.checked;});for(const box of under)box.onchange=()=>{top.checked=under.some(x=>x.checked);};
   if(under.length)tops.push([top,under]);
  }
  if(rest.length)add(rest.map(x=>x.at),'畫風、訓練和其他加密的內容',{on:true,note:count(rest.length)+' 份 · '+weight(sum(rest))});
  if(now.cut?.date===chosen){ // The same once more brings the rest.
   for(const label of rows){const box=label.querySelector('input'),value=JSON.parse(box.dataset.wanted);if(value.length)box.checked=value.every(x=>now.cut.wanted.includes(x));}
   for(const [top,under] of tops)top.checked=under.some(x=>x.checked);
  }
  pick.replaceChildren(...rows);el('backupOpenRow').hidden=!out.private.length&&!out.kinds.some(g=>g.locked);el('backupOpen').placeholder=now.password?'這台電腦有存，可以空白':'備份時設的密碼';
  const gone=out.gone||[],left=out.missing-gone.length;
  say('backupGone',[left>0&&'備份時少了 '+count(left)+' 個。',gone.length&&'現在少了 '+count(gone.length)+' 個檔案，其餘的仍可還原。',...gone].filter(Boolean).join('\n'),true);
  el('backupGone').scrollTop=0;
  say('backupCleared',out.cleared?count(out.cleared)+' 個已經清掉，因為別的日期有同樣的或較新的。請從'+(out.later?' '+when(out.later)+' 那次':'較新的日期')+'還原。':'');
  if(!now.restored)say('backupDone','');
  show();
 }
 const tryTo=what=>what().catch(e=>fail('backupDone',e,'讀不到備份。'));
 el('backupBack').ontoggle=()=>{if(el('backupBack').open)void tryTo(listDates);};
 date.onchange=()=>void tryTo(listItems);
 el('backupGiveUp').onclick=async()=>{if(await act('/stop',{},'backupDone','沒有存下。')&&!now.cut){say('backupDone','');toast('不再接著還原。補回的都留著。');}};
 el('backupRestore').onclick=async()=>{
  const wanted=[...pick.querySelectorAll('input:checked')].flatMap(box=>JSON.parse(box.dataset.wanted));
  if(!wanted.length)return say('backupDone','請先勾選要還原的項目。',true);
  if(await act('/restore',{date:date.value,wanted,password:el('backupOpen').value},'backupDone','沒有還原。'))el('backupOpen').value='';
 };
 // ---------- the files on disk ----------
 const fold=el('backupFiles'),list=el('backupList'),every=el('backupAll'),trash=el('backupTrash'),dateTrash=el('backupDateTrash'),anew=el('backupAnew'),anewRow=el('backupAnewRow');
 const bin='M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5';
 setIcon(el('backupUp'),'回到備份資料夾','M20 12H4m7-7-7 7 7 7');
 setIcon(trash,'刪除勾選的備份檔案',bin);setIcon(dateTrash,'刪除這次備份',bin);
 const kindName=kind=>kind==='damaged'?'壞掉的檔案':kind==='bare'?locks()?'沒有加密的檔案':'未加密的私人檔案':kind==='私人'?'私人（加密的檔案）':kind||'選用時的畫風';
 const amount=({files,bytes})=>count(files)+' 個 · '+weight(bytes);
 const when=d=>d.replace(/ (\d\d)(\d\d)(\d\d)/,' $1:$2:$3');
 const stamp=new Intl.DateTimeFormat('zh-TW',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const make=(tag,text='')=>{const node=document.createElement(tag);node.textContent=text;if(tag==='button')node.type='button';return node;};
 let catalog,opened=null,reading=0,shortcut,removing=false;
 function describe(name,note){
  const label=make('span',name);label.append(make('small',note));return label;
 }
 function directory(group){
  const name=kindName(group.kind),button=make('button'),cover=make('span');
  button.className='backup-entry';cover.className='folder-cover';
  setIcon(cover,name,'M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z');
  button.append(cover,describe(name,amount(group)));setIcon(button,'開啟'+name+'，'+amount(group),'m9 6 6 6-6 6').title='開啟'+name;
  button.onclick=()=>enter(group);return button;
 }
 function folders(){
  opened=null;el('backupTools').hidden=true;anewRow.hidden=!catalog.files;
  list.replaceChildren(...catalog.folders.filter(g=>g.kind!=='bare').map(directory));list.scrollTop=0;
  say('backupFileNote',catalog.files?'':now.running?.do==='backup'?'正在備份，做好就會列在這裡。':now.folder?'這裡還沒有備份檔案。':'請先選備份的位置。');
 }
 async function loadFiles(kind){
  const turn=++reading;opened=null;el('backupTools').hidden=anewRow.hidden=true;list.replaceChildren();
  say('backupFileNote','正在讀取備份…');
  try{
   const out=await askBackup('/files');if(turn!==reading||!fold.open)return;
   catalog=out;el('backupFilesNow').textContent=amount(out);latest=out.latest;how();
   const group=out.folders.find(g=>g.kind===kind);
   if(group)await enter(group);else folders();
   if(kind)fold.scrollIntoView({block:'start'}); // Before the rows were there the window could not scroll that far.
  }catch(e){if(turn===reading)fail('backupFileNote',e,'讀不到備份。');}
 }
 function enter(group){
  opened={...group,loaded:0,all:false,changed:new Set(),bytes:0,bytesTotal:group.bytes};
  el('backupKind').textContent=kindName(group.kind);el('backupTools').hidden=false;anewRow.hidden=true;
  list.replaceChildren();list.scrollTop=0;selectedFiles();return moreFiles();
 }
 // With 全選 the set holds only the exceptions, including after another page of rows arrives.
 function selectedFiles(){
  const {all,changed,bytes,files}=opened,n=all?files-changed.size:changed.size;
  every.checked=n===files;every.indeterminate=n>0&&!every.checked;
  el('backupChosen').hidden=!n;el('backupFree').textContent='已選 '+count(n)+' 個 · 可騰出 '+weight(bytes);
 }
 function fileRow(row){
  const item=make(row.picture?'div':'label'),check=make('input'),words=describe(row.name,stamp.format(row.time*1000)+' · '+weight(row.bytes));
  item.className='backup-entry';check.type='checkbox';check.checked=opened.all;check.setAttribute('aria-label','選取'+row.name);
  check.onchange=()=>{
   if(check.checked===opened.all)opened.changed.delete(row.at);else opened.changed.add(row.at);
   opened.bytes+=check.checked?row.bytes:-row.bytes;selectedFiles();
  };
  if(row.picture){
   const label=make('label'),look=make('button');
   label.append(check);setIcon(look,'查看'+row.name,'M3 4h18v16H3zM3 16l5-5 4 4 3-3 6 6M15 8h.01').title='看這張圖';look.append(words);
   look.onclick=()=>openImagePreview({title:'備份裡的圖',result:{url:'/api/backup/picture?'+new URLSearchParams({at:row.at})}},look);
   item.append(label,look);
  }else item.append(check,words);
  return item;
 }
 async function moreFiles(){
  const group=opened;if(!group||group.loading||group.loaded>=group.files)return;
  group.loading=true;if(!group.loaded)say('backupFileNote','正在讀取檔案…');
  try{
   const {rows}=await askBackup('/files?'+new URLSearchParams({kind:group.kind,start:group.loaded,version:catalog.version}));
   if(group!==opened)return;
   say('backupFileNote','');list.append(...rows.map(fileRow));group.loaded+=rows.length;
  }catch(e){if(group===opened)fail('backupFileNote',e,'讀不到檔案。');}
  finally{group.loading=false;}
 }
 list.onscroll=()=>{if(list.scrollHeight-list.scrollTop<list.clientHeight*2)void moreFiles();};
 every.onchange=()=>{
  opened.changed.clear();opened.all=every.checked;opened.bytes=opened.all?opened.bytesTotal:0;
  for(const box of list.querySelectorAll('input'))box.checked=opened.all;
  selectedFiles();
 };
 el('backupUp').onclick=folders;
 fold.ontoggle=()=>{
  if(fold.open)void loadFiles(shortcut);
  else{++reading;opened=null;list.replaceChildren();}
  shortcut=undefined;
 };
 for(const [id,kind] of [['backupBare','bare'],['backupHurt','damaged']])el(id).onclick=()=>{
  if(fold.open)void loadFiles(kind);else{shortcut=kind;fold.open=true;}
  fold.scrollIntoView({block:'start'});
 };
 function question(plan,{date,all:whole}){
  const dlg=el('purgeDialog'),body=el('purgeText'),loss=make('span');
  loss.className='backup-loss';
  el('purgeTitle').textContent=whole?'全部刪掉，重新備份？':date?'刪除這次備份？':'永久刪除 '+count(plan.files)+' 個檔案？';
  el('purgeConfirm').textContent=whole?'刪掉並重新備份':'永久刪除';
  if(plan.gone.length)loss.append(make('strong',plan.gone.length===1?'工作台裡已經沒有：'+plan.gone[0]:whole?'有些東西只有備份裡有，工作台已經沒有。':'有 '+count(plan.gone.length)+' 個檔案的內容，工作台裡已經沒有。'));
  loss.append((whole?'備份裡的 '+count(plan.files)+' 個檔案全部刪掉，'+(plan.dates.length?count(plan.dates.length)+' 次備份都不能再還原。':''):date?when(date)+'\n刪除清單和這次獨有的檔案，共 '+count(plan.files)+' 個。':'')+'可騰出 '+weight(plan.bytes)+'，不能復原。');
  body.replaceChildren(loss);
  if(whole&&plan.unknown)body.append(make('span','有 '+count(plan.unknown)+' 個檔案看不出內容，不知道工作台還有沒有。也會一起刪掉。'));
  if(whole)for(const said of anewWords())body.append(make('span',said));
  if(!date&&!whole&&plan.dates.length)body.append(make('span',(plan.lists?'這些日期將無法還原，檔案仍會保留：':'這些備份將無法還原所選的檔案：')+'\n'+plan.dates.map(when).join('\n')));
  if(plan.index&&!date&&!whole)body.append(make('span','刪掉加密的目錄，還原時可能連後來刪掉的圖也一起補回來。'));
  if(!whole&&plan.unreadable.length)body.append(make('span','讀不到這些清單：'+plan.unreadable.map(when).join('、')+'。'+(date?'只會刪除這次的清單。':'無法確認它們是否也用到這些檔案。')));
  if(!whole)body.append(make('span','工作台還有的，下次會再備份，除非在「要備份什麼」關掉。'));
  if(plan.gone.length>1)body.append(make('span','工作台裡已經沒有：'+plan.gone.join('、')));
  dlg.returnValue='cancel';dlg.showModal();body.scrollTop=0;
  return new Promise(done=>dlg.addEventListener('close',()=>done(dlg.returnValue==='purge'),{once:true}));
 }
 // What somebody should know before the whole backup goes. The new one holds only what is switched on, and without a password not even all of that.
 function anewWords(){
  const left=all.items?.filter(x=>!x.on&&x.files).map(x=>ITEMS[x.id])??[],bare=locks()?'':unlocked();
  if(unticked())return ['現在一項都沒有打開，所以不會有新的備份。',now.where in CLOUD&&'雲端的垃圾桶要另外清空，空間才會回來。'].filter(Boolean);
  return ['新的備份做好之前，不會有任何備份。',
   now.lost&&'這台電腦存的密碼讀不出來了。再輸入一次，新的備份才會開始。',
   !locks()&&'現在沒有密碼，所以畫風和訓練會直接放過去，沒有加密。'+(bare?bare+'不會備份。':''),
   left.length&&'沒有打開的不會再備份：'+left.join('、')+'。',
   old()!=='newest'&&'只想省空間的話，把「舊的備份」改成「只留最新一份」比較安全。',
   now.where in CLOUD&&'雲端的垃圾桶要另外清空，空間才會回來。'].filter(Boolean);
 }
 const unticked=()=>!!all.items&&!all.items.some(x=>x.on);
 async function remove(request){
  if(removing)return;
  const note=request.date?'backupDone':'backupFileNote',current=opened;
  request.folder=now.folder;
  removing=true;trash.disabled=dateTrash.disabled=anew.disabled=true;
  try{
   if(!request.date)say(note,'正在看備份裡有什麼…'); // With hundreds of dates it takes a while.
   const plan=await askBackup('/delete',request);
   if(!request.date)say(note,'');
   if(!dialog.open||request.folder!==now.folder||(request.date?request.date!==date.value:current!==opened))return;
   if(!await question(plan,request))return;
   if(request.all)say(note,'正在刪除…');
   const out=await askBackup('/delete',{...request,...(request.all?{again:true}:{}),confirm:plan.confirm}); // The workbench begins the new backup by itself, also when this page is gone by then.
   toast('已刪除 '+count(plan.files)+' 個檔案，騰出 '+weight(plan.bytes)+'。'+(!request.all?'':out.begun?'開始重新備份。':now.lost?'再輸入一次密碼，才會重新備份。':unticked()?'一項都沒有打開，所以沒有新的備份。':'等一下會重新備份。'));
   latest=undefined;if(!fold.open)el('backupFilesNow').textContent='展開查看';
   await read();if(el('backupBack').open)await listDates();
   if(request.all)el('backupNote').scrollIntoView({block:'nearest'});
  }catch(e){fail(note,e,'刪除未完成。');el(note).scrollIntoView({block:'nearest'});}
  finally{removing=false;trash.disabled=dateTrash.disabled=false;anew.disabled=!!now.running;}
 }
 trash.onclick=()=>{const files=[...opened.changed];void remove(opened.all?{kind:opened.kind,version:catalog.version,except:files}:{files});};
 dateTrash.onclick=()=>void remove({date:date.value});
 anew.onclick=()=>void remove({all:true});
 // ---------- one word on the page ----------
 async function watch(){
  try{
   await ask();how();if(now.running?.do==='restore'||soon())void follow();
   const news=[[TOLD,now.warning],[TOLD+'-cut',!soon()&&now.cut],[TOLD+'-before',now.before]].filter(([place,said])=>said&&localStorage.getItem(place)!==said.id);
   if(news.length&&el('notice').hidden){for(const [place,said] of news)localStorage.setItem(place,said.id);showNotice(news.map(([,said])=>said.text).join('\n'),'看備份設定',()=>openSettings('backupBox'),news.some(([,said])=>!ADVICE.includes(said.id)));} // Advice goes by itself on a phone.
  }catch{/* The page tells by itself when the workbench is away. */}
 }
 setTimeout(watch,8000);setInterval(watch,1800000);
 return {watch,going:()=>following?now.running:null,open:async()=>{typing=false;now.restored=null;say('backupDone','');try{await read();const back=el('backupBack');if(now.cut&&!back.open)back.open=true;else if(back.open)await listDates();}catch(e){fail('backupNote',e,'讀不到備份的設定。');}}};
})();
