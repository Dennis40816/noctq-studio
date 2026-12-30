function renderStop(){
 const button=el('emergencyStop'),status=data.stop;
 button.hidden=!status;
 button.disabled=stopPending||!!status?.requested;
 const label=el('stopLabel'),text=stopPending?'請求停止…':status?.requested?'等候確認…':'停止';
 if(label.textContent!==text)label.textContent=text;
 const message=el('stopMessage');
 message.hidden=!status?.problem;
 message.textContent=status?.problem||'';
}
el('emergencyStop').onclick=async()=>{
 const target=data.stop?.key,batch=data.batch?.id;
 if(!target||stopPending||data.stop.requested)return;
 stopPending=true;renderStop();
 try{
  const response=await fetch('/api/stop',{method:'POST',signal:AbortSignal.timeout(7000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({key:target})});
  const result=await response.json();
  if(!response.ok||!result.requested)throw Error(result.error||'未確認停止，請查看目前狀態。');
  if(data.stop?.key===target)data.stop.requested=true;
  giveBack(target,batch);{const j=data.jobs.find(j=>j.id===target);if(j&&!batch&&studio.current()===target&&studio.place()?.at==='one'&&(sentWords.get(target)?.kind??purpose(j))==='new')studio.goFor('new');} // Its words are there. Whoever looks at something else stays.
 }catch(e){
  toastError('停止沒有成功。'+reason(e,'請查看目前狀態。'));
 }
 finally{stopPending=false;renderStop();listingTag=null;listingBody=null;void poll();}
};
