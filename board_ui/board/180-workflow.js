// BEGIN PURE
const PNG_MOST=72*1024*1024; // More than any picture that is drawn here.
// Read only the PNG selected by an explicit action. Never POST a graph or
// pass prompts or file paths in a URL. This is an editor export, not replay.
function pngPrompt(buffer){
 const bytes=new Uint8Array(buffer),view=new DataView(buffer);
 const bad=()=>{throw Error('成品沒有完整可用的 PNG 工作流記錄。')};
 if(bytes.length>PNG_MOST||bytes.length<45||view.getUint32(0)!==0x89504e47||view.getUint32(4)!==0x0d0a1a0a)bad();
 let text=null,done=false;
 for(let p=8;p+12<=bytes.length;){
  const len=view.getUint32(p),kind=view.getUint32(p+4),start=p+8,end=start+len;
  if(end+4>bytes.length)bad();
  if(kind===0x49454e44){done=len===0&&end+4===bytes.length;break}
  if((kind===0x74455874||kind===0x69545874)&&len>=7&&bytes[start+6]===0&&
     String.fromCharCode(...bytes.subarray(start,start+6))==='prompt'){
   if(text!==null||len>65536+64)bad();
   let crc=0xffffffff;
   for(let i=p+4;i<end;i++){
    crc^=bytes[i];for(let n=0;n<8;n++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
   }
   if(((crc^0xffffffff)>>>0)!==view.getUint32(end))bad();
   let at=start+7;
   if(kind===0x69545874){
    if(at+4>end||bytes[at]!==0||bytes[at+1]!==0)bad();
    at+=2;
    for(let n=0;n<2;n++){while(at<end&&bytes[at]!==0)at++;if(at>=end)bad();at++}
    text=new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(at,end));
   }else{
    text='';for(let i=at;i<end;i+=2048)text+=String.fromCharCode(...bytes.subarray(i,Math.min(i+2048,end)));
   }
  }
  p=end+4;
 }
 if(!done||!text)bad();
 try{return JSON.parse(text)}catch{bad()}
}
// What one sampler for all steps would say. A picture whose first steps come from the words alone has two.
function sampledBy(graph){
 const k=graph['6'].inputs,lead=graph['39']?.inputs;
 return lead?{...k,seed:lead.noise_seed,denoise:1}:k;
}
function boardGraph(raw,job){
 const invalid=()=>{throw Error('此工作流的節點或參數與支援的工作台設定不符，無法匯出。')};
 if(!raw||Array.isArray(raw)||typeof raw!=='object')invalid();
 const type=id=>raw[id]?.class_type,ref=type('4')==='LoadImage',refine=!ref&&type('5')==='LoadImage';
 // At guidance 1 the words are encoded once. An edit then prepares its references in steps of its own.
 const words=ref?'5':'4',once=type(words)==='TextEncodeMingImageEdit',encode=once?'TextEncodeMingImageEdit':'TextEncodeQwenImage21';
 const wordings={1:'UNETLoader',2:'CLIPLoader',3:'VAELoader',6:'KSampler',7:type('7')==='VAEDecodeTiled'?'VAEDecodeTiled':'VAEDecode',
  ...(ref?{4:'LoadImage',5:encode,8:'SaveImage'}:{4:encode,5:refine?'LoadImage':'EmptyLatentImage',9:'SaveImage'}),
  ...(refine?{26:'ImageScale',27:'VAEEncode'}:{}),...(ref&&once?{31:'ImageScale',33:'VAEEncode',35:'ReferenceLatent',37:'EmptyLatentImage'}:{}),
  ...(ref&&once&&raw[10]?{32:'ImageScale',34:'VAEEncode',36:'ReferenceLatent'}:{}),
  // Words alone draw the first steps of a new picture in the style of pictures.
  ...(ref&&once&&raw[39]?{6:'KSamplerAdvanced',38:'TextEncodeMingImageEdit',39:'KSamplerAdvanced'}:{})};
 // These steps depend on the job. A picture that leaves the sampler at another size has a step 8.
 const extra=ref?{10:'LoadImage'}:refine?{}:{8:type('8')==='ImageScale'?'ImageScale':'ImageCrop',24:'SeamlessTilingVAE'};
 for(const [id,kind] of Object.entries({...extra,25:'SplitImageWithAlpha'}))if(raw[id])wordings[id]=kind;
 // These model patches may stand before the sampler, in this order.
 const patches=[['60','LoraLoaderModelOnly'],['29','LoraLoaderModelOnly'],['30','ModelSamplingFlux'],['23','SeamlessTiling'],...(ref?[['28','QwenImage21Cache']]:[]),['22','EasyCache'],['20','APG'],['21','FreSca'],...(ref?[['65','ZImageFunControlnet']]:[])].filter(([id])=>raw[id]);
 for(const [id,kind] of patches)wordings[id]=kind;
 if(wordings[65])Object.assign(wordings,{61:'ModelPatchLoader',62:'LoadImage',63:'LoadImage',64:'LoadImageMask'});
 if(Object.keys(wordings).length!==Object.keys(raw).length)invalid();
 const graph={};
 for(const [id,kind] of Object.entries(wordings)){
  const n=raw[id],v=n?.inputs;
  if(n?.class_type!==kind||typeof v!=='object'||!v||Array.isArray(v))invalid();
  for(const [key,value] of Object.entries(v)){
   if(!/^[a-z][a-z0-9_.]*$/.test(key)||key==='constructor'||key==='prototype')invalid();
   if(Array.isArray(value)){
    if(value.length!==2||typeof value[0]!=='string'||!Object.hasOwn(wordings,value[0])||!Number.isInteger(value[1]))invalid();
   }else if(!['string','boolean'].includes(typeof value)&&!Number.isFinite(value))invalid();
  }
  if(kind.startsWith('LoadImage')&&!/^[0-9a-f]{32}\.png$/.test(v.image))invalid();
  if(kind==='SaveImage'&&!/^NoctQ_(Ref|Wide)_[0-9a-f]{32}$/.test(v.filename_prefix))invalid();
  graph[id]={class_type:kind,inputs:v};
 }
 let from='1';
 for(const id of [...patches.map(([id])=>id),'6']){
  const link=graph[id].inputs.model;
  if(!Array.isArray(link)||link[0]!==from||link[1]!==0)invalid();
  from=id;
 }
 const k=sampledBy(graph),e=graph[words].inputs,lead=graph['39']?.inputs,rest=graph['6'].inputs;
 if(lead&&(lead.model[0]!==(graph['30']?'30':'1')||lead.positive[0]!=='38'||rest.latent_image[0]!=='39'||lead.end_at_step!==rest.start_at_step||
  lead.steps!==rest.steps||lead.cfg!==rest.cfg||lead.sampler_name!==rest.sampler_name||![k.seed,(k.seed+2**31)%2**32].includes(rest.noise_seed)))invalid();
 if(typeof e.prompt!=='string'||!e.prompt.trim()||!Number.isInteger(k.seed)||k.seed<0||k.seed>4294967295||
  !Number.isInteger(k.steps)||k.steps<1||k.steps>100||!Number.isFinite(k.cfg)||k.cfg<0||k.cfg>20||
  k.sampler_name!==(graph['29']?'er_sde':'euler')||!!graph['29']!==!!graph['30']||
  graph['29']&&![PAGE.turboLora,'chatrlabs-omni-turbo-8step-fp32.safetensors'].includes(graph['29'].inputs.lora_name)||once&&k.cfg!==1||k.scheduler!=='simple'||!(refine?k.denoise>0&&k.denoise<1:k.denoise===1)||
  ![PAGE.unet,'NoctQ_V4_int8_convrot.safetensors','qwen-image-2.1-step90000-FP8-comfy.safetensors'].includes(graph['1'].inputs.unet_name)||
  graph['2'].inputs.clip_name!==PAGE.clip||graph['2'].inputs.type!=='qwen_image'||
  graph['3'].inputs.vae_name!==PAGE.vae||
  job.result?.seed!=null&&k.seed!==job.result.seed||job.result?.steps!=null&&k.steps!==job.result.steps)invalid();
 return graph;
}
// END PURE
function initWorkflowInspector(){
 const dialog=el('workflowInspector'),status=el('graphStatus'),fields=el('graphFields'),save=el('graphDownload');
 let controller=null,link=null,subject=null;
 function clear(){
  controller?.abort();controller=null;subject=null;
  if(link)URL.revokeObjectURL(link);
  link=null;fields.replaceChildren();fields.hidden=true;save.removeAttribute('href');save.hidden=true;
  el('graphOpen').hidden=true;
 }
 dialog.addEventListener('close',clear);
 // A finished picture carries its graph. While it is drawn, ComfyUI has the graph in its queue.
 const drawn=j=>j.status==='done'&&!j.missing&&j.result?.url==='/image/'+j.id;
 const eligible=j=>!!j&&!j.archived_at&&/^[a-f0-9]{32}$/.test(j.id)&&(j.status==='running'||drawn(j));
 function current(j){return eligible(j)&&data.jobs.some(x=>x.id===j.id&&eligible(x))}
 function sync(){if(dialog.open&&subject&&!current(subject)){clear();status.textContent='這筆工作已停止、移除或在垃圾桶。'}}
 async function show(j){
  if(dialog.open)return;
  j=data.jobs.find(x=>x.id===j.id)??j;const made=drawn(j);
  clear();subject=j;status.textContent=made?'正在讀取本次成品的 ComfyUI 工作流…':'正在讀取執行中的 ComfyUI 工作流…';dialog.showModal();
  if(!current(j)){status.textContent='找不到這筆工作可用的本機成品。';return}
  const request=new AbortController();controller=request;
  const timer=setTimeout(()=>request.abort(),12000);
  try{
   const res=await fetch(made?j.result.url:'/api/jobs/'+j.id+'/graph',{signal:request.signal,mode:'same-origin',redirect:'error',cache:'no-store'});
   if(!made&&!res.ok)throw Error((await res.json()).error);
   if(made&&(!res.ok||res.headers.get('Content-Type')?.split(';')[0]!=='image/png'||Number(res.headers.get('Content-Length'))>PNG_MOST))throw Error('成品已移除或 PNG 檔不符合限制。');
   const raw=made?pngPrompt(await res.arrayBuffer()):await res.json();
   if(controller!==request||!dialog.open||!current(j))return;
   const graph=boardGraph(raw,j),k=sampledBy(graph),ref=graph['4'].class_type==='LoadImage';
   const loraOf=id=>graph[id]?graph[id].inputs.lora_name+' · 強度 '+graph[id].inputs.strength_model:'沒有使用';
   const values=[
    ['模型',graph['1'].inputs.unet_name],['CLIP',graph['2'].inputs.clip_name+' · '+graph['2'].inputs.type],
    ['VAE',graph['3'].inputs.vae_name],['畫風 LoRA',loraOf('60')],['加速 LoRA',loraOf('29')],['姿勢控制',graph['61']&&graph['61'].inputs.name+' · 強度 '+graph['65'].inputs.strength],['取樣',k.steps+' 步 · CFG '+k.cfg+' · '+k.sampler_name+' · '+k.scheduler+(k.denoise<1?' · 重畫 '+Math.round(k.denoise*100)+'%':'')],
    ...['30','23','28','22','20','21'].filter(id=>graph[id]).map(id=>[graph[id].class_type,Object.entries(graph[id].inputs).filter(([name])=>name!=='model').map(([name,v])=>name+' '+v).join(' · ')]),
    ['種子',k.seed],['提示詞',graph[ref?'5':'4'].inputs.prompt],...(ref?[]:[['不要出現',graph['4'].inputs.negative_prompt||'不使用']])
   ];
   for(const [name,value] of values){
    const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=name;dd.textContent=value;fields.append(dt,dd);
   }
   fields.hidden=false;
   const notice=j.options?.region_mask?'局部改圖只匯出裁切區的推論節點。原圖、遮罩及回貼請使用回放封裝。':
    ref||graph['5'].class_type==='LoadImage'?'工作流只記錄參考圖檔名。若 ComfyUI 暫存已清除，請重新指定對應的參考圖。':'包含這次生圖的模型、提示詞、取樣與輸出節點。';
   status.textContent=notice+' 修改工作流不會變更工作台預設值。';
   link=URL.createObjectURL(new Blob([JSON.stringify(graph,null,2)],{type:'application/json'}));
   save.href=link;save.download='NoctQ-'+j.id.slice(0,8)+'-workflow.json';save.hidden=false;
   el('graphOpen').hidden=false;
  }catch(e){
   if(controller===request)status.textContent=e.name==='AbortError'?'讀取逾時，請重新開啟。':e.message||'無法讀取工作流。';
  }finally{clearTimeout(timer)}
 }
 el('graphOpen').onclick=()=>{
  if(!subject||!link||!current(subject)){sync();return}
  save.click();
  el('comfyHome').click();
 };
 return {show,sync,can:eligible};
}
const workflowInspector=initWorkflowInspector();
function attachReplay(t,j,container){
 const detail=t.q(), nonce=Symbol();t.replayNonce=nonce;
 detail.ontoggle=()=>{};
 if(showTrash||j.status!=='done'||!j.result||!j.options?.region_mask||j.reference2_url)return;
 let generation=0;
 const refresh=async()=>{
  const current=++generation;
  const prior=container.querySelector('.replay-action');if(prior)prior.remove();
  if(!detail.open)return;
  const headers={'X-NoctQ-Board':'1','X-NoctQ-Replay':'1'},route='/api/jobs/'+j.id+'/replay-package';
  try{
   const r=await fetch(route+'?check=1',{method:'POST',headers});
   if(!r.ok||!detail.open||current!==generation||t.replayNonce!==nonce||!container.isConnected)return;
   const action=btn('下載回放封裝',async()=>{
    action.disabled=true;
    try{const out=await fetch(route,{method:'POST',headers});if(!out.ok)throw Error('回放證據不可用，請稍後重試。');
     const url=URL.createObjectURL(await out.blob()),a=document.createElement('a');a.href=url;a.download='noctq-'+j.id+'-replay.zip';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    }catch(e){err(e.message||'回放封裝下載失敗。');}finally{action.disabled=false;}
   },'button replay-action');container.append(action);
  }catch{}
 };
 detail.ontoggle=refresh;if(detail.open)refresh();
}
