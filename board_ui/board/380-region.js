/* Local hand-drawn selection. Export an 8-bit grayscale PNG for the existing mask path. */
(function initRegionDraw(){
 const dialog=el('drawDialog'), view=el('drawCanvas'), base=el('drawBase'), cursor=el('drawCursor');
 const paint=document.createElement('canvas'), pc=paint.getContext('2d',{willReadFrequently:true}), vc=view.getContext('2d');
 let chosen=null, path=null; // chosen: the sides of what is selected
 let source=null, mode='paint', drawing=false, ready=false, encoding=false, last=null, keypoint={x:0,y:0}, serial=0;
 const say=text=>{el('drawMessage').textContent=text};
 const back=[],forward=[];
 // The part that the model gets: the circle and what is around it. A part that is small or long takes more of the picture along, as widened() in noctq_large_region.py.
 function cutOut(l,t,r,b,w,h){
  const grow=(low,high,goal,limit)=>{goal=Math.min(limit,Math.max(high-low,goal));low=Math.min(Math.max(0,low-Math.floor((goal-(high-low))/2)),limit-goal);return [low,low+goal];};
  [l,r]=grow(l,r,Math.max(128,Math.ceil(Math.max(b-t,128)*2/5)),w);[t,b]=grow(t,b,Math.max(128,Math.ceil((r-l)*2/5)),h);return [l,t,r,b];
 }
 let referenceRGB=null,dirty=false,badShape=false,kept=null; // referenceRGB: the pixels of the picture itself. Until they are there nothing can be applied.
 const draws=on=>{ready=on;dialog.toggleAttribute('data-draws',on);};
 function historyButtons(){
  el('maskUndo').disabled=!back.length||encoding;
  el('maskRedo').disabled=!forward.length||encoding;
 }
 function snapshot(){
  const rgba=pc.getImageData(0,0,paint.width,paint.height).data,alpha=new Uint8Array(rgba.length/4);
  for(let k=0,at=3;k<alpha.length;k++,at+=4)alpha[k]=rgba[at];
  return alpha;
 }
 function remember(){
  if(back.length>=8)back.shift();
  dirty=true;back.push(snapshot());forward.length=0;historyButtons();
 }
 function travel(from,to){
  if(!ready||drawing||encoding||!from.length)return;
  to.push(snapshot());const alpha=from.pop(),v=pc.createImageData(paint.width,paint.height);
  for(let i=0;i<alpha.length;i++)v.data[i*4+3]=alpha[i];
  pc.putImageData(v,0,0);redraw();historyButtons();showBounds();
 }
 function showBounds(){
  if(!ready)return;
  const w=paint.width,h=paint.height,mask=snapshot(),box=el('maskBox');
  let l=w,t=h,r=0,b=0,count=0;
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++)if(mask[i]>=128){if(x<l)l=x;if(x>=r)r=x+1;if(y<t)t=y;b=y+1;count++;}
  box.hidden=!count||Math.max(w,h)<=1024;chosen=count?{l,t,r,b}:null;nearer();
  badShape=false;el('drawApply').disabled=encoding||!referenceRGB;
  if(!count){el('maskStats').textContent='尚未選取';return}
  let summary='可修改 '+(100*count/(w*h)).toFixed(1)+'%';const brief=summary;
  if(!box.hidden){
   [l,t,r,b]=cutOut(Math.max(0,l-90),Math.max(0,t-90),Math.min(w,r+90),Math.min(h,b+90),w,h);
   Object.assign(box.style,{left:l*100/w+'%',top:t*100/h+'%',width:(r-l)*100/w+'%',height:(b-t)*100/h+'%'});
   const ratio=(r-l)/(b-t);
   summary+=' · 虛線裁切 '+(r-l)+' × '+(b-t)+'';
   badShape=Math.min(r-l,b-t)<128||ratio<.4||ratio>2.5;
   if(badShape)summary+=' · 這張圖太'+(ratio>1?'扁':'窄')+'，不能圈一塊改'; // Only a picture that is so itself.
   el('drawApply').disabled=badShape||encoding||!referenceRGB;
  }else summary+=' · 整張推論，僅回貼選區';
  if(narrow.matches){el('maskStats').textContent=badShape?summary.split(' · ').at(-1):brief;return;}
  el('maskStats').textContent=summary+' · 邊緣依選區大小自動羽化 0–6 px'; // the server picks the width
 }
 function pickColor(p){
  const w=paint.width,h=paint.height,px=referenceRGB;
  if(!px){say('底圖還在載入，載完就能點選同色區。');return;}
  const seed=Math.floor(p.y)*w+Math.floor(p.x),limit=Number(el('pickTolerance').value);
  const used=new Uint8Array(w*h),queue=new Uint32Array(w*h);
  let read=0,n=0;
  function add(i){
   if(used[i])return;
   used[i]=1;
   const j=i*4,k=seed*4;
   if(Math.max(Math.abs(px[j]-px[k]),Math.abs(px[j+1]-px[k+1]),Math.abs(px[j+2]-px[k+2]))<=limit)queue[n++]=i;
  }
  add(seed);
  while(read<n){
   if(n>w*h*.65){say('相近顏色範圍太大，已保留原選區。請降低容差或手繪。');return}
   const i=queue[read++];
   if(i%w)add(i-1);if(i%w<w-1)add(i+1);if(i>=w)add(i-w);if(i+w<w*h)add(i+w);
  }
  if(n<9){say('區域太小，已保留原選區。請提高容差或手繪。');return}
  remember();
  const v=pc.getImageData(0,0,w,h);
  for(let i=0;i<n;i++)v.data[queue[i]*4+3]=255;
  pc.putImageData(v,0,0);redraw();showBounds();say('已預覽連續色塊。可繼續點選、手繪或擦除，按「套用選區」才生效。');
 }
 el('pickColor').onclick=()=>setMode('color');
 el('maskUndo').onclick=()=>travel(back,forward);
 el('maskRedo').onclick=()=>travel(forward,back);
 el('maskOpacity').oninput=()=>view.style.opacity=el('maskOpacity').value/100;
 const wrap=el('maskViewport'),work=wrap.querySelector('.draw-work'),whole=el('maskWhole');let wide=1; // wide: how many times larger than the whole picture in its window
 function enlarge(factor){
  wide=factor;base.style.maxWidth='none';base.style.maxHeight='none';
  base.style.width=Math.round(Math.min(wrap.clientWidth/view.width,(narrow.matches?wrap.clientHeight:innerHeight*.5)/view.height,1)*view.width*factor)+'px';
  nearer();whole.hidden=wide<1.005;whole.firstChild.textContent=wide.toFixed(1)+' 倍';whole.setAttribute('aria-label','放大 '+wide.toFixed(1)+' 倍，按一下看整張');
 }
 el('maskZoom').onchange=()=>enlarge(Number(el('maskZoom').value));
 new ResizeObserver(()=>{if(ready&&narrow.matches&&wide<1.005&&!touches.size)enlarge(1);}).observe(wrap);
 whole.onclick=()=>{el('maskZoom').value='1';enlarge(1);};
 // One press leads to what is chosen, and the next one back to the whole picture.
 const near=el('maskNear');
 const nearest=()=>{const fit=Math.min(wrap.clientWidth/view.width,wrap.clientHeight/view.height,1);return chosen?Math.max(1,Math.min(8,.7*Math.min(wrap.clientWidth/((chosen.r-chosen.l)*fit),wrap.clientHeight/((chosen.b-chosen.t)*fit)))):1;};
 function nearer(){near.hidden=!chosen||wide>=1.005||nearest()<1.3;}
 near.onclick=()=>{const {l,t,r,b}=chosen;enlarge(nearest());wrap.scrollLeft=(l+r)/2/view.width*work.offsetWidth-wrap.clientWidth/2;wrap.scrollTop=(t+b)/2/view.height*work.offsetHeight-wrap.clientHeight/2;};
 function zoomAt(factor,x,y){
  const r=work.getBoundingClientRect(),w=wrap.getBoundingClientRect(),at=[(x-r.left)/r.width,(y-r.top)/r.height];
  enlarge(factor);wrap.scrollLeft=at[0]*work.offsetWidth-(x-w.left);wrap.scrollTop=at[1]*work.offsetHeight-(y-w.top);
 }
 // Two fingers move and enlarge it, as on every other picture. What the first one drew until the second came is taken back.
 // While they hold it, it only looks larger. The page is laid out once, when one of them leaves.
 const touches=new Map();let pinched=null,due=0;
 function pinch(){
  const m=between(...touches.values()),r=work.getBoundingClientRect(),w=wrap.getBoundingClientRect();
  pinched={m,r,w,wide,at:[(m.x-r.left)/r.width,(m.y-r.top)/r.height],by:1,left:r.left,top:r.top};work.style.transformOrigin='0 0';work.style.willChange='transform';
 }
 function spread(){
  due=0;if(!pinched||touches.size!==2)return;
  const {m,r,w,at}=pinched,now=between(...touches.values()),by=pinched.by=m.wide?Math.max(1,Math.min(8,pinched.wide*now.wide/m.wide))/pinched.wide:1;
  const place=(middle,share,long,from,side)=>long<=side?from+(side-long)/2:Math.max(from+side-long,Math.min(from,middle-share*long));
  pinched.left=place(now.x,at[0],r.width*by,w.left,w.width);pinched.top=place(now.y,at[1],r.height*by,w.top,w.height);
  work.style.transform='translate('+(pinched.left-r.left)+'px,'+(pinched.top-r.top)+'px) scale('+by+')';
 }
 function lay(){
  if(due)cancelAnimationFrame(due);if(!pinched)return;spread();
  const {w,by,left,top}=pinched;work.style.transform=work.style.willChange='';enlarge(pinched.wide*by);wrap.scrollLeft=w.left-left;wrap.scrollTop=w.top-top;
 }
 dialog.addEventListener('keydown',e=>{
  if(!ready||encoding||drawing||e.repeat||e.isComposing)return;
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){
   e.preventDefault();el(e.shiftKey?'maskRedo':'maskUndo').click();
  }
  if(e.key.toLowerCase()==='v'&&!e.ctrlKey&&!e.altKey&&!e.metaKey)dialog.classList.add('plain');
 });
 dialog.addEventListener('keyup',e=>{if(e.key.toLowerCase()==='v')dialog.classList.remove('plain')});
 window.addEventListener('blur',()=>dialog.classList.remove('plain'));
 dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  referenceRGB=null;back.length=forward.length=0;historyButtons();dialog.classList.remove('plain');
  el('maskStats').textContent='';el('maskBox').hidden=true;base.style.width=base.style.maxWidth=base.style.maxHeight='';
 });

 const TOOLS={loop:['drawLoop','把要改的地方圈起來，裡面會自動填滿。兩指可以放大。'],box:['drawFrame','從一角拉到另一角。兩指可以放大。'],paint:['drawPaint','塗在要改的地方。放大之後，筆刷會跟著變細。'],erase:['drawErase','擦掉不想改的部分。放大之後，會擦得更細。'],
  move:['drawMove','一指拖動畫面。點兩下放大，再點兩下看整張。'],color:['pickColor','點一下圖，選起顏色相近的一整塊。']};
 function setMode(next){
  mode=next;path=null;dialog.dataset.mode=next;for(const name in TOOLS)el(TOOLS[name][0]).setAttribute('aria-pressed',String(name===next));el('toleranceWrap').hidden=next!=='color';
  if(ready){redraw();if(narrow.matches)say(TOOLS[next][1]);}
 }
 // On a phone the brush keeps its size on the screen, so it gets finer when the picture is enlarged.
 const brush=()=>Number(el('drawSize').value)/(narrow.matches?wide:1),perDot=()=>view.width/view.getBoundingClientRect().width;
 // An outline: what is inside gets chosen when the finger leaves. path: its points so far, in pixels of the picture.
 const isShape=()=>mode==='loop'||mode==='box';
 const corners=()=>mode!=='box'?path:path.length<2?[]:[path[0],{x:path[1].x,y:path[0].y},path[1],{x:path[0].x,y:path[1].y}];
 const trace=(c,points)=>{c.beginPath();points.forEach((q,i)=>i?c.lineTo(q.x,q.y):c.moveTo(q.x,q.y));};
 const around=(q,by)=>{const x=q.map(p=>p.x),y=q.map(p=>p.y),l=Math.floor(Math.min(...x)-by),t=Math.floor(Math.min(...y)-by);return [l,t,Math.ceil(Math.max(...x)+by)-l,Math.ceil(Math.max(...y)+by)-t];};let drawn=null; // drawn: where the last outline lies
 function outline(){
  const points=corners(),k=perDot(),now=points.length<2?null:around(points,6*k);redraw(path.length>2||mode==='box'?drawn??now:null);drawn=now;if(points.length<2)return;
  vc.save();vc.lineJoin=vc.lineCap='round';trace(vc,points);vc.closePath();vc.fillStyle='rgba(255,90,65,.45)';vc.fill();
  if(mode==='loop')trace(vc,points);vc.strokeStyle='#111';vc.lineWidth=5*k;vc.stroke();vc.strokeStyle='#fff';vc.lineWidth=2.5*k;vc.stroke();vc.restore();
 }
 function enclose(){
  const points=corners();path=null;let area=0,long=0;
  points.forEach((a,i)=>{const b=points[(i+1)%points.length];area+=a.x*b.y-b.x*a.y;long+=Math.hypot(b.x-a.x,b.y-a.y);});
  if(long<20*perDot()){redraw();return;} // a tap
  const line=mode==='loop'&&Math.abs(area)/2<.012*long*long;remember();pc.globalCompositeOperation='source-over';pc.strokeStyle=pc.fillStyle='white';trace(pc,points);
  // Somebody who draws across a thing and not around it means the thing as well.
  if(line){pc.lineCap=pc.lineJoin='round';pc.lineWidth=brush();pc.stroke();}else{pc.closePath();pc.fill();}
  redraw();if(!narrow.matches)say('已修改選區；套用前不會變更原遮罩。');
 }
 // The finger hides what it draws on. This shows it beside the finger.
 const loupe=el('maskLoupe'),glass=loupe.getContext('2d');let side='left';
 function magnify(e){
  const p=position(e),w=wrap.getBoundingClientRect(),k=perDot(),size=116,span=size*k/2,x=p.x-span/2,y=p.y-span/2,n=loupe.width;
  const f=base.naturalWidth/view.width;glass.fillStyle='#0b0d13';glass.fillRect(0,0,n,n);glass.drawImage(base,x*f,y*f,span*f,span*f,0,0,n,n);glass.globalAlpha=Number(view.style.opacity)||1;glass.drawImage(view,x,y,span,span,0,0,n,n);glass.globalAlpha=1;
  const round=isShape()?7:Math.max(4,brush()/2/span*n);glass.beginPath();glass.arc(n/2,n/2,round,0,Math.PI*2);glass.lineWidth=5;glass.strokeStyle='#111';glass.stroke();glass.lineWidth=2.5;glass.strokeStyle='#fff';glass.stroke();
  if(e.clientY<w.top+size+50){if(e.clientX<w.left+size+50)side='right';else if(e.clientX>w.right-size-50)side='left';}
  loupe.style.top=w.top+8+'px';loupe.style.left=(side==='left'?w.left+8:w.right-size-8)+'px';loupe.hidden=false;
 }
 // at: only this part has changed.
 function redraw(at=null){
  vc.save();if(at){vc.beginPath();vc.rect(...at);vc.clip();}
  vc.clearRect(0,0,view.width,view.height);vc.globalCompositeOperation='source-over';vc.drawImage(paint,0,0);
  vc.globalCompositeOperation='source-in';vc.fillStyle='rgb(255,90,65)';vc.fillRect(0,0,view.width,view.height);vc.globalCompositeOperation='source-over';vc.restore();
 }
 function position(e){const r=view.getBoundingClientRect();return {x:Math.max(0,Math.min(view.width-1,(e.clientX-r.left)*view.width/r.width)),y:Math.max(0,Math.min(view.height-1,(e.clientY-r.top)*view.height/r.height))};}
 function mark(a,b){
  if(!ready||encoding)return;
  pc.globalCompositeOperation=mode==='paint'?'source-over':'destination-out';pc.strokeStyle='white';pc.fillStyle='white';pc.lineCap=pc.lineJoin='round';pc.lineWidth=brush();
  pc.beginPath();pc.moveTo(a.x,a.y);pc.lineTo(b.x,b.y);pc.stroke();pc.beginPath();pc.arc(b.x,b.y,pc.lineWidth/2,0,Math.PI*2);pc.fill();pc.globalCompositeOperation='source-over';redraw(around([a,b],pc.lineWidth));if(!narrow.matches)say('已修改選區；套用前不會變更原遮罩。');
 }
 function keyCursor(){cursor.hidden=false;cursor.style.left=(100*keypoint.x/view.width)+'%';cursor.style.top=(100*keypoint.y/view.height)+'%';}
 function u32(n){const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,n>>>0);return b;}
 function crc32(data){let c=0xffffffff;for(const v of data){c^=v;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
 function chunk(name,data){const t=new TextEncoder().encode(name),crc=new Uint8Array(t.length+data.length);crc.set(t);crc.set(data,t.length);return new Blob([u32(data.length),t,data,u32(crc32(crc))]);}
 async function decodePlainGrayPng(file,w,h){
  const bad='原遮罩無法安全解碼；原遮罩未變更，請改用無附加資料的灰階 PNG。';
  if(typeof DecompressionStream!=='function')throw Error('此瀏覽器不支援安全讀取遮罩；原遮罩未變更。');
  if(file.size>4*1024*1024)throw Error(bad);
  const bytes=new Uint8Array(await file.arrayBuffer()),sig=[137,80,78,71,13,10,26,10];
  if(bytes.length<8||!sig.every((v,i)=>bytes[i]===v))throw Error(bad);
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),idat=[];
  let pos=8,seenHeader=false,seenEnd=false,depth=0,totalCompressed=0;
  while(pos<bytes.length){
   if(bytes.length-pos<12)throw Error(bad);
   const len=dv.getUint32(pos),start=pos+8,end=start+len;
   if(len>bytes.length-pos-12)throw Error(bad);
   const name=String.fromCharCode(...bytes.subarray(pos+4,pos+8));
   if(crc32(bytes.subarray(pos+4,end))!==dv.getUint32(end))throw Error(bad);
   if(name==='IHDR'){
    if(seenHeader||pos!==8||len!==13||dv.getUint32(start)!==w||dv.getUint32(start+4)!==h)throw Error(bad);
    depth=bytes[start+8];if(![1,8].includes(depth)||bytes[start+9]!==0||bytes[start+10]!==0||bytes[start+11]!==0||bytes[start+12]!==0)throw Error(bad);
    seenHeader=true;
   }else if(name==='IDAT'){
    if(!seenHeader||seenEnd)throw Error(bad);idat.push(bytes.subarray(start,end));totalCompressed+=len;
   }else if(name==='IEND'){
    if(!seenHeader||!idat.length||!totalCompressed||len!==0||end+4!==bytes.length)throw Error(bad);
    seenEnd=true;
   }else throw Error('原遮罩含不支援的附加或色彩資料；原遮罩未變更。');
   pos=end+4;if(seenEnd)break;
  }
  if(!seenEnd||pos!==bytes.length)throw Error(bad);
  const rowBytes=Math.ceil(w*depth/8),expected=(rowBytes+1)*h;
  const reader=new Blob(idat).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const packed=new Uint8Array(expected);let used=0;
  try{
   while(true){const {value,done}=await reader.read();if(done)break;
    if(value.length>expected-used){await reader.cancel();throw Error(bad);}
    packed.set(value,used);used+=value.length;
   }
  }catch(_){throw Error(bad);}finally{reader.releaseLock();}
  if(used!==expected)throw Error(bad);
  const pixels=pc.createImageData(w,h),prev=new Uint8Array(rowBytes),current=new Uint8Array(rowBytes);
  const paeth=(a,b,c)=>{const p=a+b-c,da=Math.abs(p-a),db=Math.abs(p-b),dc=Math.abs(p-c);return da<=db&&da<=dc?a:db<=dc?b:c;};
  for(let y=0;y<h;y++){
   const offset=y*(rowBytes+1),filter=packed[offset];if(filter>4)throw Error(bad);
   for(let x=0;x<rowBytes;x++){
    const v=packed[offset+1+x],left=x?current[x-1]:0,up=prev[x],upperLeft=x?prev[x-1]:0;
    current[x]=(v+(filter===0?0:filter===1?left:filter===2?up:filter===3?Math.floor((left+up)/2):paeth(left,up,upperLeft)))&255;
   }
   for(let x=0;x<w;x++){
    const level=depth===8?current[x]:((current[x>>3]>>(7-(x&7)))&1)*255,i=(y*w+x)*4;
    pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=255;pixels.data[i+3]=level>=128?255:0;
   }
   prev.set(current);
  }
  return pixels;
 }
 async function maskPng(){
  if(typeof CompressionStream!=='function')throw Error('此瀏覽器不支援產生遮罩；請上傳灰階 PNG。');
  const w=paint.width,h=paint.height,rgba=pc.getImageData(0,0,w,h).data,rows=new Uint8Array((w+1)*h);let white=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const v=rgba[(y*w+x)*4+3]>=128?255:0;rows[y*(w+1)+1+x]=v;if(v)white++;}
  if(!white||white===w*h)throw Error('請選取部分區域，並保留未修改區域。');
  const stream=new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'));
  const zipped=new Uint8Array(await new Response(stream).arrayBuffer()),header=new Uint8Array(13),dv=new DataView(header.buffer);dv.setUint32(0,w);dv.setUint32(4,h);header[8]=8;header[9]=0;
  return new Blob([new Uint8Array([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',zipped),chunk('IEND',new Uint8Array())],{type:'image/png'});
 }
 let liked=null;for(const name of ['loop','box','paint','erase','move'])el(TOOLS[name][0]).onclick=()=>{if(name!=='erase'&&name!=='move')liked=name;setMode(name);};
 const more=el('maskMore'),showMore=on=>{dialog.classList.toggle('more',on);more.setAttribute('aria-expanded',String(on));more.textContent=on?'收起':'更多';};
 more.onclick=()=>{showMore(!dialog.classList.contains('more'));if(wide<1.005)enlarge(1);};
 let sized=false;el('drawSize').oninput=e=>{sized||=!!e;el('drawSizeValue').textContent=el('drawSize').value};
 el('drawClear').onclick=()=>{if(!ready||encoding)return;remember();pc.clearRect(0,0,paint.width,paint.height);redraw();showBounds();say('已清除畫布選區，尚未套用。');};
 el('drawClose').onclick=()=>dialog.close();
 // A finger draws as soon as it moves or has lain there for a moment. Until then it may be the first of two.
 let coming=null;
 const forget=()=>{clearTimeout(coming?.timer);coming=null;};
 function takeBack(){if(!drawing)return;if(path){path=null;drawing=false;last=null;redraw();return;}stop();travel(back,forward);forward.pop();historyButtons();}
 function start(at){drawing=true;last=at;if(isShape()){path=[at];return;}remember();mark(at,at);}
 function begin(){const from=coming?.at;forget();if(!from||!ready||encoding)return;start(from);}
 // held: one finger or the mouse moves the enlarged picture. tapped: the last short touch, for two of them make it large or small.
 let held=null,tapped=null,pressed=null;
 const hold=e=>{held={x:e.clientX,y:e.clientY,left:wrap.scrollLeft,top:wrap.scrollTop};};
 function tap(e){
  const now=performance.now(),spot={x:e.clientX,y:e.clientY,at:now};
  if(!pressed||pinched||now-pressed.at>280||Math.hypot(spot.x-pressed.x,spot.y-pressed.y)>12||!isShape()&&mode!=='move'){tapped=null;return;}
  if(tapped&&now-tapped.at<360&&Math.hypot(spot.x-tapped.x,spot.y-tapped.y)<36){tapped=null;if(wide<1.005)zoomAt(2.5,spot.x,spot.y);else enlarge(1);}else tapped=spot;
 }
 view.onpointerdown=e=>{if(!ready||encoding||e.button!==0)return;e.preventDefault();cursor.hidden=true;
  if(e.pointerType==='touch'){
   if(e.isPrimary)touches.clear();if(touches.size<2)touches.set(e.pointerId,{x:e.clientX,y:e.clientY});view.setPointerCapture(e.pointerId);
   if(touches.size===2){forget();takeBack();held=null;loupe.hidden=true;if(pageLarge())touches.clear();else pinch();return;}
   pressed={x:e.clientX,y:e.clientY,at:performance.now()};if(mode==='move'){hold(e);return;}
   if(mode==='color')return; // It picks when the finger leaves, for a second one may still come.
   coming={at:position(e),x:e.clientX,y:e.clientY,timer:setTimeout(begin,90)};return;
  }
  if(mode==='color'){pickColor(position(e));return}view.setPointerCapture(e.pointerId);if(mode==='move'){hold(e);return;}start(position(e));};
 view.onpointermove=e=>{if(touches.has(e.pointerId)){touches.set(e.pointerId,{x:e.clientX,y:e.clientY});if(pinched&&touches.size===2){if(!due)due=requestAnimationFrame(spread);return;}}if(held){wrap.scrollLeft=held.left-(e.clientX-held.x);wrap.scrollTop=held.top-(e.clientY-held.y);return;}if(coming&&Math.hypot(e.clientX-coming.x,e.clientY-coming.y)>8)begin();if(!drawing)return;e.preventDefault();const p=position(e);if(path){if(mode==='box')path[1]=p;else path.push(p);outline();}else mark(last,p);last=p;if(e.pointerType==='touch')magnify(e);};
 const stop=()=>{if(drawing){if(path)enclose();showBounds();}drawing=false;last=null};
 const lift=e=>{held=null;loupe.hidden=true;if(e.type==='pointercancel'&&path)takeBack();if(e.type==='pointerup'&&e.pointerType==='touch'&&touches.size===1)tap(e);if(coming&&e.type==='pointerup')begin();forget();if(e.type==='pointercancel'&&pageLarge())takeBack();stop();if(touches.size===2&&touches.has(e.pointerId))lay();if(!touches.delete(e.pointerId))return;if(!touches.size){if(!pinched&&mode==='color'&&e.type==='pointerup')pickColor(position(e));pinched=null;}};
 view.onpointerup=lift;view.onpointercancel=lift;view.onlostpointercapture=lift;
 view.onkeydown=e=>{if(!ready||encoding)return;const step=e.ctrlKey?1:10,delta={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]}[e.key];
  if(delta){e.preventDefault();keypoint.x=Math.max(0,Math.min(view.width-1,keypoint.x+delta[0]));keypoint.y=Math.max(0,Math.min(view.height-1,keypoint.y+delta[1]));keyCursor();}
  else if(e.key===' '||e.key==='Enter'){e.preventDefault();keyCursor();if(mode==='color')pickColor(keypoint);else{if(mode!=='erase')setMode('paint');remember();mark(keypoint,keypoint);showBounds()}}
 };
 let address=''; // the one of the base picture while the window is open
 el('drawOpen').onclick=async()=>{
  if(slots[0]?.shut)draftBox.openBase();if(!slots[0]||slots[0].waits||intent!=='edit'||dialog.open)return;
  touchComposer();const token=++serial;source=slots[0];draws(false);encoding=false;dirty=false;badShape=false;chosen=null;showMore(false);setMode(liked??(narrow.matches?'loop':'paint'));cursor.hidden=true;base.removeAttribute('src');el('drawApply').disabled=true;say('正在載入底圖…');dialog.showModal();
  const {thumb_url,size,alpha}=source.result??{},here=()=>token===serial&&dialog.open&&source===slots[0];let again=false,came=false;
  const lay=(w,h)=>{view.width=paint.width=w;view.height=paint.height=h;el('maskZoom').value='1';enlarge(1);};
  const begin=async()=>{ // From here on somebody can draw.
   const w=paint.width,h=paint.height;
   if(regionFile){
    const maskFile=regionFile,v=await decodePlainGrayPng(maskFile,w,h);
    if(!here())return;
    if(maskFile!==regionFile)throw Error('遮罩已變更，請重新開啟畫布。');pc.putImageData(v,0,0);
   }
   keypoint={x:w/2,y:h/2};
   again=kept?.source===source&&kept.data.width===w&&kept.data.height===h;if(again){pc.putImageData(kept.data,0,0);dirty=true;}kept=null;
   redraw();draws(true);el('maskOpacity').oninput();enlarge(1);
   if(finger.matches&&!sized){el('drawSize').value=Math.round(30*w/view.getBoundingClientRect().width);el('drawSize').oninput();} // as wide as a finger, however small the picture is on the screen
   showBounds();view.focus();
  };
  try{
   if(thumb_url)base.src=viewOf(source.result); // It is seen while all of it is on its way, and its size is known, so somebody can draw on it.
   const all=source.file?Promise.resolve(source.file):fetch(source.url,{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.blob();}).catch(()=>{throw Error('無法讀取底圖。');});all.catch(()=>{});
   if(thumb_url&&size&&!alpha&&Math.max(...size)<=limits.region_side){
    lay(...size);await Promise.race([base.decode().catch(()=>all),all]);if(!here())return;
    if(base.naturalWidth){await begin();if(!here())return;say('可以先畫。底圖載完就能套用。');}
   }
   const file=await all;if(!here())return;
   if(address)URL.revokeObjectURL(address);address=URL.createObjectURL(file);const image=new Image();image.src=address;await image.decode();if(!here())return;came=true;
   const w=image.naturalWidth,h=image.naturalHeight;if(!w||!h||Math.max(w,h)>limits.region_side)throw Error('畫選支援長邊 '+limits.region_side+' 像素以下的底圖。');
   let header;
   try{
    header=new Uint8Array(await file.slice(0,26).arrayBuffer());
   }catch(_){throw Error('無法安全檢查底圖透明度；原遮罩未變更。');}
   const png=[137,80,78,71,13,10,26,10];
   if(header.length>=26&&png.every((v,i)=>header[i]===v)&&header[24]===16)
    throw Error('16 位元 PNG 暫不支援手繪透明度檢查；原遮罩未變更。');
   try{
    const check=document.createElement('canvas');check.width=w;check.height=h;
    const cx=check.getContext('2d',{willReadFrequently:true});if(!cx)throw Error();
    cx.drawImage(image,0,0);const alpha=cx.getImageData(0,0,w,h).data;
    for(let i=3;i<alpha.length;i+=4)if(alpha[i]!==255)throw Error('透明像素');
    if(!here())return;referenceRGB=alpha;
   }catch(_){throw Error('底圖含透明像素，或無法安全檢查；原遮罩未變更。');}
   base.src=address;
   if(!ready||paint.width!==w||paint.height!==h){draws(false);lay(w,h);await begin();if(!here())return;}
   showBounds();say(again?'已帶回上次沒有套用的選區。':dirty?'底圖載好了，可以套用選區。':narrow.matches?TOOLS[mode][1]:'選出要修改的範圍；畫錯可以擦掉或復原。');
  }catch(e){if(token===serial&&dialog.open){
   const keeps=ready&&dirty&&!came;if(keeps)kept={source,data:pc.getImageData(0,0,paint.width,paint.height)}; // The line was gone. What was drawn is there again the next time.
   draws(false);drawing=false;path=null;el('drawApply').disabled=true;say((e.message||'無法讀取底圖。')+(keeps?'畫好的選區留著，再開一次畫布就會帶回。':''));
  }}
 };
 window.noctqUnapplied=()=>dialog.open||!!kept&&kept.source===slots[0];
 dialog.addEventListener('close',()=>{if(dialog.open)return;if(ready&&dirty){kept={source,data:pc.getImageData(0,0,paint.width,paint.height)};toast('選區沒有套用。再開一次畫布就會帶回。');}el('restoreCancelNotice')?.remove();serial++;draws(false);encoding=false;drawing=false;source=null;base.removeAttribute('src');if(address)URL.revokeObjectURL(address);address='';cursor.hidden=true;});
 el('drawApply').onclick=async()=>{
  if(!ready||!referenceRGB||encoding||badShape||source!==slots[0])return;const token=serial;encoding=true;el('drawApply').disabled=true;say('正在建立遮罩…');
  try{const blob=await maskPng();if(token!==serial||!dialog.open||source!==slots[0])return;if(blob.size>4*1024*1024)throw Error('遮罩超過 4 MiB，請縮小畫選範圍或改用灰階 PNG。');
   const figure=regionFile?.pose;touchComposer();regionFile=new File([blob],'drawn-selection.png',{type:'image/png'});if(figure)regionFile.pose=figure;el('regionFile').value='';el('regionClear').hidden=false;el('regionStatus').textContent='已套用選區。';err();dirty=false;dialog.close();controls(true);
  }catch(e){if(token===serial&&dialog.open)say(e.message||'無法建立遮罩，請重試。');}
  finally{if(token===serial){encoding=false;el('drawApply').disabled=!ready;}}
 };
})();



