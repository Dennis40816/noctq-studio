function draw(){
 setButton();
 const s=el('search').value,f=el('filter').value;
 const source=showTrash?(data.trash??[]):noctqFolders.rows(s,f); // What lies in another folder is only there for a search.
 let jobs=source.filter(j=>matches([j.prompt,asked(j)],j.result?.image_path,s)&&(f==='all'||j.status===f||(f==='starred'&&j.starred)||(f==='active'&&['waiting','queued','running'].includes(j.status))));
 // A group takes one place. A search, a filter or picking several shows every picture that fits, and its number still tells of the group.
 const groups=new Map();
 if(!showTrash&&!managing){
  if(!s&&f==='all'){const all=families(jobs,noctqFolders.sizes());jobs=all.map(f=>f.shown);for(const f of all)groups.set(f.shown.id,{...f,whole:true});}
  else for(const j of jobs)groups.set(j.id,{size:groupAt(familyOf(j),placeOf(j))});
 }
 const visible=jobs.slice(0,maxRows),target=el('jobs');visibleJobs=visible;bulkUI();visionControls();
 let prev=null;
 for(const j of visible){
  let t=rows.get(j.id);if(!t){t=makeRow(j);rows.set(j.id,t);}
  updateRow(t,j,groups.get(j.id));const box=t.q('.select-job');
  t.q('.select-hit').hidden=!eligible(j);
  box.checked=selected.has(j.id);t.node.classList.toggle('selected',box.checked);
  box.onchange=()=>{if(box.checked){selected.add(j.id);managing=true;}else selected.delete(j.id);t.node.classList.toggle('selected',box.checked);bulkUI();};
  const next=prev?prev.nextElementSibling:target.firstElementChild;
  if(next!==t.node)target.insertBefore(t.node,next);prev=t.node;
 }
 const keep=new Set(visible.map(j=>'job-'+j.id));
 for(const n of Array.from(target.children))if(!keep.has(n.id))n.remove();
 if(!visible.length){const p=document.createElement('p');p.className='empty';p.textContent=showTrash?'垃圾桶目前沒有符合的記錄。':noctqFolders.empty(s,f)||data.jobs.length?noctqFolders.empty(s,f)||'沒有符合的任務。試試換關鍵字或篩選。':'送出第一張圖後，提示詞和成品會出現在這裡。';target.append(p);}
 renderMore(jobs.length,showTrash?source.length:source.filter(j=>placeOf(j)===noctqFolders.open()).length);
 const known=new Set(everyJob().map(j=>j.id));
 for(const id of rows.keys())if(!known.has(id))rows.delete(id);
markFound();renderReel();noctqFolders.draw();window.noctqBatchView?.sync();window.noctqGroup?.sync();window.noctqDiagnose?.sync();
 if(imagePreview.open)previewPlace(); // one more or one less
}
