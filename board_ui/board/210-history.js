// Rows loaded beyond the newest page of the history and of the trash.
const pastRows=(key,more,size)=>({key,more,size,rows:[],query:'',left:null,cursor:Object.create(null)});
const past={jobs:pastRows('created','has_more','recent'),trash:pastRows('archived_at','trash_more','recent_trash')};
let olderBusy=false;
const firstPage=name=>(data[name]??[]).filter(j=>name==='trash'||!j.folder).slice(0,data[past[name].size]);
// What was just thrown away or brought back is in its new place at once. The server hears of one after the other, so a press never waits for the one before it.
const onTheWay=new Map(); // {id: {from: the list it leaves, to: the one it comes to, row: as it stands there, if that is known}}
let atWork=0,lastSent=Promise.resolve();
function asMoved(next,every=false){
 if(!onTheWay.size)return next;
 const out={...next};
 for(const [name,{key,more}] of Object.entries(past))if(next[name]){
  const after=(a,b)=>a[key]<b[key]||a[key]===b[key]&&a.id<b.id,last=next[name].at(-1),older=j=>!every&&next[more]===true&&!!last&&after(j,last); // Those are among the rows beyond this page, see sendOff().
  const stay=next[name].filter(j=>onTheWay.get(j.id)?.from!==name),here=new Set(stay.map(j=>j.id));
  const come=[...onTheWay.values()].filter(({to,row})=>to===name&&row&&(every||!row.folder&&!older(row))&&!here.has(row.id)).map(({row})=>row);
  out[name]=come.length?[...stay,...come].sort((a,b)=>after(a,b)?1:-1):stay;
 }
 return out;
}
// The canvas stays as it is until the server has answered.
function sendOff(ids,from,rows=[]){
 const to=from==='jobs'?'trash':'jobs',marks=new Map();
 for(const id of ids){const row=rows.find(j=>j.id===id),mark={from,to,row};marks.set(id,mark);onTheWay.set(id,mark);if(row?.folder&&to==='jobs')noctqFolders.keep([row]);else if(row)past[to].rows.push(row);}
 data.recent||=1;data.recent_trash||=1; // as again() in folders.js
 data=withOlder({...data,jobs:firstPage('jobs'),trash:firstPage('trash')});draw();return marks;
}
// marks: what sendOff() gave. A later press may have sent the same picture on its way again, and then only that one says where it is.
const atItsPlace=(marks,ids=[...marks.keys()])=>{for(const id of ids)if(marks.has(id)&&onTheWay.get(id)===marks.get(id))onTheWay.delete(id);};
function putBack(marks,from,rows){
 const ids=[...marks].filter(([id,mark])=>onTheWay.get(id)===mark).map(([id])=>id);if(from==='trash')forget(ids);
 if(ids.length)atItsPlace(sendOff(ids,from==='jobs'?'trash':'jobs',rows));listingTag=null;listingBody=null;void poll();
}
function oneByOne(work){archiving=true;atWork++;bulkUI();lastSent=lastSent.then(work).catch(console.error).finally(()=>{if(!--atWork){archiving=false;bulkUI();}});return lastSent;}
function withOlder(next){
 const told=next;next=asMoved(next);const out={...next};
 for(const [name,side] of Object.entries(past)){
  const page=next[name]??[],other=new Set((next[name==='jobs'?'trash':'jobs']??[]).map(j=>j.id));
  if(next[side.more]!==true)Object.assign(side,pastRows(side.key,side.more,side.size));
  else side.rows=pastPage([...firstPage(name),...side.rows],told[name]??[],side.key).filter(j=>!other.has(j.id)); // The page ends where the server says, also when its last row has just left.
  out[side.size]=page.length;out[name]=[...page,...side.rows];
 }
 const all=asMoved(noctqFolders.join(out),true);asPressed(all.jobs);return all;
}
// Every picture of a group. The older ones may not have been loaded yet.
async function wholeFamily(id,place=null){
 const all=()=>data.jobs.filter(j=>familyOf(j)===id),here=()=>place===null?all():all().filter(j=>placeOf(j)===place);
 if(all().length>=groupAll(id,all().map(placeOf).find(Boolean)))return here();
 const r=await fetch('/api/families/'+id,{cache:'no-store',signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error('讀不到這組較早的圖，請稍後再試。');
 const {jobs}=await r.json(),have=new Set(data.jobs.map(j=>j.id));past.jobs.rows.push(...jobs.filter(j=>!have.has(j.id)&&!j.folder));noctqFolders.keep(jobs);
 data=withOlder({...data,jobs:firstPage('jobs'),trash:firstPage('trash')});draw();
 return here();
}
function forget(ids){for(const side of Object.values(past))side.rows=side.rows.filter(j=>!ids.includes(j.id));}
const onlyStars=()=>!showTrash&&el('filter').value==='starred';
const wantedRows=()=>(onlyStars()?'★ ':'')+el('search').value.trim();
const sideNow=words=>showTrash?past.trash:noctqFolders.side(words)??past.jobs;
function renderMore(found,total){
 const s=wantedRows(),side=sideNow(s),more=(side.has??data[side.more])===true&&(side.query!==s||side.left!==false),button=el('more'),note=el('moreNote');
 const local=found>maxRows;
 button.hidden=!local&&!more;button.disabled=olderBusy;
 button.textContent=olderBusy?'載入中…':local?'顯示更多':onlyStars()?'找出更早的收藏':s?(showTrash?'搜尋整個垃圾桶':side.all?'搜尋整個資料夾':'搜尋全部記錄'):'載入更早的記錄';
 const all=showTrash?data.trash_count:side.all??data.count;note.hidden=local||!more||!Number.isInteger(all);
 note.textContent='已載入 '+total+' / '+all+' 筆。';
 endWatch.unobserve(button);endWatch.observe(button); // It tells anew whether the end is near, for the list may still be short.
}
// Whoever comes near the end of the list gets its next part without a press. The button stays for the keyboard, and for when a part failed or brought nothing to see.
let endStuck=null,endTimer=0;
const listNow=()=>[showTrash,noctqFolders.open(),el('filter').value,wantedRows()].join('\n');
const endWatch=new IntersectionObserver(seen=>{
 if(!seen.at(-1).isIntersecting){clearTimeout(endTimer);endTimer=0;endStuck=null;return;} // Whoever comes back to the end tries again.
 if(!endTimer&&!olderBusy&&endStuck!==listNow())endTimer=setTimeout(()=>{endTimer=0;if(endStuck!==listNow())void goOn(true);},el('search').value.trim()?300:0); // The words of a search are typed first.
},{root:el('history'),rootMargin:'0px 0px 100%'});
async function goOn(quiet=false){
 if(olderBusy||el('more').hidden)return;
 const list=listNow(),had=visibleJobs.length,side=sideNow(wantedRows());
 if(el('more').textContent==='顯示更多'){maxRows+=24;draw();}else await loadOlder({quiet});
 endStuck=visibleJobs.length>had||sideNow(wantedRows())!==side?null:list; // A search goes on in the folders when the finished ones have no more.
}
// plain: for the wall. It goes on below the finished pictures, whatever the library looks for.
async function loadOlder({plain=false,quiet=plain}={}){
 if(olderBusy)return;
 olderBusy=true;const trash=showTrash&&!plain,q=plain?'':wantedRows(),words=plain?'':el('search').value.trim(),starred=!plain&&onlyStars(),name=trash?'trash':'jobs',side=plain?past.jobs:sideNow(q);
 if(q!==side.query){side.query=q;side.left=null;}
 const began=side.cursor[q];let base=began??(q?null:side.folder?side.last:firstPage(name).at(-1)),fresh=[],left=true,placed;
 draw();
 try{while(!fresh.length&&left){ // A page that is here already is passed over.
  const r=await fetch('/api/jobs?'+new URLSearchParams({...(base?{before:base.id}:{}),...(words?{q:words}:{}),...(starred?{starred:'1'}:{}),...(trash?{trash:'1'}:{}),...(side.folder?{folder:side.folder}:{})}),{cache:'no-store',signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw Error('讀不到更早的記錄，請稍後再試。');
  const page=await r.json(),found=page[name],have=new Set(data[name].map(j=>j.id));fresh=found.filter(j=>!have.has(j.id));
  base=found.at(-1)??base;left=page[side.more]===true&&found.length>0;placed=page.placed;if(side.folder)noctqFolders.keep(fresh,page.groups);else side.rows.push(...fresh);
  }
  if(side.query===q&&side.cursor[q]===began){side.cursor[q]=base;side.left=left;} // Else this list was begun anew meanwhile, see folders.js.
  data=withOlder({...data,jobs:firstPage('jobs'),trash:firstPage('trash')});noctqFolders.loaded(placed);
  if(!fresh.length&&!left&&!quiet)toast('沒有更早的記錄了。');
 }catch(e){if(plain)side.left=false;toastError(reason(e,'請稍後再試。'));}
 finally{olderBusy=false;if(!plain)maxRows+=24;draw();if(plain)wallAsks();}
}
