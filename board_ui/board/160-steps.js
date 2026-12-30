// The steps of this picture. While it is drawn they are open and go on by themselves. Afterwards one line says how long it took and whether a model had to be loaded.
function showWay(j,same){
 const box=el('infoWay'),rows=taskSteps.show(el('infoWayList'),j);box.hidden=!rows.length;
 el('infoWaySum').textContent=j.result&&rows.length?taskSteps.used(rows):'';if(!same)box.open=!j.result;
}
function fillInfo(j){
 const key=JSON.stringify([j.id,noctqFolders.says(j),j.status,j.stage,j.error,j.missing,j.archived_at,j.result,j.prompt,j.options,j.way?.seen.length,j.way?.over,lookState(j.id),otherOf(j)?.id,data.redrawing]);
 if(key===infoKey)return void(j.way&&showWay(j,true));
 const same=!!infoKey&&JSON.parse(infoKey)[0]===j.id,body=el('infoFacts').parentElement;infoKey=key;
 holdPlace(body,same?[...body.children]:[],()=>fillParts(j,same));
}
function fillParts(j,same){
 showWay(j,same);
 const said=j.options?.typed||'',expanded=!!j.options?.expanded;el('infoTyped').textContent=said;el('infoSaid').hidden=!said;
 {const words=el('infoTyped'),more=el('infoTypedMore'),clip=open=>{words.classList.toggle('open',open);more.textContent=open?'收起':'全文';more.setAttribute('aria-expanded',String(open));};
 clip(false);requestAnimationFrame(()=>{more.hidden=words.scrollHeight<=words.clientHeight+2;});more.onclick=()=>clip(!words.classList.contains('open'));}

 el('infoTitle').textContent=j.result?'這張圖':'這筆任務';
 el('infoPromptLabel').textContent=(expanded?(j.options.helper?'由 '+(HELPERS[helperNamed(j.options.helper)]||'另一個模型')+(j.options.think?'（'+levelName(j.options.think)+'）':'')+' 補寫':'自動補寫')+'後，':'')+'送進模型的文字';
 el('infoCopy').onclick=()=>copy(sentText(j),'已複製送進模型的文字。');
 el('infoPrompt').textContent=sentText(j);if(!same){el('infoPrompt').scrollTop=0;el('infoSent').open=!said;}
 const wrong=troubles(j);el('infoFailure').hidden=!wrong;el('infoFailure').textContent=wrong;
 showChecks(el('infoChecks'),{result:{checks:j.result?.checks}});showFollowed(j);
 const refs=el('infoRefs');refs.replaceChildren();
 for(const [url,small,name] of [[j.reference_url,j.reference_thumb_url,'底圖'],[j.reference2_url,'','參考圖'],...(j.style_urls??[]).map(url=>[url,'','畫風的參考圖'])])if(url){const x=document.createElement('img');x.alt=name;x.title=name;setThumb(x,small,url);refs.append(x);}
 refs.hidden=!refs.children.length;
 const r=j.result,seed=r?.seed??j.options?.seed,facts=[['資料夾',noctqFolders.name(j)],['類型',kindName(j)],['狀態',r?'':stateName(j)],['畫風',j.options?.style?.name],['LoRA',j.options?.style?.lora?loraName(j.options.style.lora,j.options.style.name)+(j.options.style.strength!==1?' · 強度 '+j.options.style.strength:''):''],['尺寸',r?sizeText(r):''],['時間',new Date(j.created).toLocaleString('zh-TW',{hour12:false})]],
  deep=[['畫質',presets[j.options?.preset]?.label],['種子',Number.isInteger(seed)?String(seed):''],['步數',r?.steps?r.steps+(r.turbo?'（加速）':''):''],['耗時',Number.isFinite(r?.seconds)?formatDuration(r.seconds):''],['不要出現',typeof r?.negative==='string'?r.negative||'不使用':'']];
 for(const [id,list] of [['infoFacts',facts],['infoDeep',deep]])el(id).replaceChildren(...list.filter(f=>f[1]).flatMap(([name,value])=>{const a=document.createElement('dt'),b=document.createElement('dd');a.textContent=name;b.textContent=value;return [a,b];}));
 const told=[...(j.options?.notes??[]),j.options?.missed?.length?'這張是補畫的。第一張沒有照做：'+j.options.missed.join('、')+'。':j.options?.round===0?'第一張是壞的，所以換種子重畫了這張。':'',j.options?.write_note,r?.extended?.kept?'只補了外圍，中間是原圖的像素。':'',seedNote(j.options)].filter(Boolean).join('\n');el('infoNotes').textContent=told;el('infoNotes').hidden=!told;
 const actions=el('infoActions'),extra=el('infoExtra');actions.replaceChildren();extra.replaceChildren();
 if(j.status==='waiting')actions.append(btn('取消排隊',()=>void leaveLine([j.id])));
 if(!j.archived_at)actions.append(btn(redoLabel(j,'套用同樣設定'),()=>redo(j)));
 if(window.noctqDiagnose&&j.status==='failed'&&!j.archived_at){const look=btn('診斷',()=>noctqDiagnose.open(j,look));actions.append(look);} // Where one reads why it was not drawn. A picture has this in its own menu.
 if(eligible(j)&&!j.archived_at)actions.append(btn('移到垃圾桶',trashOne(j.id),'ghost named'));
 el('infoTimings').textContent=r?timingText(r):'';
 if(r)extra.append(btn('複製連結',()=>copy(new URL(r.url,location.origin).href,'已複製原圖連結。')),btn('複製檔案路徑',()=>copy(r.image_path,'已複製這個檔案在電腦上的路徑。')),cleanDownload(r));
 if(workflowInspector.can(j))extra.append(btn('本次 ComfyUI 設定',()=>workflowInspector.show(j)));
 el('infoMore').hidden=!extra.children.length&&!el('infoTimings').textContent&&!el('infoDeep').children.length;
 attachReplay(infoRow,j,extra);window.noctqBatchView?.sourceLine(j,extra);
}
