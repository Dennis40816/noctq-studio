// ---------- a style as one file ----------
// Bring a file in. A LoRA alone is known from then on, also before ComfyUI lists it.
// Only an XMLHttpRequest tells how much is on its way already. progress gets that part, from 0 to 1.
function sendStyle(file,progress=()=>{},signal){
 return new Promise((ok,bad)=>{
  const x=new XMLHttpRequest();x.open('POST','/api/style-import?file='+encodeURIComponent(file.name));x.responseType='json';
  x.setRequestHeader('Content-Type','application/octet-stream');x.setRequestHeader('X-NoctQ-Board','1');
  x.upload.onprogress=e=>progress(e.loaded/e.total);x.upload.onload=()=>progress(1);
  x.onload=()=>{const out=x.response??{};if(x.status!==200)return bad(Error(out.error||'沒有匯入，請再試一次。'));if(out.kind==='lora')knowLora(out);ok(out);};
  x.onerror=()=>bad(new TypeError('network'));x.onabort=()=>bad(new DOMException('','AbortError'));
  signal?.addEventListener('abort',()=>x.abort());x.send(file);
 });
}
