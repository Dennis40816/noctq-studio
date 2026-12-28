'use strict';
/* What a picture changed: his words for it, the picture it was made from, the settings that differ, and where the two pictures differ.
   One place for all of it. The group, the large picture and whatever shows a task ask here. Read before board.js, and its names are used only when something is called. */
const noctqChange=(()=>{
// BEGIN PURE
// ---- where two pictures differ. a, b: RGBA bytes of the same small size, the longer side 256. It knows nothing of the words.
// Answer: {kind: 'none' | 'tone' | 'places' | 'many' | 'much' | 'whole', share, places: [{x, y, w, h, weight}], tone, grown} in parts of the picture. grown: of the thing at the largest place, see growthOf().
// tone: all of it became lighter, darker or another colour. A model that only kept the picture moves it by up to 5 levels.
const CELL=6,LEAST=14,MIN=12,TONE=6; // points in a cell, difference that counts, points of the smallest place, levels of a change of tone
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
 const n=w*h,shift=[0,1,2].map(c=>{const bins=new Uint32Array(511);for(let i=0;i<n;i++)bins[b[i*4+c]-a[i*4+c]+255]++;let sum=0,v=0;while((sum+=bins[v])<n/2)v++;return v-255;});
 let off=0;for(let i=0;i<n;i++){let d=0;for(let c=0;c<3;c++)d=Math.max(d,Math.abs(b[i*4+c]-a[i*4+c]));off+=d/n;}
 const found=placesOf(a,b,w,h,shift.map(v=>Math.abs(v)<=LEAST?v:0)),tone=Math.max(...shift.map(Math.abs))>=TONE;
 if(found.kind==='none')return {...found,kind:tone||off>=TONE?'tone':'none',tone};
 // Much darker, or much colder, and nothing else: that is no other picture.
 if(found.kind==='whole'&&shift.some(v=>Math.abs(v)>LEAST)&&placesOf(a,b,w,h,shift).kind==='none')return {kind:'tone',share:found.share,places:[],tone};
 return {...found,tone,grown:found.places.length?growthOf(a,b,w,h,found.places[0]):1};
}
// drift: how far all of the second one lies from the first, for each colour. It does not count as a place.
function placesOf(a,b,w,h,drift){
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
// How many times as large the thing at a place stands now. 1: as large as before, or it cannot be told.
// Only the points that differ count, and both ways: what stands there now has to come out of the old picture, and what stood there has to be in the new one. So nothing that was added, taken away or painted is called larger.
// Another thing of the same plain colour can be: of 283 drawn pairs such as a box in place of a ball it answered for 98, and a stricter rule lost the real cup too. So the words only say 變大, which is true of both.
// Tried on 12-29 with 160 pairs made of real pictures: no wrong answer, and 57 of 70 other sizes were found and right to 5 %. A strongly patterned ground hides some. A pair takes about 7 ms.
function growthOf(a,b,w,h,p){
 const {abs,max,min,round}=Math,x0=p.x*w,y0=p.y*h,x1=x0+p.w*w,y1=y0+p.h*h,cx=(x0+x1)/2,cy=(y0+y1)/2,all=[],off=(A,i,B,k)=>max(abs(A[i]-B[k]),abs(A[i+1]-B[k+1]),abs(A[i+2]-B[k+2]));
 for(let y=y0|0;y<y1&&y<h;y++)for(let x=x0|0;x<x1&&x<w;x++){const i=(y*w+x)*4;if(off(a,i,b,i)>=LEAST)all.push(i);}
 if(all.length<MIN)return 1;
 const some=n=>all.length>n?Array.from({length:n},(_,k)=>all[k*all.length/n|0]):all,few=some(100),many=some(300); // few: to look for it, many: to be exact
 const miss=(at,A,B,s,u,v)=>{let n=0;for(const i of at){const k=i/4,x=min(w-1,max(0,round((k%w-cx-u)/s+cx))),y=min(h-1,max(0,round(((k/w|0)-cy-v)/s+cy)));n+=min(60,off(A,(y*w+x)*4,B,i));}return n/at.length;};
 const fit=(at,s,u,v)=>max(miss(at,a,b,s,u,v),miss(at,b,a,1/s,-u/s,-v/s)),far=max(6,(x1-x0)/4,(y1-y0)/4),steps=[-4,-3,-2,-1,0,1,2,3,4].map(n=>n*far/4); // s times as large, and u, v further
 const cost=(at,s,u,v)=>fit(at,s,u,v)+16*abs(s-1); // Of two sizes that fit alike, the one nearer to the old size.
 const best=sizes=>{
  let least=99,at=[1,0,0];for(const s of sizes)for(const u of steps)for(const v of steps){const n=cost(few,s,u,v);if(n<least){least=n;at=[s,u,v];}}
  least=cost(many,...at);
  for(const [size,way] of [[.05,far/8],[.03,2],[.01,.5]])for(let better=true;better;){
   const [s,u,v]=at,near=[[s,u+way,v],[s,u-way,v],[s,u,v+way],[s,u,v-way]];if(sizes[1])near.push([s+size,u,v],[s-size,u,v],...[.8,.95,1.05].map(f=>[1+(s-1)*f,u*f,v*f])); // The last ones keep the foot at its place.
   better=false;for(const t of near){const n=t[0]>.4?cost(many,...t):99;if(n<least){least=n;at=t;better=true;}}
  }
  return [fit(many,...at),at[0]];
 };
 const [still]=best([1]),[least,size]=best([.6,.7,.8,.9,1.1,1.2,1.3,1.45,1.6]);
 return least<24&&least<still*.7&&abs(size-1)>=.08?size:1; // Whatever only moved fits as well without another size.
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
// The lines around the places on a whole picture that stands w by h points small, as [left, top, right, bottom]. They stand beside a place and not on it, or nobody could see a small thing. Two small ones that would touch are one.
function linesOf(places,w,h,out=4){
 const all=places.map(p=>[Math.max(0,p.x*w-out),Math.max(0,p.y*h-out),Math.min(w,(p.x+p.w)*w+out),Math.min(h,(p.y+p.h)*h+out)]);
 for(let i=0;i<all.length;i++)for(let k=i+1;k<all.length;k++){
  const a=all[i],b=all[k],both=[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[2],b[2]),Math.max(a[3],b[3])],touch=Math.max(a[0],b[0])<=Math.min(a[2],b[2])+1&&Math.max(a[1],b[1])<=Math.min(a[3],b[3])+1;
  if(touch&&(both[2]-both[0])*(both[3]-both[1])<=w*h/4){all[i]=both;all.splice(k,1);i=-1;break;} // The larger one can touch another now.
 }
 return all;
}
// The part of a picture that fills a frame of W to H and holds all of q. shape: of the picture. In parts of the picture again.
function partFor(q,W,H,shape){
 const tall=Math.max(W/(q.w*shape),H/q.h),wide=tall*shape,at=(middle,size,room)=>Math.max(0,Math.min(size-room,middle*size-room/2))/size; // tall, wide: how large the whole picture would be then
 return {x:at(q.x+q.w/2,wide,W),y:at(q.y+q.h/2,tall,H),w:W/wide,h:H/tall,wide};
}

// ---- the settings. Only what differs is told.
const lookOf=j=>j?.options?.style??j?.options?.wears??null,styleOf=j=>lookOf(j)?.name??'';
const stepsOf=j=>j?.result?.steps?(j.result.turbo||j.options?.turbo?'加速 ':'完整 ')+j.result.steps+' 步':'';
const sizeOf=j=>j?.result?.size?.join(' × ')??'';
// How the picture comes out of the noise, by the names of the engine. See ways.js.
const wayOf=j=>{const o=j?.options??{},turbo=!!(o.turbo||j?.result?.turbo),sampler=o.sampler||(turbo?'er_sde':'euler'),schedule=o.schedule||'simple';return sampler===(turbo?'er_sde':'euler')&&schedule==='simple'?'標準':sampler+' · '+schedule;};
const wordsIn=text=>[...new Set(String(text??'').split(/[,，、;；\n]+/).map(w=>w.trim()).filter(Boolean))];
// What he wrote himself. A new picture is sent with the usual list of flaws in front, and that is never told. While the page does not know that list, nothing is said.
function avoidOf(j){
 const all=wordsIn(j?.options?.negative),usual=new Set(wordsIn(typeof negativePrompt==='string'?negativePrompt:'').map(w=>w.toLowerCase())),has=new Set(all.map(w=>w.toLowerCase()));
 if(j?.reference_url&&!(usual.size&&[...usual].every(w=>has.has(w))))return all;
 return usual.size?all.filter(w=>!usual.has(w.toLowerCase())):[];
}
const alone=j=>{const o=j?.options??{};return !!(o.refine||o.extend_only||o.cutout_only||o.backdrop==='none'&&j.reference_url);}; // One press that asks for nothing in words.
// What this one has otherwise than the picture it was made from: [{name, was, is}], or for words that must not appear {name, plus, minus}.
function factsOf(j,from){
 const facts=[];if(!from||!j)return facts;
 if(!alone(j)){
  const steps=[stepsOf(from),stepsOf(j)];if(steps[0]&&steps[1]&&steps[0]!==steps[1])facts.push({name:'步數',was:steps[0],is:steps[1]});
  const [old,look]=[lookOf(from),lookOf(j)],much=s=>s.strength??1;
  if(styleOf(from)!==styleOf(j))facts.push({name:'畫風',was:styleOf(from)||'沒有',is:styleOf(j)||'沒有'});
  else if(old&&look&&much(old)!==much(look))facts.push({name:'畫風強度',was:String(much(old)),is:String(much(look))});
  else if(old?.text&&look?.text&&old.text!==look.text)facts.push({name:'畫風',was:styleOf(j),is:'改過的 '+styleOf(j)});
  const way=[wayOf(from),wayOf(j)];if(way[0]!==way[1])facts.push({name:'畫法',was:way[0],is:way[1]});
  // The words of a change are only about that change. So one that was made from a new picture has not taken anything off.
  const had=avoidOf(from),has=avoidOf(j),plus=has.filter(w=>!had.includes(w)),minus=!from.reference_url===!j.reference_url?had.filter(w=>!has.includes(w)):[];if(plus.length||minus.length)facts.push({name:'不要有',plus,minus});
 }
 // A side is rounded to what the model can draw. That is not another size.
 const a=from.result?.size,b=j.result?.size;if(a&&b&&a.some((n,i)=>Math.abs(b[i]/n-1)>.02))facts.push({name:'尺寸',was:sizeOf(from),is:sizeOf(j)});
 return facts;
}
const tight=text=>text.replace(/(\d) 步/g,'$1\u00a0步').replace(/ × /g,'\u00a0×\u00a0'); // A number stays with its unit at the end of a line.
const factWords=f=>f.name+' '+(f.plus?[...f.plus.map(w=>'+'+w),...f.minus.map(w=>'−'+w)].join(' '):f.was+' → '+f.is);
const factShort=f=>f.plus?factWords(f):['步數','尺寸'].includes(f.name)?f.is:f.name+' '+f.is; // Below its own picture, where there is little room.
// What all of these pictures have in common, so that it is said once.
function sharedOf(jobs){
 const all=jobs.filter(j=>j.result),same=of=>{const first=all.length?of(all[0]):'';return first&&all.every(j=>of(j)===first)?first:'';},avoid=same(j=>avoidOf(j).join('、'));
 return [same(styleOf),same(stepsOf),same(sizeOf),avoid&&'不要有 '+avoid].filter(Boolean);
}

// ---- the steps of a group
// Two pictures with the same words belong to one request when their settings are the same too. Steps and size are known only when one is drawn, so until then what was asked for counts.
const quick=j=>[!!(j.options?.turbo||j.result?.turbo),!!j.options?.fine].join(),alike=(a,b)=>!factsOf(a,b).length&&(!!a.result&&!!b.result||quick(a)===quick(b));
// rows: [{j, n}], the newest first. n: which one of the group it is. says: his words for it. fromOf: {kind, job, n} of what it was made from, or null. why: why one was not drawn.
// One request is one step, however many pictures it gave. The numbers stay in their order, so a picture that was drawn later once more is a step of its own.
// Each of pics gets own: what it has that the others of the step have not. chance: they differ only by the seed.
function stepsIn(rows,{says,fromOf,why=()=>''}){
 const steps=[];let open=null,lost=null;
 for(const {j,n} of rows){
  const o=j.options??{},words=says(j);
  if(j.status==='failed'){
   const reason=why(j),key=words+'\n'+reason;
   if(lost?.key===key&&steps.at(-1)===lost)lost.pics.push({j,n});else steps.push(lost={key,lost:true,words,why:reason,pics:[{j,n}],facts:[],from:null});
   continue;
  }
  const from=fromOf(j),batch=j.batch??'',base=from?.kind==='after'?'after '+from.job.id:o.previous??(j.reference_url?'own':'');
  if(open&&(open.pics.some(p=>p.j.options?.redraw_of===j.id||o.redraw_of===p.j.id)||open.batch===batch&&open.base===base&&(batch||open.words===words&&open.pics.every(p=>alike(p.j,j)))))open.pics.push({j,n});
  else steps.push(open={words,batch,base,from,facts:[],pics:[{j,n}]});
 }
 for(const s of steps){
  if(s.lost)continue;
  const drawn=s.pics.filter(p=>p.j.result),those=drawn.length?drawn:s.pics;s.from=fromOf(those[0].j);const base=baseIn(s.from);
  // What all of them have otherwise than the base stands with the words. What only some have stands below these.
  const each=new Map(those.map(p=>[p,base||p!==those.at(-1)?factsOf(p.j,base??those.at(-1).j):[]])),everywhere=f=>!!base&&those.every(p=>each.get(p).some(x=>factWords(x)===factWords(f)));
  s.facts=each.get(those[0]).filter(everywhere);
  const own=ownEach(s.pics.map(p=>p.j));for(const p of s.pics)p.own=[own.get(p.j.id),...(each.get(p)??[]).filter(f=>!everywhere(f)).map(factShort)].filter(Boolean).join('，');
  s.chance=drawn.length>1&&!s.pics.some(p=>p.own)&&new Set(drawn.map(p=>p.j.prompt)).size===1&&new Set(drawn.map(p=>p.j.result.seed)).size===drawn.length;
 }
 for(const [i,s] of steps.entries()){ // The words of a step are those of its first picture.
  const older=s.batch&&!s.lost&&steps.slice(i+1).find(x=>x.batch===s.batch&&!x.lost);if(older)s.again=older.pics[0].n;
 }
 return steps;
}
// The picture that the settings are compared with. One that is still to come is not known yet.
const baseIn=from=>from?.kind==='after'?null:from?.job??null;
// What the row says of where it comes from. Nothing when the step right below it is that picture. next: the step below, 'own' for the photo that somebody added, null for the end.
function fromWords(step,next){
 const f=step.from;if(!f||step.lost)return '';
 if(f.kind==='here')return next&&next!=='own'&&next.pics.length===1&&next.pics[0].j.id===f.job.id?'':'從 '+f.n+' 改的';
 if(f.kind==='after')return '接在'+(f.n?' '+f.n+' ':'前一張')+'後面';
 if(f.kind==='own')return next==='own'?'':'從你的照片改的';
 return {elsewhere:'從另一個資料夾的圖改的',other:'從另一組的圖改的',gone:'從一張已刪除的圖改的'}[f.kind]??'';
}
// 1–4, or 5、7 when the one between them is another step.
function numberOf(pics){
 const runs=[];for(const {n} of [...pics].reverse())if(runs.at(-1)?.[1]===n-1)runs.at(-1)[1]=n;else runs.push([n,n]);
 return runs.map(([a,b])=>a===b?a:a+'–'+b).join('、');
}
// What each picture of one sentence has of its own.
const ownOf=j=>j.options?.missed?.length?'補上：'+j.options.missed.map(m=>typeof m==='string'?m:m.want).join('、'):(j.batch&&j.options?.apart||[]).join('，');
// The same for all pictures of one sentence. Older ones have no word for where the writer was sent. Then the first parts of its text that no other one has say it, as long as there is another text.
const partsOf=text=>[...new Set(String(text??'').split(/[，。！？；、\n]+|[,.!?;](?=\s|$)/).map(s=>s.trim()).filter(s=>s.length>1))];
function ownEach(jobs){
 const told=jobs.filter(j=>!j.reference_url&&j.options?.expanded&&j.prompt),parts=new Map(told.map(j=>[j.id,partsOf(j.prompt)])),often=new Map();
 for(const p of [...parts.values()].flat())often.set(p,(often.get(p)??0)+1);
 return new Map(jobs.map(j=>{
  const said=ownOf(j);if(said||told.length<2)return [j.id,said];
  if(!parts.has(j.id))return [j.id,!j.reference_url&&j.result?'照原句':''];
  const his=new Set(partsOf(j.options.typed));return [j.id,parts.get(j.id).filter(p=>often.get(p)===1&&!his.has(p)).slice(0,2).join('，')];
 }));
}
const SAYS={whole:'整張都變了',tone:'色調或明暗變了',none:'看不出改變',many:'很多小地方不同'};
// The same for a reader who sees no frame, such as the model that judges a group: how much of the picture is another one now, where, and whether the thing there is larger. '' when nobody measured it, or when nothing can be claimed.
const sideOf=p=>{const at=middle=>middle<.3?0:middle>.7?2:1;return [['左上','上方','右上'],['左邊','中間','右邊'],['左下','下方','右下']][at(p.y+p.h/2)][at(p.x+p.w/2)];};
function foundWords(found){
 if(!found?.places?.length)return found?.kind==='tone'?'只有'+SAYS.tone:SAYS[found?.kind]??'';
 const sides=new Map();for(const p of found.places){const side=sideOf(p);sides.set(side,(sides.get(side)??0)+p.w*p.h);}
 const all=[...sides].sort((a,b)=>b[1]-a[1]),size=Math.round(((found.grown??1)-1)*100),much=area=>{const n=Math.min(100,Math.round(area*100));return n?'約 '+n+'%':'不到 1%';};
 return '畫面'+all.slice(0,3).map(([side,area])=>(side==='中間'&&area>.45?'':side)+much(area)).join('、')+' 的範圍變了'+(size?'，'+sideOf(found.places[0])+'的東西'+(size>0?'變大':'變小')+'了約 '+Math.abs(size)+'%':'')+(all.length>3?'，另外 '+(all.length-3)+' 處也不同':'')+(found.tone?'，整張的色調或明暗也變了':'');
}
// END PURE

 // ---- one picture
 const known=id=>data.jobs.find(j=>j.id===id)??(data.trash??[]).find(j=>j.id===id);
 // What it was made from. kind: here, elsewhere (another folder), other (another group), gone, own (a photo that somebody added). null: a new picture, or the page does not know yet.
 // after: it waits for a picture that is still to come, and is made from that one. nth: which one of its group a picture is.
 const nthOf=job=>window.noctqBatchView?.position(job.id)?.[0]??turnOf(job)?.[0]??1;
 function fromOf(j,{find=known,nth=nthOf}={}){
  const o=j.options??{},ahead=o.after&&j.status==='waiting'?find(o.after):null;
  if(ahead&&!ahead.archived_at)return {kind:'after',job:ahead,n:nth(ahead)};
  const id=o.previous;if(!id)return j.reference_url?{kind:'own',job:null}:null;
  const job=find(id);
  // Only when all of the group is on the page, one that is not there was deleted.
  if(!job)return data.jobs.filter(x=>familyOf(x)===familyOf(j)).length>=groupAll(familyOf(j),placeOf(j))?{kind:'gone',job:null}:null;
  if(job.archived_at)return {kind:'gone',job};
  const n=nth(job);return placeOf(job)!==placeOf(j)?{kind:'elsewhere',job}:n?{kind:'here',job,n}:{kind:'other',job};
 }
 const of=j=>{const from=fromOf(j);return {words:saysOf(j),from,facts:factsOf(j,baseIn(from))};};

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
 const apart=j=>alone(j)||!!j.options?.extend||!!j.result?.alpha;
 function seen(j,a,b,wanted=()=>true){
  if(answers.has(j.id))return Promise.resolve(answers.get(j.id));
  if(apart(j))return Promise.resolve({kind:'apart',places:[]});
  return line=line.then(async()=>{
   if(!answers.has(j.id)){if(!wanted())return null;await calm();if(!wanted())return null;let found;try{found=measure(a,b);}catch{found={kind:'apart',places:[]};}answers.set(j.id,found);}
   return answers.get(j.id);
  });
 }
 // For whoever only wants to know it and shows no picture. null: it cannot be told.
 const compared=async(j,wanted)=>apart(j)?null:Promise.all([load(beforeOf(j)),load(afterOf(j))]).then(([a,b])=>seen(j,a,b,wanted)).catch(()=>null);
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
  const mates=j?.id&&!j.archived_at?[...seriesOf(j)?.jobs??[]].reverse():[],own=j?ownEach(mates.length?mates:[j]).get(j.id)??ownOf(j):''; // The newest one at the left, as in the group, so the arrows and the mark go the same way.
  const now=JSON.stringify([j?.id,drawn,from?.kind,from?.n,from?.job?.id,facts,mates.map(x=>[x.id,!!x.result]),own]);if(now===key)return;
  const same=shown?.j.id===j?.id&&shown.drawn===drawn;key=now;
  const parts=[];
  if(['here','after'].includes(from?.kind))parts.push(btn(from.kind==='here'?'從 '+from.n+' 改的':fromWords({from,pics:[]},null),()=>fillPreview(known(from.job.id)??from.job),'text-action'));
  else if(from){const s=document.createElement('span');s.textContent=fromWords({from,pics:[]},null);parts.push(s);}
  if(own){const s=document.createElement('span');s.textContent=own;parts.push(s);}
  for(const f of facts){const s=document.createElement('span');if(f.plus)s.textContent=factWords(f);else{const old=document.createElement('s');old.textContent=tight(f.was);s.append(f.name+' ',old,' → '+tight(f.is));}parts.push(s);}
  const told=box.querySelector('.told-kind');box.replaceChildren(...parts,...same&&told?[told]:[]);box.hidden=!box.children.length;
  const row=node('previewMates');row.hidden=mates.length<2;row.replaceChildren(...mates.map((x,i)=>{
   const b=btn('',()=>fillPreview(known(x.id)??x),'mate');b.dataset.job=x.id;b.setAttribute('aria-label','同一句的第 '+(mates.length-i)+' 張');if(x.id===j.id)b.setAttribute('aria-current','true');
   if(x.result){const img=document.createElement('img');img.alt='';img.draggable=false;setThumb(img,x.result.thumb_url,x.result.url);b.append(img);}else if(x.status==='failed')b.append(...lacking(x));else b.classList.add('drawn');return b;
  }));if(!row.hidden)requestAnimationFrame(()=>bringAside(row,row.querySelector('[aria-current]')));
  steady();if(same)return;
  before(false);shown=j?{j,drawn,box:null}:null;const mine=shown,duo=node('previewDuo');duo.hidden=!drawn;
  if(!drawn){for(const id of ['previewWas','previewNow'])node(id).querySelector('canvas')?.remove();return;}
  const two=pair(j,72);for(const [id,c] of [['previewWas',two.was],['previewNow',two.is]]){node(id).querySelector('canvas')?.remove();node(id).prepend(c);}
  void two.now.then(found=>{
   if(shown!==mine||!found)return;const words=SAYS[found.kind],{box:place,rest}=found.kind==='places'?together(found.places):{};mine.box=place??null;
   const say=words||[rest&&'另外 '+rest+' 處也不同',found.tone&&'整張的色調或明暗也變了'].filter(Boolean).join('，');if(say){const s=document.createElement('span');s.className='told-kind';s.textContent=say;box.append(s);box.hidden=false;steady();}
   if(lit&&imagePreview.open)light();
  });
 }
 // What is said below the picture takes as much room as the most that one of this group needed so far. So the picture stays where it is, and two versions can be compared by turning.
 let room={key:'',high:0};const turned=matchMedia('(min-width:560px) and (max-width:960px) and (max-height:500px)'); // There the words stand beside it.
 function steady(){
  const about=node('previewAbout'),j=previewJob,go=()=>{
   about.style.minHeight='';if(!j?.id||j.id!==previewJob?.id||turned.matches)return;
   const key=[familyOf(j),innerWidth,innerHeight].join();if(room.key!==key)room={key,high:0};room.high=Math.max(room.high,about.offsetHeight);about.style.minHeight=room.high+'px';
  };
  if(imagePreview.open)go();else requestAnimationFrame(go);
 }
 function wire(){
  addEventListener('resize',()=>{if(imagePreview.open)steady();});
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
 return Object.freeze({of,fromOf,seen,compared,pair,show,light,load,cut,sharpCut,beforeOf,afterOf,pinned:()=>pinned,known:id=>answers.get(id)??null,
  differenceOf,around,together,linesOf,partFor,factsOf,factWords,tight,sharedOf,factShort,stepsIn,fromWords,numberOf,ownEach,refined:j=>!!j.options?.refine,SAYS,foundWords});
})();
