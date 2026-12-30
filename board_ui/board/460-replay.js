;(()=>{
 const input=el('checkZip'),msg=el('zipStatus'),names=['manifest.json','source.png','mask.png','roi.png','staged.png','raw.png','final.png'];
 async function inspect(file){
  const max=160*1024*1024;if(file.size>max||file.size<22)throw Error('大小不符');
  const a=await file.arrayBuffer(),v=new DataView(a),u=i=>v.getUint32(i,true),s=i=>v.getUint16(i,true),end=a.byteLength-22;
  const requireZip=x=>{if(!x)throw Error('只支援工作台原始 ZIP，目錄或長度不符')};
  requireZip(u(end)===0x06054b50&&!u(end+4)&&s(end+8)===s(end+10)&&s(end+10)<=7&&!s(end+20));
  let p=u(end+16),offset=0,total=0;
  requireZip(p+u(end+12)===end);
  const index=new Map(),decoder=new TextDecoder('utf-8',{fatal:true});
  for(let i=0;i<s(end+10);i++){
   const len=s(p+28),name=decoder.decode(a.slice(p+46,p+46+len)),size=u(p+24),n=u(p+20);
   requireZip(u(p)===0x02014b50&&names.includes(name)&&!index.has(name)&&!s(p+8)&&s(p+10)===8&&!s(p+30)&&!s(p+32)&&offset===u(p+42));
   requireZip(u(offset)===0x04034b50&&!s(offset+6)&&s(offset+8)===8&&s(offset+26)===len&&!s(offset+28)&&u(offset+14)===u(p+16)&&n===u(offset+18)&&size===u(offset+22)&&decoder.decode(a.slice(offset+30,offset+30+len))===name);
   offset+=30+len;total+=size;
   requireZip(size>0&&size<=max/4&&total<=max&&offset+n<=u(end+16));
   index.set(name,{size,start:offset,n});offset+=n;p+=46+len;
  }
  requireZip(p===end&&offset===u(end+16));
  const missing=names.filter(x=>!index.has(x));if(missing.length)throw Error('缺少 '+missing.join('、'));
  async function read(name){
   const {size,start,n}=index.get(name),reader=file.slice(start,start+n).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
   const out=new Uint8Array(size);let used=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;out.set(value,used);used+=value.length}}finally{await reader.cancel()}
   requireZip(used===size);return out;
  }
  const m=JSON.parse(decoder.decode(await read(names[0])));
  if(m?.schema!=='noctq-roi-replay/1'||!/^[a-f0-9]{32}$/.test(m.board_id)||!m.workflow_api||!m.sha256||Object.keys(m.sha256).length!==6)throw Error('清單格式或工作流缺失');
  for(const name of names.slice(1)){
   const data=await read(name),hash=await crypto.subtle.digest('SHA-256',data);
   if([...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('')!==m.sha256[name]||new DataView(data.buffer).getUint32(0)!==0x89504e47)throw Error(name+' 與清單不符');
  }
 }
 input.onchange=async()=>{
  const f=input.files[0];if(!f)return;input.disabled=true;msg.textContent='正在本機檢查…';
  try{await inspect(f);msg.textContent='7 個檔案齊全，6 張圖的 SHA-256 與清單一致。尚未重建或重新推論。'}
  catch(e){msg.textContent='未通過檢查。'+(e.constructor===Error?e.message:'封裝損壞或瀏覽器不支援解壓。')}
  finally{input.value='';input.disabled=false}
 };
})();
