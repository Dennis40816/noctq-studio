'use strict';
// The backup part of the settings, and one sentence on the page when backups stop working. The workbench does the work, so the page may be closed.
async function askBackup(path='',body){
 const r=await fetch('/api/backup'+path,{cache:'no-store',signal:AbortSignal.timeout(600000),...(body?{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(body)}:{})});
 const out=await r.json().catch(()=>({}));if(!r.ok)throw Error(out.error||'請再試一次。');
 return out;
}
const backups=(()=>{
 const ITEMS={styles:'自訂畫風',training:'訓練資料',loras:'選用中的 LoRA',history:'歷史紀錄、參考圖、草稿和對話',pictures:'畫好的圖',settings:'工作台設定',results:'沒選用的 LoRA'};
 const LOCKED=['歷史紀錄','參考圖','草稿和對話的圖','圖片'],KINDS={'訓練':'訓練資料','LoRA':'LoRA','圖片':'畫好的圖','設定':'工作台設定（放在旁邊，不會套用）'},CLOUD={google:'Google Drive',onedrive:'OneDrive'},OWN='own',TOLD='noctq-backup-told';
 const dialog=el('settingsDialog'),place=el('backupPlace'),folder=el('backupFolder'),names=el('backupNames'),pick=el('backupPick'),date=el('backupDate'),secret=el('backupPassword');
 let now={},all={},following=false,typing=false,halted=false;
 const count=n=>n.toLocaleString();
 const say=(id,text,failed=false)=>{const e=el(id);e.textContent=text;e.hidden=!text;e.className=failed?'error':'quiet';};
 const fail=(id,e,what)=>{const said=what+reason(e,'請再試一次。');say(id,said,true);if(!dialog.open)toastError(said);};
 function row(name,{on=false,note='',under=false,off=false}={}){
  const label=document.createElement('label'),box=document.createElement('input'),text=document.createElement('span'),small=document.createElement('small');
  label.className='pack-row'+(under?' under':'');box.type='checkbox';box.checked=on;box.disabled=off;text.textContent=name;small.textContent=note;label.append(box,text,small);
  return {label,box};
 }
 function told(){
  const {running:r,done,failed}=now,where=now.where in CLOUD?'已放進 '+CLOUD[now.where]+' 的資料夾':'已存進備份資料夾';
  if(r?.do==='backup')return '正在備份'+(r.total?'：'+(r.text||'')+'，'+count(r.done)+'／'+count(r.total)+' 個':'，先看有什麼變動')+(r.bytes?'，已複製 '+weight(r.bytes):'')+'。';
  if(!now.folder)return '還沒有備份。選一個位置就會開始，每天一次。';
  const said=[];
  if(failed)said.push('上次沒有成功（'+failed.time+'）：'+failed.text.replace(/。?$/,'。')+(now.daily?'大約一小時後會再試。':''));
  if(done){
   said.push('上次備份：'+done.time+'。'+(done.files?'多了 '+count(done.files)+' 個檔案（'+weight(done.bytes)+'），'+where+'。':'沒有新的東西要存。')+'備份一共 '+weight(done.used)+'。');
   if(done.missed.length)said.push('有 '+done.missed.length+' 個沒有存成，下次會再試：'+done.missed.slice(0,5).join('、')+'。');
   if(done.busy)said.push('「'+done.busy+'」正在處理，做完會補上。');
  }else if(!failed)said.push('還沒有備份過。'+(now.daily?'每天 '+now.at+' 會自動做，也可以現在就按「現在備份」。':'')+(all.items?'勾選的一共 '+weight(all.items.reduce((n,x)=>n+(x.on?x.bytes:0),0))+'。':''));
  if(!now.daily)said.push('每天自動備份沒有打開。');
  if(!now.password){const left=unlocked();if(left)said.push((now.cannot||(now.lost?'這台電腦存的密碼讀不出來了，':'還沒有密碼，'))+'所以沒有備份'+left+'。'+(now.cannot?'':'到下面的「密碼與私人的內容」'+(now.lost?'再輸入一次':'設好密碼')+'，就會一起備份。')+'其他的照常備份。');}
  return said.join('\n');
 }
 // What there is, but does not go anywhere without a password.
 function unlocked(){
  const there=id=>all.items?.some(x=>x.id===id&&x.on&&x.files),waits=all.waits??now.done?.waits;
  return [there('history')&&'歷史紀錄、參考圖、草稿和對話',there('pictures')&&'畫好的圖',waits&&waits+' 份私人的畫風或訓練'].filter(Boolean).join('、');
 }
 // The same in a few words, beside the name of the group and of what is folded away.
 function how(){
  const left=all.exposed??now.done?.exposed,bare=Array.isArray(left)?left.length:left; // An older version kept the names.
  const [text,bad]=now.running?.do==='backup'?['正在備份']:now.running?['正在還原']:!now.folder?['還沒設定']:now.failed?['上次沒有成功',true]:now.lost?['密碼讀不出來了',true]:bare?['有私人的檔案沒有加密',true]
   :now.warning&&now.warning.id!=='bare'?[now.done?'很久沒有備份':'還沒有備份過',true]:!now.done?['還沒有備份過']:now.bare?['圖和歷史還沒備份，要設密碼',true]:['上次 '+now.done.time+(now.daily?'':'，不會自動做')];
  settingsWindow.tell('backupBox',text,bad);
  const fold=(id,said,failed=false)=>{el(id+'Now').textContent=said;el(id).classList.toggle('warned',failed);};
  fold('backupMore',(!now.folder?'選好位置就會做':now.daily?'每天 '+now.at:'不會自動做')+(all.items?' · '+all.items.filter(x=>x.on).length+' 項':''));
  const hidden=all.names?.filter(x=>x.private).length;
  fold('backupPrivate',(now.cannot?'這台電腦不能加密':now.lost?'密碼讀不出來了':now.password?'密碼已設好':'還沒有密碼')+(hidden?' · '+hidden+' 份私人':''),!!now.lost||!!now.bare&&!!now.done);
  fold('backupBack',now.done?'最近一次 '+now.done.time:'還沒有備份過');
 }
 function show(){
  const busy=!!now.running;how();
  say('backupNote',told(),!!now.failed&&!busy);
  say('backupStyles',!now.folder?'':now.waiting?'還有 '+now.waiting+' 份選用的畫風沒有存過去'+(now.problem?'：'+now.problem:'')+'。連得上之後會自動補存。':now.last?'最近選用的畫風：'+now.last.file+'，'+now.last.time+'。':'');
  el('backupNow').disabled=busy||!now.folder;el('backupStop').hidden=!busy;el('backupLock').hidden=!now.bare;el('backupRestore').disabled=busy||!pick.querySelector('input');
  el('backupDaily').checked=now.daily;if(document.activeElement!==el('backupAt'))el('backupAt').value=now.at;
  const back=now.running?.do==='restore'?now.running:null;
  if(back)say('backupDone','正在還原'+(back.total?'：'+back.text+'，'+count(back.done)+'／'+count(back.total)+' 個':'')+'。');else if(now.restored)say('backupDone',now.restored.text,now.restored.failed);
 }
 function showAll(){
  const at=all.places.find(p=>p.path.toLowerCase()===now.folder.toLowerCase()),chosen=typing?OWN:!now.folder?'':at?at.path:OWN;
  place.replaceChildren(new Option('不備份',''),...all.places.map(p=>new Option(p.kind in CLOUD?CLOUD[p.kind]+(p.name?'（'+p.name+'）':''):p.name+(p.same?'（和工作台同一顆硬碟）':''),p.path)),new Option('自己填路徑…',OWN));
  place.value=chosen;el('backupPath').hidden=chosen!==OWN;if(document.activeElement!==folder)folder.value=folder.title=now.folder;
  say('backupWhere',now.where in CLOUD?'檔案放在 '+now.folder+'，由 '+CLOUD[now.where]+' 程式上傳。沒有加密的檔案，'+(now.where==='google'?'Google':'Microsoft')+' 讀得到。'+(now.done||!all.names.length?'':'私人的畫風請先在下面勾起來。')
   :at?'檔案放在 '+now.folder+'。'+(at.same?'這是同一顆硬碟，壞掉時會和工作台一起不見。':''):'');
  el('backupItems').replaceChildren(...all.items.map(item=>{
   const {label,box}=row(ITEMS[item.id],{on:item.on,note:item.files?count(item.files)+' 個 · '+weight(item.bytes):'沒有'});
   box.onchange=()=>void change({skip:all.items.filter(x=>x===item?!box.checked:!x.on).map(x=>x.id)});return label;}));
  names.replaceChildren(...all.names.map(name=>{
   const {label,box}=row(name.called,{on:name.private,note:(name.what.join('、')||'現在沒有')+(name.called===name.name?'':' · 資料夾「'+name.name+'」')});
   box.onchange=()=>void change({private:{[name.name]:box.checked}});return label;}));
  if(!all.names.length)names.textContent='現在沒有自訂的畫風，也沒有訓練。';
  say('backupExposed',bare(all.exposed),true);
  say('backupSecret',now.cannot?now.cannot+'所以這些內容不會備份。':now.password?'密碼已經存在這台電腦，只有你的 Windows 帳號讀得到。換了密碼，會用新密碼重新存一份。舊的備份還是要用舊密碼打開。':now.lost?'這台電腦存的密碼讀不出來了，換過 Windows 帳號或重新安裝時會這樣。請再輸入一次。用同一個密碼，已經放過的就不會重存。':'還沒有密碼。設好之後，這些內容才會放過去。',!!now.lost&&!now.cannot);
 }
 // Files that lie there without a password. Whole folders of an older version are told in one line each.
 function bare(files){
  if(!files.length)return '';
  const folders=LOCKED.map(kind=>[kind,files.filter(x=>x.startsWith(kind+'/')).length]).filter(x=>x[1]),single=files.filter(x=>!LOCKED.some(kind=>x.startsWith(kind+'/')));
  return '備份的資料夾裡有 '+count(files.length)+' 個私人的檔案沒有加密：\n'+[...folders.map(([kind,n])=>'「'+kind+'」資料夾裡的 '+count(n)+' 個檔案'),...single.slice(0,8),...(single.length>8?['…']:[])].join('\n')
   +'\n它們是舊版放的，或是在標成私人之前放的。工作台不會刪備份。'+(now.password?'請先按「現在備份」，存好加密的版本，':'請先設密碼、按「現在備份」，')+'再自己到那個資料夾刪除'+(now.where in CLOUD?'，也要清掉雲端的垃圾桶':'')+'。刪掉之後，舊日期的備份就拿不回這些檔案。之前的備份清單裡，也看得到它們的名稱。';
 }
 // Two questions can be on their way at once. The answer to the earlier one never replaces what the later one brought.
 let asked=0,heard=0;
 async function ask(path,body){const turn=++asked,out=await askBackup(path,body);if(turn>heard){heard=turn;now=out;}return out;}
 async function read(){all=await ask('?all=1');show();showAll();follow();}
 async function change(what,id='backupNote'){
  try{await ask('',what);await read();}
  catch(e){await read().catch(()=>{});fail(id,e,'沒有存下設定。');}
 }
 // Until it has ended, also when the window was closed or a phone had no network meanwhile.
 async function follow(){
  if(following||!now.running)return;
  following=true;const what=now.running.do;let misses=0;
  while(now.running){
   await new Promise(done=>setTimeout(done,misses<10?1000:5000));
   try{await ask();misses=0;show();}catch{misses++;}
  }
  following=false;if(now.running)return;
  if(halted){halted=false;toast('已停止。做好的部分都留著。');}
  if(dialog.open){await read().catch(()=>{});if(el('backupBack').open)await listDates().catch(()=>{});if(what==='restore')el('backupDone').scrollIntoView({block:'nearest'});return;}
  const bad=what==='restore'?now.restored?.failed:now.failed,said=what==='restore'?now.restored?.text??'':now.failed?.text??'備份好了。';
  if(bad)toastError(said);else toast(said.split('\n')[0]);
 }
 async function act(path,body={},id='backupNote',what='沒有開始。'){
  try{await ask(path,body);show();void follow();return true;}catch(e){fail(id,e,what);return false;}
 }
 place.onchange=()=>{typing=place.value===OWN;if(!typing)return void change({folder:place.value});el('backupPath').hidden=false;caret(folder);};
 folder.onchange=()=>{typing=false;void change({folder:folder.value});};
 for(const [input,go] of [[folder,()=>folder.blur()],[secret,()=>el('backupKeep').click()],[el('backupOpen'),()=>el('backupRestore').click()]])input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();go();}}; // Enter would close the window.
 el('backupNow').onclick=()=>void act('/now');
 el('backupStop').onclick=()=>{halted=true;void act('/stop',{},'backupNote','沒有停止。');};
 el('backupLock').onclick=()=>{const part=el('backupPrivate');part.open=true;part.scrollIntoView({block:'start'});caret(secret);};
 el('backupDaily').onchange=()=>void change({daily:el('backupDaily').checked});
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
  const {dates}=await askBackup('/dates'),was=date.value;
  date.replaceChildren(...dates.map(d=>new Option(d.replace(/ (\d\d)(\d\d)(\d\d).*/,' $1:$2:$3'),d)));if(dates.includes(was))date.value=was;
  if(!dates.length){pick.replaceChildren();if(!now.restored)say('backupDone',now.folder?'這個資料夾裡還沒有備份。':'請先在上面選放備份的位置。');}else await listItems();
  show();
 }
 async function listItems(){
  const chosen=date.value,out=await askBackup('/dates/'+encodeURIComponent(chosen));if(date.value!==chosen)return;
  const rows=[],add=(value,...told)=>{const {label,box}=row(...told);box.dataset.wanted=JSON.stringify(value);rows.push(label);return box;};
  for(const g of out.kinds){
   const top=add(g.names.length?[]:[g.kind],KINDS[g.kind]??g.kind,{on:true,note:(g.locked?'加密 · ':'')+(g.kind==='歷史紀錄'?'':count(g.files)+' 個 · ')+weight(g.bytes)});
   const under=g.names.map(name=>add([g.kind+'/'+name],name,{on:true,under:true}));
   top.onchange=()=>under.forEach(box=>{box.checked=top.checked;});for(const box of under)box.onchange=()=>{top.checked=under.some(x=>x.checked);};
  }
  const named=out.private.filter(x=>x.name),rest=out.private.filter(x=>!x.name),sum=list=>weight(list.reduce((n,x)=>n+x.bytes,0));
  for(const x of named)add([x.at],x.name.replace('/','「')+'」',{on:true,note:'私人 · '+weight(x.bytes)});
  if(rest.length)add(rest.map(x=>x.at),'私人的內容',{on:true,note:rest.length+' 份 · '+sum(rest)});
  pick.replaceChildren(...rows);el('backupOpenRow').hidden=!out.private.length&&!out.kinds.some(g=>g.locked);el('backupOpen').placeholder=now.password?'這台電腦有存，可以空白':'備份時設的密碼';
  if(out.missing)say('backupDone','這次備份沒有做完，少了 '+out.missing+' 個。');else if(!now.restored)say('backupDone','');
  show();
 }
 const tryTo=what=>what().catch(e=>fail('backupDone',e,'讀不到備份。'));
 el('backupBack').ontoggle=()=>{if(el('backupBack').open)void tryTo(listDates);};
 date.onchange=()=>void tryTo(listItems);
 el('backupRestore').onclick=async()=>{
  const wanted=[...pick.querySelectorAll('input:checked')].flatMap(box=>JSON.parse(box.dataset.wanted));
  if(!wanted.length)return say('backupDone','請先勾選要還原的項目。',true);
  if(await act('/restore',{date:date.value,wanted,password:el('backupOpen').value},'backupDone','沒有還原。'))el('backupOpen').value='';
 };
 // ---------- one word on the page ----------
 async function watch(){
  try{
   await ask();how();const {warning}=now;
   if(warning&&localStorage.getItem(TOLD)!==warning.id&&el('notice').hidden){localStorage.setItem(TOLD,warning.id);showNotice(warning.text,'看備份設定',()=>openSettings('backupBox'),!['none','bare'].includes(warning.id));} // Those two are advice. On a phone they go by themselves.
  }catch{/* The page tells by itself when the workbench is away. */}
 }
 setTimeout(watch,8000);setInterval(watch,1800000);
 return {watch,going:()=>following?now.running:null,open:async()=>{typing=false;now.restored=null;say('backupDone','');try{await read();if(el('backupBack').open)await listDates();}catch(e){fail('backupNote',e,'讀不到備份的設定。');}}};
})();
