let managing=false,showTrash=false,selected=new Set(),visibleJobs=[],archiving=false,reading=false,styleText='',reportSlot=0,pendingArchive=null,lastArchive=null,visionStart=0,visionTimer,readingSlot=0;
const eligible=j=>['done','failed'].includes(j.status);
function bulkUI(){
 el('history').classList.toggle('is-managing',managing);el('historyTip').hidden=managing;
 el('trash').setAttribute('aria-pressed',String(showTrash));el('gallery').setAttribute('aria-pressed',String(!showTrash&&!noctqFolders.open()));noctqFolders.bulk();
 const n=data.trash_count??(data.trash??[]).length;el('trash-count').textContent=n;el('trash-count').hidden=!n;
 el('trashHint').hidden=!showTrash;
 el('trash').setAttribute('aria-label',n?'垃圾桶，'+n+' 筆':'垃圾桶');
 const waiting=data.owned_png_purge&&(data.active||data.analyzing);
 const policy=waiting?'正在執行任務。任務結束後可永久刪除。參考圖仍會保留。':data.owned_png_purge?'永久刪除會一併清除已核實的獨佔成品 PNG。參考圖、舊版及共用檔案保留。':'可還原或刪除工作台記錄。刪除後原始 PNG 仍保留。';
 const hint=el('trashHint').querySelector('p');if(hint.textContent!==policy)hint.textContent=policy;
 const canPurge=showTrash&&!!data.trash_revision&&!archiving&&!waiting;
 el('purgeAll').disabled=!canPurge||n===0;
 el('purgeSelected').hidden=!showTrash;
 el('purgeSelected').disabled=!canPurge||!selected.size;
 el('manage').setAttribute('aria-pressed',String(managing));el('manage').textContent=managing?'完成':'多選';
 el('bulkbar').hidden=!managing;el('selectedCount').textContent='已選 '+selected.size+' 筆';
 el('bulkAction').textContent=showTrash?'還原所選':'移到垃圾桶';el('bulkAction').classList.toggle('archive-row',!showTrash);el('bulkAction').disabled=!selected.size||archiving;
 const list=visibleJobs.filter(eligible);
 el('selectVisible').textContent=list.length&&list.every(j=>selected.has(j.id))?'取消本頁選取':'選取本頁';
 el('selectVisible').disabled=archiving||!list.length;talk?.bulk();
}
function switchHistory(trash){
 if(showTrash===trash)return;
 showTrash=trash;managing=false;selected.clear();el('filter').value='all';el('search').value='';maxRows=PAGE_ROWS;draw();
}
el('gallery').onclick=()=>switchHistory(false);
el('trash').onclick=()=>switchHistory(true);
el('manage').onclick=()=>{managing=!managing;selected.clear();draw();if(managing&&!el('selectVisible').disabled)el('selectVisible').focus();};
el('selectVisible').onclick=()=>{const list=visibleJobs.filter(eligible);const had=list.every(j=>selected.has(j.id));for(const j of list){if(had)selected.delete(j.id);else selected.add(j.id);}draw();};
function confirmArchive(ids,archive){
 if(!ids.length||archiving&&!atWork)return;
 const dlg=el('archiveDialog');if(dlg.open)return;
 pendingArchive={ids:[...ids],archive,returnTo:document.activeElement};
 const kept=archive?ids.filter(id=>data.jobs.find(j=>j.id===id)?.starred).length:0;
 el('archiveTitle').textContent=archive?'移到垃圾桶：'+ids.length+' 筆':'還原 '+ids.length+' 筆';
 el('archiveText').textContent=archive?(kept?'其中 '+kept+' 張是收藏。':'')+'只移動工作台記錄，保留原始 PNG。移動後可復原。':'還原後會重新顯示在歷史。';
 el('archiveConfirm').textContent=archive?'移到垃圾桶':'還原';
 dlg.returnValue='cancel';dlg.showModal();
}
el('bulkAction').onclick=()=>confirmArchive([...selected],!showTrash);
async function changeArchive(ids,archive){
 const res=await fetch('/api/archive',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({ids,archive}),signal:AbortSignal.timeout(12000)});
 const j=await res.json();if(!res.ok)throw Error(j.error??'變更未完成。');return j;
}
el('archiveDialog').addEventListener('close',()=>{
 const change=pendingArchive;pendingArchive=null;
 if(el('archiveDialog').returnValue==='apply'&&change)void archiveNow(change.ids,change.archive,null,change.returnTo);
});
// Where the keyboard goes when the control that had it is gone.
const restingPlace=()=>document.querySelector('.batch-dialog[open] .batch-close')??el(el('history').hidden?'moreOpen':showTrash?'trash':'gallery');
// The same button once more, in the row or the card that has come back.
const cameBack=control=>{const mark=control?.dataset?.batchFocus,row=control?.closest?.('.job');return mark?document.querySelector('[data-batch-focus="'+mark+'"]'):row?el(row.id)?.querySelector('.archive-row'):null;};
async function archiveNow(ids,archive,next=null,returnTo=document.activeElement,kept=0){
 if(!ids.length||archiving&&!atWork)return; // Not while something is deleted for good.
 const now=performance.now(),unread=failedSince(now-1500),since=unread?now-1500:now; // unread: the failure of the press before this one has only just come. It stays.
 const from=archive?'jobs':'trash',rows=(data[from]??[]).filter(j=>ids.includes(j.id)),done=n=>'已移到垃圾桶 '+n+' 筆'+(kept?'，收藏的 '+kept+' 張留下':''),chosen=ids.filter(id=>selected.has(id));
 for(const id of ids)selected.delete(id);const marks=sendOff(ids,from);if(archive&&!unread)toast(done(ids.length),true);
 let parked=null;if(!returnTo?.isConnected||document.activeElement===document.body){parked=next?.()??restingPlace();parked.focus({preventScroll:true});}
 return oneByOne(async()=>{
 if(archive)lastArchive=null; // Whoever undoes it in the meantime means this one.
 try{
  const {changed,ids:moved}=await changeArchive(ids,archive);
  const others=ids.filter(id=>!moved.includes(id));if(others.length){atItsPlace(marks,others);listingTag=null;listingBody=null;}
  forget(ids);
  await poll();
  if(archive&&changed)lastArchive={ids:moved,rows:rows.filter(j=>moved.includes(j.id)),expires:Date.now()+12000};
  if(!archive&&lastArchive){lastArchive.ids=lastArchive.ids.filter(id=>!ids.includes(id));if(!lastArchive.ids.length)lastArchive=null;}
  if(!failedSince(since)){if(!archive)toast('已還原 '+changed+' 筆');else if(atWork<2)toast(done(changed),!!changed,undefined,true);}
  if(document.activeElement===document.body)(next?.()??restingPlace()).focus({preventScroll:true});
 }catch(e){for(const id of chosen)selected.add(id);putBack(marks,from,rows);toastError('變更沒有完成。'+reason(e,'請看過圖庫再試一次。'));if(parked&&[parked,document.body].includes(document.activeElement))cameBack(returnTo)?.focus({preventScroll:true});}
 finally{atItsPlace(marks);}
 });
}
let pendingPurge=null;
function openPurge(mode,items=selected){
 const ids=[...items];
 const count=mode==='all'?data.trash_count:ids.length;
 if(!showTrash||!count||!data.trash_revision||archiving)return;
 if(data.owned_png_purge&&(data.active||data.analyzing)){toast('請等目前工作完成再永久刪除。');return}
 const dlg=el('purgeDialog');
 if(dlg.open)return;
 const remove=data.owned_png_purge===true;
 pendingPurge={mode,ids:mode==='all'?undefined:ids,revision:data.trash_revision,confirm:true,delete_owned_png:remove};
 el('purgeText').textContent=remove?(mode==='all'?'整個垃圾桶的 '+count+' 筆記錄':'所選的 '+count+' 筆記錄')+'與已核實的專屬成品 PNG 將永久刪除，無法復原。保留上傳的參考圖、遮罩、共用及無法核實的檔案。需要回放時請先還原並下載封裝。':'只刪除工作台記錄，保留圖片。';
 el('purgeConfirm').textContent=remove?'永久刪除記錄與成品':'永久刪除記錄';
 el('purgeTitle').textContent=mode==='all'?'清空垃圾桶：'+count+' 筆':count===1?'永久刪除這筆記錄':'永久刪除所選 '+count+' 筆';
 dlg.returnValue='cancel';dlg.showModal();
}
el('purgeAll').onclick=()=>openPurge('all');
el('purgeSelected').onclick=()=>openPurge('selected');
el('purgeDialog').addEventListener('close',async()=>{
 const request=pendingPurge;pendingPurge=null;
 if(el('purgeDialog').returnValue!=='purge'||!request||archiving)return;
 archiving=true;bulkUI();
 try{
  const res=await fetch('/api/trash/purge',{method:'POST',signal:AbortSignal.timeout(12000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(request)});
  const result=await res.json();if(!res.ok)throw Error(result.error??'刪除未完成。');
  if(request.ids)forget(request.ids);
  selected.clear();lastArchive=null;el('trash').focus({preventScroll:true});
  const note=request.delete_owned_png&&Number.isInteger(result.removed_png)?'刪除成品 '+result.removed_png+' 張，保留 '+result.kept_png+' 張。':'保留所有圖片。';
  toast('已永久刪除 '+result.changed+' 筆記錄。'+note);
 }catch(e){toastError('永久刪除沒有確認。'+reason(e,'請查看更新後的垃圾桶。'));}
 finally{archiving=false;await poll();bulkUI();}
});
async function undoArchive(){
 if(archiving&&!atWork)return;
 const since=performance.now();
 return oneByOne(async()=>{
 if(!lastArchive||lastArchive.expires<Date.now())return;
 const {ids,rows}=lastArchive,gone=(data.trash??[]).filter(j=>ids.includes(j.id)),marks=new Set(rows.map(familyOf)).size===rows.length?sendOff(ids,'trash',rows):new Map(); // How many a group has, only the server knows.
 try{
  const j=await changeArchive(ids,false);lastArchive=null;selected.clear();await poll();
  if(document.activeElement===el('undoArchive')||document.activeElement===document.body)restingPlace().focus({preventScroll:true});
  if(!failedSince(since))toast('已復原 '+j.changed+' 筆');
 }catch(e){putBack(marks,'trash',gone);toastError('復原沒有完成。'+reason(e,'請到垃圾桶還原。'));}finally{atItsPlace(marks);}
 });
}
el('undoArchive').onclick=()=>{const action=undoAction;if(action){hideToast();action();}else void undoArchive();};
