el('keys').onclick=()=>{if(!el('keysDialog').open)el('keysDialog').showModal();};
document.addEventListener('keydown',e=>{
 if(e.defaultPrevented||e.isComposing||e.repeat||document.querySelector('dialog[open]:not(.batch-dialog)'))return;
 const t=e.target;if(!(t instanceof Element)||t.closest('textarea,select,[contenteditable]:not([contenteditable="false"]),input:not([type=checkbox])'))return;
 const ctrl=e.ctrlKey||e.metaKey,key=e.key.toLowerCase();
 // The offer to undo also comes from the strip and from the sheet of versions. What the message on the screen offers comes first.
 const offered=undoAction&&el('undoLabel').textContent==='復原';
 if(ctrl&&!e.altKey&&!e.shiftKey&&key==='z'&&(atWork||!archiving&&(offered||lastArchive?.expires>Date.now()))){e.preventDefault();if(offered)el('undoArchive').click();else undoArchive();return;}
 if(document.querySelector('dialog[open]')||!el('history').contains(t)&&t!==el('undoArchive'))return;
 if(ctrl&&!e.altKey&&!e.shiftKey&&key==='a'&&managing&&!el('selectVisible').disabled){e.preventDefault();for(const job of visibleJobs.filter(eligible))selected.add(job.id);draw();}
 else if(!ctrl&&!e.altKey&&!e.shiftKey&&key==='delete'&&!showTrash&&selected.size&&!archiving){e.preventDefault();confirmArchive([...selected],true);}
 else if(!ctrl&&!e.altKey&&key==='escape'&&managing){e.preventDefault();managing=false;selected.clear();draw();el('manage').focus();}
 else if(!ctrl&&!e.altKey&&e.key==='?'){e.preventDefault();el('keys').click();}
});
function visionControls(){
 const inUse=reading||occupied()||!!data.analyzing||sending||!!candidates;
 el('insight').hidden=!slots[0]&&!reading;el('describe1').disabled=!slots[0]||!!slots[0].waits||inUse;
 el('describeFull').disabled=!slots[0]||!!slots[0].waits||inUse;el('visionFocus').disabled=inUse;el('describe2').hidden=!slots[1];el('describe2').disabled=!slots[1]||!!slots[1].waits||inUse;
 const note=['style','original'].map(k=>[k,medianDuration(recentVision(k))]),name={style:'風格分析',original:'詳細描述'},limit=slowHelper()?{style:'最久約 7 分鐘',original:'最久約 13 分鐘'}:{style:'最久約 3 分鐘',original:'最久約 9 分鐘'};
 el('visionTime').textContent=note.map(([k,t])=>name[k]+(t?'約 '+formatDuration(t):limit[k])).join('，')+'。分析時不能生圖。';
 updateVisionProgress();noctqTake.draw();
}
const visionStages={prepare:'整理參考圖',gpu:'檢查顯卡',loading:'啟動讀圖服務',analyze:'Qwen 正在分析畫面',release:'分析完成，正在釋放顯存'};
function updateVisionProgress(){
 const busy=reading||!!data.analyzing&&data.vision?.stage!=='prompt';
 if(el('visionProgress').hidden!==!busy)el('visionProgress').hidden=!busy;
 if(!busy)return;
 const s=data.vision;
 const started=reading?visionStart:Date.parse(s?.started??'');
 const elapsed=Number.isFinite(started)?Math.max(0,Math.floor((Date.now()-started)/1000)):null;
 const title=(reading?['底圖','參考圖'][readingSlot-1]+' · ':'')+(translatingStyle?'整理中文對照':visionStages[s?.stage]??(reading?'等待分析回應…':'另一個分頁正在讀圖'));
 if(el('visionStatus').textContent!==title)el('visionStatus').textContent=title;
 const elapsedText=elapsed===null?'':'已用 '+elapsed+' 秒';
 if(el('visionElapsed').textContent!==elapsedText)el('visionElapsed').textContent=elapsedText;
 const typical=reading?visionTypical:null;
 const remaining=typical&&elapsed!==null?typical-elapsed:null;
 const estimate=pollingError?'正在重新連線':s?.stage==='release'?'分析結束 · 正在釋放顯存':
  remaining===null?'尚無同類耗時，暫無預估':remaining>0?'分析約剩 '+formatDuration(remaining):'已超過估計時間，等候模型回覆';
 if(el('visionETA').textContent!==estimate)el('visionETA').textContent=estimate;
 const note=remaining===null?(reading?'完成後會記下耗時，供下次估算。':'分析完成後即可生圖。'):'依最近同類分析耗時估算，實際時間隨圖片和輸出長度變動。';
 if(el('visionNote').textContent!==note)el('visionNote').textContent=note;
}
function finishVisionRequest(){
 clearInterval(visionTimer);visionTimer=null;
 reading=false;readingSlot=0;visionStart=0;
 // The describe API is terminal: a stale jobs snapshot must not keep this request busy.
 data={...data,analyzing:false,vision:null};listingTag=null;listingBody=null;
 visionControls();setButton();
 void poll();
}
async function describe(i,original=false){
 if(reading||occupied()||data.analyzing||!slots[i])return;const s=slots[i], prior=i===0?previous?.id:null;
 visionKind=original?'original':'style';visionTypical=medianDuration(recentVision(visionKind));
 reading=true;readingSlot=i+1;visionStart=Date.now();el('styleAnswer').hidden=true;setButton();visionControls();err();visionTimer=setInterval(()=>{updateVisionProgress();showRuntime()},1000);poll();try{
  const requestedFocus=el('visionFocus').value.trim();
  const styleFocus='Describe only transferable look (palette, light, texture, rendering); exclude original subject, outfit, objects, setting, pose and layout.';
  const focus=!original&&intent==='style'?[styleFocus,requestedFocus].filter(Boolean).join(' ').slice(0,300):requestedFocus;const body=prior?{previous:prior,focus,bilingual:true}:{upload:await bytes(s.file),focus,bilingual:true};
  const r=await fetch(original?'/api/describe-original':'/api/describe',{method:'POST',signal:patience(original?535000:190000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(withHelper(body))});
  const j=await r.json();if(!r.ok)throw Error(j.error??'讀圖未完成。');
  if(slots[i]!==s&&studio.box().slots[i]!==s){toast('圖片已更換，未套用舊圖的分析。');return;}
  if(original&&(!j.original||!j.prompt_pair?.zh||!Array.isArray(j.source_size)))throw Error('詳細描述沒有完成。');
  const english=(j.prompt_pair?.en??j.prompt??'').trim();
  if(!english)throw Error('未取得英文分析，草稿未變更。');
  let chinese=j.prompt_pair?.zh?.trim()||'';
  if(!chinese){
   // Older boards return English only. Send just that text to the local helper.
   translatingStyle=true;updateVisionProgress();showRuntime();
   try{
    const chunks=english.match(/[\s\S]{1,500}(?:$|(?=\s))/g);
    if(!chunks||chunks.join('')!==english||chunks.length>3)throw Error('分析文字過長。');
    const lines=[];
    for(const part of chunks){
     if(slots[i]!==s&&!studio.box().slots.includes(s))break;
     const translated=await fetch('/api/prompt-preview',{method:'POST',signal:patience(110000),
      headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(withHelper({text:part.trim()}))});
     if(!translated.ok)throw Error('翻譯未完成。');
     const out=await translated.json();
     if(!out.zh?.trim())throw Error('未取得翻譯。');
     lines.push(out.zh.trim());
    }
    chinese=lines.join(' ');
   }catch{chinese='';}finally{translatingStyle=false;}
  }
  const aside=studio.box().slots[i]===s; // Somebody is on home meanwhile, and the picture waits with its sentence.
  if(slots[i]!==s&&!aside){toast('圖片已更換，未套用舊圖的分析。');return;}
  styleText=english;reportSlot=i;
  recordVision((Date.now()-visionStart)/1000);
  if(!original&&noctqTake.took(s,english))return;
  el('styleZh').textContent=chinese||'未取得中文對照，已保留英文分析。';
  el('styleHeading').textContent=original?'底圖詳細描述 · 原圖 '+j.source_size.join(' × '):['底圖','參考圖'][i]+(focus?' · 指定重點分析':' · 風格分析');
  el('copyStyleZh').disabled=!chinese;
  const later=aside||!!talk?.typing(); // The report would lie over the box in the middle of a word.
  el('styleText').textContent=styleText;el('styleAnswer').hidden=later;studio.refreshReport();
  el('styleZh').scrollTop=el('styleText').scrollTop=0;
  if(!later&&!matchMedia('(min-width: 1000px)').matches)el('styleAnswer').scrollIntoView({block:'nearest'});
  if(later)toast(chinese?'中英分析已完成。':'英文分析完成，中文未取得。',()=>{if(studio.home())studio.goOn(true);el('viewReport').click();},'查看');
  else toast((chinese?'中英分析已完成，':'英文分析完成，中文未取得，')+'尚未加入提示詞。');
 }catch(e){noctqTake.failed();err(reason(e,'讀圖沒有完成，提示詞未變更。'));}
 finally{finishVisionRequest();}
}
el('describeFull').onclick=()=>describe(0,true);
el('copyStyleZh').onclick=()=>copy(el('styleZh').textContent,'已複製中文描述。');
el('describe1').onclick=()=>describe(0);el('describe2').onclick=()=>describe(1);
el('dismissStyle').onclick=()=>{el('styleAnswer').hidden=true;caret();queueMicrotask(()=>talk?.back());}; // After the reader, which gives the focus to the prompt.
el('copyStyle').onclick=()=>copy(styleText,'已複製風格提示詞。');
el('applyStyle').onclick=()=>{
 if(styleText.length>limits.prompt){err('詳述超過生圖欄的 '+limits.prompt.toLocaleString()+' 字上限，請複製英文後選取需要的段落。完整內容仍保留在上方。');return;}
 if(intent==='style'){
  const old=adoptedStyle;touchComposer();adoptedStyle=styleText;el('styleAnswer').hidden=true;controls(true);count();save();caret();
  toast('已採用風格，再寫你要的新場景。',()=>{adoptedStyle=old;controls(true);save();});return;
 }
 const joined=[prompt.value.trim(),styleText].filter(Boolean).join('\n\n');
 if(joined.length>limits.prompt){err('加入後會超過 '+limits.prompt.toLocaleString()+' 字，請縮短原本的提示詞。');return;}
 replacePrompt(joined,'已加到提示詞，尚未送出。');el('styleAnswer').hidden=true;caret();
};

