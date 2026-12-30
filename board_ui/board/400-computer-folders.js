// The same for a file that lies on the computer of the workbench, and a look into its folders.
async function onComputer(what,path){
 const r=await fetch('/api/style-'+what,{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({path})});
 const out=await r.json().catch(()=>({}));if(!r.ok)throw Error(out.error||'沒有讀到，請再試一次。');
 if(out.kind==='lora')knowLora(out);
 return out;
}
const knowLora=({file,name,text})=>{trainedFiles=[...trainedFiles.filter(x=>x.file!==file),{file,name,text}];};
// A style from a file joins the looks of one's own. The same look only gets the files it lacks, and another one of the same name stands beside it.
async function takeLook(out){
 await readOwnLooks();
 const had=ownLooks.find(x=>x.name===out.name&&x.text===out.text&&!!x.soft===out.soft);
 if(had)return (await changeLook(had.name,look=>({...look,loras:[...(look.loras??[]),...out.loras.filter(x=>!look.loras?.some(y=>y.file===x.file))],lora:look.loras?look.lora:out.lora}))).name;
 return (await addLook({...out,taken:[GAME_LOOK,...looks].map(x=>x.name)})).name;
}
// The window that asked for a style is closed by now. The style is kept all the same, and a line says where.
async function keepStyle(out){
 if(out.kind==='training')return toast('已匯入「'+out.name+'」，在「畫風」選單的「訓練」裡。');
 if(out.kind==='lora'&&!out.text)return toast('「'+loraName(out.file)+'」已存到本機。編輯畫風時，用「加入 LoRA」就能選。');
 toast('已匯入「'+await (out.kind==='style'?takeLook(out):addTrained(out.name,out.text,out.file))+'」，在「畫風」選單就能選。');
}
// One window to bring a style in, from this device or from the disks of the workbench. The work goes on when it is closed, and is there again when it opens.
const importStyle=(()=>{
 const dialog=el('importDialog'),list=el('importList'),place=el('importPath'),note=el('importNote'),bar=el('importBar'),part=el('importPart'),stop=el('importStop'),KEPT='noctq.importFolder';
 let take=null,going=null,turn=0,above=null;
 const say=(text,failed=false)=>{note.textContent=text;note.className=failed?'error':'quiet';};
 const FOLDER='M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z',FILE='M7 3.5h6.5L19 9v9.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2ZM13 4v5.5h5.5';
 const when=time=>new Date(time*1000).toLocaleString('zh-TW',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
 function row(name,icon,told,press){
  const line=document.createElement('li'),button=document.createElement('button'),said=document.createElement('span'),more=document.createElement('small');
  button.type='button';setIcon(button,name,icon);button.removeAttribute('aria-label');button.removeAttribute('title');said.textContent=name;more.textContent=told;if(told)said.append(more);
  button.append(said);button.onclick=press;line.append(button);return line;
 }
 // at: a path, '' for the downloads, or null for the computer itself. again: the folder of the last time, which may be gone. said: what the window has to say when the list is there.
 async function look(at,again=false,said=null){
  const typed=place.value; // What somebody writes while the folder is read stays.
  const mine=++turn;say('正在讀資料夾…');
  let out;try{out=await onComputer('folder',at);}
  catch(e){if(mine!==turn)return;if(again&&at)return look('',false,said??['上次的資料夾現在讀不到，先打開「下載」。']);return say(reason(e,'請再試一次。'),true);}
  if(mine!==turn)return;
  if(out.file)return read(out.file);
  above=out.up;if(place.value===typed)place.value='';el('importUp').disabled=out.path===null;el('importAt').textContent=out.path??'這台電腦';
  if(out.path!==null)try{localStorage.setItem(KEPT,out.path)}catch{}
  list.replaceChildren(...out.files.map(f=>row(f.name,FILE,weight(f.bytes)+' · '+when(f.time)+(f.away?' · 還在雲端':''),()=>{place.value='';void read(f.path);})),...out.folders.map(f=>row(f.name,FOLDER,'',()=>look(f.path))));
  list.scrollTop=0;say(...said??[out.files.length||out.path===null?'':'這個資料夾裡沒有 .zip 或 .safetensors。']);
 }
 // One at a time, whichever window asked. The answer goes to the one that did.
 async function run(words,work,hint='請再試一次。'){
  if(going)return;
  const done=take;going=new AbortController();turn++;say('');dialog.toggleAttribute('data-busy',true);el('importDoing').textContent=words;
  let out;
  try{out=await work(going.signal);}
  catch(e){
   const off=e.name==='AbortError',said=[off?'已取消，沒有匯入。':reason(e,hint),!off];
   if(!dialog.open)toastError(said[0]);else if(list.childElementCount)say(...said);else void look(kept(),true,said);
  }finally{going=null;dialog.toggleAttribute('data-busy',false);bar.hidden=stop.hidden=true;part.textContent='';}
  if(!out)return;
  dialog.close();
  try{await done(out);}catch(e){toastError(reason(e,'請再試一次。'));}
 }
 const read=path=>run('正在從電腦讀「'+path.split(/[\\/]/).pop()+'」。雲端硬碟的檔案要等它下載。',()=>onComputer('file',path));
 const send=file=>run('正在上傳「'+file.name+'」。螢幕請保持亮著。',signal=>{
  bar.hidden=stop.hidden=false;bar.value=0;part.textContent='0%';
  return sendStyle(file,n=>{
   bar.value=n;part.textContent=Math.floor(n*100)+'%，'+weight(file.size*n)+'／'+weight(file.size);
   if(n===1){stop.hidden=true;el('importDoing').textContent='「'+file.name+'」傳好了，正在放進工作台。';} // From here on it lands, also when nobody waits for it.
  },signal);
 },'請再試一次。從手機上傳時，螢幕要一直亮著。');
 const kept=()=>{try{return localStorage.getItem(KEPT)??''}catch{return ''}};
 stop.onclick=()=>going?.abort();
 el('importPick').onclick=()=>el('importFile').click();
 el('importFile').onchange=()=>{const [file]=el('importFile').files;el('importFile').value='';if(file)void send(file);};
 el('importUp').onclick=()=>void look(above);el('importTop').onclick=()=>void look(null);
 el('importForm').onsubmit=e=>{e.preventDefault();if(going)return;if(place.value.trim())void look(place.value);else place.focus();};
 el('importClose').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{turn++;});
 dialog.addEventListener('dragover',e=>{if(e.dataTransfer?.types?.includes('Files'))e.preventDefault();});
 dialog.addEventListener('drop',e=>{const [file]=e.dataTransfer?.files??[];if(file){e.preventDefault();void send(file);}});
 // done: what to do with the style. file: one that is here already.
 return (done,file)=>{
  dialog.showModal();if(going)return;
  take=done;say('');place.value='';if(file)return void send(file);
  void look(kept(),true);
 };
})();
// From the list of styles the new one is chosen at once.
el('artImport').onclick=()=>importStyle(async out=>{
 if(out.kind==='training'||out.kind==='lora'&&!out.text)return keepStyle(out);
 const name=await (out.kind==='style'?takeLook(out):addTrained(out.name,out.text,out.file));
 setArt({key:'m:'+name,values:{}});artMenu.open=false;toast('已匯入並選用畫風「'+name+'」。');
});
