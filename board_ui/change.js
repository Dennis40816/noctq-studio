'use strict';
/* What a picture changed: his words for it, the picture it was made from, the settings that differ, and where the two pictures differ.
   One place for all of it. The group, the large picture and whatever shows a task ask here. Read before board.js, and its names are used only when something is called. */
const noctqChange=(()=>{
// BEGIN PURE
// ---- where two pictures differ. a, b: RGBA bytes of the same small size, the longer side 256. It knows nothing of the words.
// Answer: {kind: 'none' | 'places' | 'many' | 'much' | 'whole', share, places: [{x, y, w, h, weight}]} in parts of the picture.
const CELL=6,LEAST=14,MIN=12; // points in a cell, difference that counts, points of the smallest place
function soft(p,w,h){
 const o=new Uint8ClampedArray(p.length);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)for(let c=0;c<3;c++){let sum=0;for(let v=-1;v<2;v++)for(let u=-1;u<2;u++)sum+=p[(Math.min(h-1,Math.max(0,y+v))*w+Math.min(w-1,Math.max(0,x+u)))*4+c];o[(y*w+x)*4+c]=sum/9;}
 return o;
}
// An editing model sometimes moves the whole picture by a few points. The second one is moved back when that fits clearly better.
function moved(a,b,w,h){
 const miss=(u,v)=>{let n=0,k=0;for(let y=4;y<h-4;y+=3)for(let x=4;x<w-4;x+=3){const i=(y*w+x)*4,j=((y+v)*w+x+u)*4;n+=Math.min(40,Math.abs(a[i]-b[j])+Math.abs(a[i+1]-b[j+1])+Math.abs(a[i+2]-b[j+2]));k++;}return n/k;};
 const here=miss(0,0);let least=here,at=[0,0];
 for(let v=-4;v<5;v++)for(let u=-4;u<5;u++){const n=miss(u,v);if(n<least){least=n;at=[u,v];}}
 if(!at[0]&&!at[1]||least>here*.8)return b;
 const o=new Uint8ClampedArray(b.length);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,j=(Math.min(h-1,Math.max(0,y+at[1]))*w+Math.min(w-1,Math.max(0,x+at[0])))*4;o[i]=b[j];o[i+1]=b[j+1];o[i+2]=b[j+2];}
 return o;
}
function differenceOf(a,b,w,h){
 a=soft(a,w,h);b=moved(a,soft(b,w,h),w,h);
 const n=w*h,drift=[0,1,2].map(c=>{const bins=new Uint32Array(511);for(let i=0;i<n;i++)bins[b[i*4+c]-a[i*4+c]+255]++;let sum=0,v=0;while((sum+=bins[v])<n/2)v++;v-=255;return Math.abs(v)<=14?v:0;});
 const out=(p,q,x,y,s)=>{
  let most=0;for(let c=0;c<3;c++){
   let low=255,high=0;for(let v=-1;v<2;v++)for(let u=-1;u<2;u++){const k=p[(Math.min(h-1,Math.max(0,y+v))*w+Math.min(w-1,Math.max(0,x+u)))*4+c];if(k<low)low=k;if(k>high)high=k;}
   const k=q[(y*w+x)*4+c]-s*drift[c];most=Math.max(most,low-k,k-high);
  }
  return most;
 };
 const cw=Math.ceil(w/CELL),ch=Math.ceil(h/CELL),cells=new Uint16Array(cw*ch);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x;let d=0;for(let c=0;c<3;c++)d=Math.max(d,Math.abs(b[i*4+c]-a[i*4+c]-drift[c]));
  if(d>=LEAST&&(out(a,b,x,y,1)>=LEAST||out(b,a,x,y,-1)>=LEAST))cells[(y/CELL|0)*cw+(x/CELL|0)]++;
 }
 const lit=k=>cells[k]>=3,seen=new Uint8Array(cells.length),places=[];let count=0;for(let k=0;k<cells.length;k++)if(lit(k))count++;
 const share=count/cells.length;if(share>.6)return {kind:'whole',share,places};
 for(let k=0;k<cells.length;k++){
  if(seen[k]||!lit(k))continue;
  const todo=[k];seen[k]=1;let weight=0,x0=cw,y0=ch,x1=0,y1=0;
  while(todo.length){const m=todo.pop(),x=m%cw,y=m/cw|0;weight+=cells[m];x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
   for(let v=-1;v<2;v++)for(let u=-1;u<2;u++){const X=x+u,Y=y+v,q=Y*cw+X;if(X>=0&&Y>=0&&X<cw&&Y<ch&&!seen[q]&&lit(q)){seen[q]=1;todo.push(q);}}}
  if(weight>=MIN)places.push({x:x0/cw,y:y0/ch,w:(x1-x0+1)/cw,h:(y1-y0+1)/ch,weight});
 }
 places.sort((p,q)=>q.weight-p.weight);
 const own=[];for(const p of places)if(!own.some(q=>p.x>=q.x-.01&&p.y>=q.y-.01&&p.x+p.w<=q.x+q.w+.01&&p.y+p.h<=q.y+q.h+.01))own.push(p);
 if(!own.length)return {kind:'none',share,places:own};
 // Grain or another sharpness gives small places everywhere. That is no change at a place.
 const all=own.reduce((sum,p)=>sum+p.weight,0),loose=own.length>6&&own[0].weight<all*.6;
 return {kind:loose?'many':own[0].w*own[0].h>.45?'much':'places',share,places:loose?[]:own};
}
// The place with some of what is around it. Never so near that nobody can tell what it is. shape: width to height, in parts of the picture, of the frame that shows it.
function around(p,shape=1,least=.17){
 let w=Math.max(p.w*1.3,least),h=Math.max(p.h*1.3,least);if(w/h<shape)w=h*shape;else h=w/shape;
 w=Math.min(1,w);h=Math.min(1,h);return {x:Math.max(0,Math.min(1-w,p.x+p.w/2-w/2)),y:Math.max(0,Math.min(1-h,p.y+p.h/2-h/2)),w,h};
}
// What the pair shows: the largest place, with the others as long as all of it stays large enough to be seen. rest: how many it leaves out.
function together(places,most=.25){
 let box=places[0],rest=0;
 for(const p of places.slice(1)){const x=Math.min(box.x,p.x),y=Math.min(box.y,p.y),both={x,y,w:Math.max(box.x+box.w,p.x+p.w)-x,h:Math.max(box.y+box.h,p.y+p.h)-y};if(both.w*both.h<=Math.max(most,box.w*box.h*1.25))box=both;else rest++;}
 return {box,rest};
}
// The part of a picture that fills a frame of W to H and holds all of q. shape: of the picture. In parts of the picture again.
function partFor(q,W,H,shape){
 const tall=Math.max(W/(q.w*shape),H/q.h),wide=tall*shape,at=(middle,size,room)=>Math.max(0,Math.min(size-room,middle*size-room/2))/size; // tall, wide: how large the whole picture would be then
 return {x:at(q.x+q.w/2,wide,W),y:at(q.y+q.h/2,tall,H),w:W/wide,h:H/tall,wide};
}

// ---- the settings. Only what differs is told.
const styleOf=j=>(j?.options?.style??j?.options?.wears)?.name??'';
const stepsOf=j=>j?.result?.steps?(j.result.turbo||j.options?.turbo?'加速 ':'完整 ')+j.result.steps+' 步':'';
const sizeOf=j=>j?.result?.size?.join(' × ')??'';
const avoidOf=j=>[...new Set(String(j?.options?.negative??'').split(/[,，、;；\n]+/).map(w=>w.trim()).filter(Boolean))];
const alone=j=>{const o=j?.options??{};return !!(o.refine||o.extend_only||o.cutout_only||o.backdrop==='none'&&j.reference_url);}; // One press that asks for nothing in words.
// What this one has otherwise than the picture it was made from: [{name, was, is}], or for words that must not appear {name, plus, minus}.
function factsOf(j,from){
 const facts=[];if(!from||!j)return facts;
 if(!alone(j)){
  const steps=[stepsOf(from),stepsOf(j)];if(steps[0]&&steps[1]&&steps[0]!==steps[1])facts.push({name:'步數',was:steps[0],is:steps[1]});
  const style=[styleOf(from),styleOf(j)];if(style[0]!==style[1])facts.push({name:'畫風',was:style[0]||'沒有',is:style[1]||'沒有'});
  const had=avoidOf(from),has=avoidOf(j),plus=has.filter(w=>!had.includes(w)),minus=had.filter(w=>!has.includes(w));if(plus.length||minus.length)facts.push({name:'不要有',plus,minus});
 }
 // A side is rounded to what the model can draw. That is not another size.
 const a=from.result?.size,b=j.result?.size;if(a&&b&&a.some((n,i)=>Math.abs(b[i]/n-1)>.02))facts.push({name:'尺寸',was:sizeOf(from),is:sizeOf(j)});
 return facts;
}
const tight=text=>text.replace(/(\d) 步/g,'$1\u00a0步').replace(/ × /g,'\u00a0×\u00a0'); // A number stays with its unit at the end of a line.
const factWords=f=>f.name+' '+(f.plus?[...f.plus.map(w=>'+'+w),...f.minus.map(w=>'−'+w)].join(' '):f.was+' → '+f.is);
// What all of these pictures have in common, so that it is said once.
function sharedOf(jobs){
 const all=jobs.filter(j=>j.result),same=of=>{const first=all.length?of(all[0]):'';return first&&all.every(j=>of(j)===first)?first:'';},avoid=same(j=>avoidOf(j).join('、'));
 return [same(styleOf),same(stepsOf),same(sizeOf),avoid&&'不要有 '+avoid].filter(Boolean);
}

// ---- the steps of a group
// rows: [{j, n}], the newest first. n: which one of the group it is. says: his words for it. fromOf: {kind, job, n} of what it was made from, or null. why: why one was not drawn.
// One request is one step, however many pictures it gave. The numbers stay in their order, so a picture that was drawn later once more is a step of its own.
function stepsIn(rows,{says,fromOf,why=()=>''}){
 const steps=[];let open=null,lost=null;
 for(const {j,n} of rows){
  const o=j.options??{},words=says(j);
  if(j.status==='failed'){
   const reason=why(j),key=words+'\n'+reason;
   if(lost?.key===key&&steps.at(-1)===lost)lost.pics.push({j,n});else steps.push(lost={key,lost:true,words,why:reason,pics:[{j,n}],facts:[],from:null});
   continue;
  }
  const from=fromOf(j),facts=factsOf(j,from?.job),base=o.previous??(j.reference_url?'own':'');
  const key=JSON.stringify([j.batch??'',base,j.batch?'':words,facts]);
  if(open?.key===key||open&&open.pics.some(p=>p.j.options?.redraw_of===j.id||o.redraw_of===p.j.id))open.pics.push({j,n});
  else steps.push(open={key,words,batch:j.batch??'',base,from,facts,pics:[{j,n}]});
 }
 for(const [i,s] of steps.entries()){ // The words of a step are those of its first picture.
  const older=s.batch&&!s.lost&&steps.slice(i+1).find(x=>x.batch===s.batch&&!x.lost);if(older)s.again=older.pics[0].n;
 }
 return steps;
}
// What the row says of where it comes from. Nothing when the step right below it is that picture. next: the step below, 'own' for the photo that somebody added, null for the end.
function fromWords(step,next){
 const f=step.from;if(!f||step.lost)return '';
 if(f.kind==='here')return next&&next!=='own'&&next.pics.length===1&&next.pics[0].j.id===f.job.id?'':'從 '+f.n+' 改的';
 if(f.kind==='own')return next==='own'?'':'從你的照片改的';
 return {elsewhere:'從另一個資料夾的圖改的',gone:'從一張已刪除的圖改的'}[f.kind]??'';
}
const numberOf=pics=>pics.length>1?pics.at(-1).n+'–'+pics[0].n:String(pics[0].n);
// Whether the words stand beside the pictures. Upright pictures leave the room for it, and at least 9 letters have to fit, so larger letters change it by themselves.
const wordsBeside=(shape,width,em,high)=>shape<=1.05&&width-(2*high*.6+10+Math.min(high*shape,width*.4))-16>=9*em;
// What each picture of one sentence has of its own.
const ownOf=j=>j.options?.missed?.length?'補上：'+j.options.missed.map(m=>typeof m==='string'?m:m.want).join('、'):(j.batch&&j.options?.apart||[]).join('，');
const SAYS={whole:'整張都變了',none:'看不出改變',many:'很多小地方不同'};
// END PURE

 // ---- one picture
 const known=id=>data.jobs.find(j=>j.id===id)??(data.trash??[]).find(j=>j.id===id);
 // What it was made from. kind: here, elsewhere (another folder), gone, own (a photo that somebody added). null: a new picture, or the page does not know yet.
 function fromOf(j,find=known,nth=job=>turnOf(job)?.[0]){
  const id=j.options?.previous;if(!id)return j.reference_url?{kind:'own',job:null}:null;
  const job=find(id);
  if(!job)return data.jobs.filter(x=>familyOf(x)===familyOf(j)).length>=groupAll(familyOf(j),placeOf(j))?{kind:'gone',job:null}:null;
  if(job.archived_at)return {kind:'gone',job};
  return placeOf(job)!==placeOf(j)?{kind:'elsewhere',job}:{kind:'here',job,n:nth(job)??1};
 }
 const of=j=>{const from=fromOf(j);return {words:saysOf(j),from,facts:factsOf(j,from?.job)};};

 // ---- where it changed. A picture never changes, so an answer stays good until the page is closed.
 const answers=new Map();let line=Promise.resolve();
 const calm=()=>new Promise(ok=>window.requestIdleCallback?requestIdleCallback(ok,{timeout:400}):setTimeout(ok,30));
 const beforeOf=(j,w=320)=>j.reference_thumb_url?j.reference_thumb_url+'&w='+w:j.reference_url,afterOf=(j,w=320)=>j.result?.thumb_url?j.result.thumb_url+'?w='+w:j.result?.url;
 const load=src=>new Promise((ok,no)=>{if(!src)return no(Error());const img=new Image();img.decoding='async';img.onload=()=>ok(img);img.onerror=()=>no(Error());img.src=src;});
 function measure(a,b){
  const shape=b.naturalWidth/b.naturalHeight;if(Math.abs(a.naturalWidth/a.naturalHeight/shape-1)>.025)return {kind:'apart',places:[]};
  // Both on the grid of the result. Each on its own would not fit the other.
  const w=Math.round(256*Math.min(1,shape)),h=Math.round(256*Math.min(1,1/shape)),sheet=document.createElement('canvas');sheet.width=w;sheet.height=h;
  const pen=sheet.getContext('2d',{willReadFrequently:true});pen.imageSmoothingQuality='high';
  const bytes=img=>{pen.drawImage(img,0,0,w,h);return pen.getImageData(0,0,w,h).data;};
  return differenceOf(bytes(a),bytes(b),w,h);
 }
 // One pair at a time, in a quiet moment, and only while somebody still wants it. Then it is {kind, places}, else null.
 // apart: both stand whole, and nothing is claimed. So it is for what the program made larger, wider or cut out, and when a file is missing.
 function seen(j,a,b,wanted=()=>true){
  if(answers.has(j.id))return Promise.resolve(answers.get(j.id));
  if(alone(j)||j.options?.extend||j.result?.alpha)return Promise.resolve({kind:'apart',places:[]});
  return line=line.then(async()=>{
   if(!answers.has(j.id)){if(!wanted())return null;await calm();if(!wanted())return null;let found;try{found=measure(a,b);}catch{found={kind:'apart',places:[]};}answers.set(j.id,found);}
   return answers.get(j.id);
  });
 }
 // ---- a part of a picture in a small frame
 function cut(sheet,img,q,W,H){
  const dense=devicePixelRatio||1,w=Math.round(W*dense),h=Math.round(H*dense),p=partFor(q,W,H,img.naturalWidth/img.naturalHeight);
  if(sheet.width!==w||sheet.height!==h){sheet.width=w;sheet.height=h;}sheet.style.width=W+'px';sheet.style.height=H+'px';
  const pen=sheet.getContext('2d');pen.imageSmoothingQuality='high';pen.drawImage(img,p.x*img.naturalWidth,p.y*img.naturalHeight,p.w*img.naturalWidth,p.h*img.naturalHeight,0,0,w,h);
  return p.wide*dense; // So wide the picture has to be for the cut to be sharp.
 }
 // The small copy stands there at once, and a larger one takes its place when it is needed.
 function sharpCut(sheet,img,srcAt,q,W,H){
  const need=cut(sheet,img,q,W,H);if(need<=img.naturalWidth*1.15)return;
  void load(srcAt([640,1280].find(n=>n>=need)??2048)).then(large=>{if(sheet.isConnected&&large.naturalWidth>img.naturalWidth)cut(sheet,large,q,W,H);},()=>{});
 }
 // The two cuts of the same place, for whoever shows a task small. now: what is known when both pictures are there. Without a place both are whole.
 function pair(j,W,H=W){
  const make=()=>{const c=document.createElement('canvas');c.className='cut';c.style.width=W+'px';c.style.height=H+'px';return c;},was=make(),is=make();
  const whole=(sheet,img)=>{const shape=img.naturalWidth/img.naturalHeight,w=Math.min(W,H*shape),h=w/shape,dense=devicePixelRatio||1;sheet.width=Math.round(W*dense);sheet.height=Math.round(H*dense);const pen=sheet.getContext('2d');pen.imageSmoothingQuality='high';pen.drawImage(img,(W-w)/2*dense,(H-h)/2*dense,w*dense,h*dense);};
  const now=(async()=>{
   const [a,b]=await Promise.all([load(beforeOf(j)),load(afterOf(j))]);whole(was,a);whole(is,b);
   const found=await seen(j,a,b,()=>was.isConnected);if(found?.kind!=='places')return found;
   const {box}=together(found.places),q=around(box,W/H/(b.naturalWidth/b.naturalHeight));
   sharpCut(was,a,w=>beforeOf(j,w),q,W,H);sharpCut(is,b,w=>afterOf(j,w),q,W,H);return found;
  })().catch(()=>({kind:'apart',places:[]}));
  return {was,is,now};
 }

 // ---- below the large picture: the switch between before and after, where it comes from, and what else is different
 let shown=null,key='',lights=0,pinned=false;
 const node=id=>document.getElementById(id);
 // The place that changed, and all else darker. It takes no touch and goes by itself.
 function light(){
  dark();const lit=node('previewLit'),frame=lit.parentElement,j=shown?.j;
  if(!shown?.box||!j||j.id!==previewJob?.id||pinned||node('previewZoom').value!=='fit'||previewPhoto.hidden||!previewPhoto.naturalWidth)return;
  const p=lies(previewPhoto),r=frame.getBoundingClientRect(),b=shown.box,x=p.x-p.w/2+(b.x-.01)*p.w,y=p.y-p.h/2+(b.y-.01)*p.h;
  Object.assign(lit.style,{left:x-r.left-frame.clientLeft+'px',top:y-r.top-frame.clientTop+'px',width:(b.w+.02)*p.w+'px',height:(b.h+.02)*p.h+'px'});
  lit.hidden=false;lit.classList.add('on');lights=setTimeout(()=>{lit.classList.remove('on');lights=setTimeout(dark,220);},1200);
 }
 function dark(){clearTimeout(lights);const lit=node('previewLit');lit.hidden=true;lit.classList.remove('on');}
 function before(on){
  pinned=on&&!!previewJob?.reference_url;dark();const img=node('previewBefore');
  if(pinned){if(node('previewZoom').value!=='fit')previewZoom.reset();img.src=previewJob.reference_url;}img.hidden=!pinned;
  node('previewWas').setAttribute('aria-pressed',String(pinned));node('previewNow').setAttribute('aria-pressed',String(!pinned));
 }
 // to: the picture opened now, and not only its row came anew. lit: show the place as soon as it is known.
 function show(j,{lit=false}={}){
  const drawn=!!j?.id&&!!j.result&&!j.archived_at&&!!j.reference_url,{from,facts}=j?.id?of(j):{from:null,facts:[]},box=node('previewFrom');
  const mates=j?.id&&!j.archived_at?seriesOf(j)?.jobs??[]:[];
  const now=JSON.stringify([j?.id,drawn,from?.kind,from?.n,from?.job?.id,facts,mates.map(x=>[x.id,!!x.result]),j?.options?.apart]);if(now===key)return;
  const same=shown?.j.id===j?.id&&shown.drawn===drawn;key=now;
  const parts=[];
  if(from?.kind==='here')parts.push(btn('從 '+from.n+' 改的',()=>fillPreview(known(from.job.id)??from.job),'text-action'));
  else if(from){const s=document.createElement('span');s.textContent=fromWords({from,pics:[]},null);parts.push(s);}
  const own=j?ownOf(j):'';if(own){const s=document.createElement('span');s.textContent=own;parts.push(s);}
  for(const f of facts){const s=document.createElement('span');if(f.plus)s.textContent=factWords(f);else{const old=document.createElement('s');old.textContent=tight(f.was);s.append(f.name+' ',old,' → '+tight(f.is));}parts.push(s);}
  const told=box.querySelector('.told-kind');box.replaceChildren(...parts,...same&&told?[told]:[]);box.hidden=!box.children.length;
  const row=node('previewMates');row.hidden=mates.length<2;row.replaceChildren(...mates.map((x,i)=>{
   const b=btn('',()=>fillPreview(known(x.id)??x),'mate');b.dataset.job=x.id;b.setAttribute('aria-label','同一句的第 '+(i+1)+' 張');if(x.id===j.id)b.setAttribute('aria-current','true');
   if(x.result){const img=document.createElement('img');img.alt='';img.draggable=false;setThumb(img,x.result.thumb_url,x.result.url);b.append(img);}else if(x.status==='failed')b.append(...lacking(x));else b.classList.add('drawn');return b;
  }));if(!row.hidden)requestAnimationFrame(()=>bringAside(row,row.querySelector('[aria-current]')));
  if(same)return;
  before(false);shown=j?{j,drawn,box:null}:null;const mine=shown,duo=node('previewDuo');duo.hidden=!drawn;
  if(!drawn){for(const id of ['previewWas','previewNow'])node(id).querySelector('canvas')?.remove();return;}
  const two=pair(j,72);for(const [id,c] of [['previewWas',two.was],['previewNow',two.is]]){node(id).querySelector('canvas')?.remove();node(id).prepend(c);}
  void two.now.then(found=>{
   if(shown!==mine||!found)return;const words=SAYS[found.kind],{box:place,rest}=found.kind==='places'?together(found.places):{};mine.box=place??null;
   const say=words||(rest?'另外 '+rest+' 處也不同':'');if(say){const s=document.createElement('span');s.className='told-kind';s.textContent=say;box.append(s);box.hidden=false;}
   if(lit&&imagePreview.open)light();
  });
 }
 function wire(){
  node('previewWas').onclick=()=>before(true);node('previewNow').onclick=()=>{before(false);light();};
  imagePreview.addEventListener('pointerdown',e=>{if(!e.target.closest('#previewNow'))dark();},true);
  imagePreview.addEventListener('close',()=>{if(imagePreview.open)return;shown=null;key='';pinned=false;dark();});
  // V shows the picture before for as long as it is held, as in the window that marks a place.
  const free=e=>e.key.toLowerCase()==='v'&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&imagePreview.open&&!detailsSheet.open&&!isField(e.target)&&!node('previewDuo').hidden;
  let held=false;
  imagePreview.addEventListener('keydown',e=>{if(free(e)){e.preventDefault();if(!held&&!e.repeat&&!pinned){held=true;before(true);}}});
  const up=()=>{if(held){held=false;before(false);}};imagePreview.addEventListener('keyup',e=>{if(e.key.toLowerCase()==='v')up();});addEventListener('blur',up);
 }
 document.addEventListener('DOMContentLoaded',wire,{once:true});
 return Object.freeze({of,fromOf,seen,pair,show,light,load,cut,sharpCut,beforeOf,afterOf,pinned:()=>pinned,known:id=>answers.get(id)??null,
  differenceOf,around,together,partFor,factsOf,factWords,tight,sharedOf,stepsIn,fromWords,numberOf,wordsBeside,ownOf,refined:j=>!!j.options?.refine,SAYS});
})();
