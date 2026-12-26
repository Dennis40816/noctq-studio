'use strict';
/* The wall: every finished picture, and the newest one large. Read before board.js. It uses the names of board.js only when it is called. */
// BEGIN PURE
// Rows that fill the width. shapes: width through height of each picture. want: the height that a row should have.
// ends: no more pictures will come, so the last row may stay short instead of being blown up.
function wallRows(shapes,width,want,gap,ends=true){
 const n=shapes.length,best=[0],from=[0];
 const high=(a,b)=>{let sum=0;for(let i=a;i<b;i++)sum+=shapes[i];return (width-gap*(b-a-1))/sum;};
 for(let b=1;b<=n;b++){
  best[b]=Infinity;
  for(let a=b-1;a>=0;a--){
   const h=high(a,b);if(b-a>1&&h<want*.55)break;
   // The last row counts for less. It is only bad when it holds a single picture.
   const off=Math.log(h/want),cost=best[a]+(b===n&&h>want?.15*off*off+(b-a===1&&n>1?.5:0):off*off);
   if(cost<best[b]){best[b]=cost;from[b]=a;}
  }
 }
 const rows=[];for(let b=n;b>0;b=from[b])rows.unshift([from[b],b]);
 const boxes=[];let y=0;
 for(const [a,b] of rows){
  const last=b===n,full=high(a,b),h=Math.round(last&&full>want*1.6?want*1.15:full);let x=0;
  for(let i=a;i<b;i++){const whole=h<Math.round(full),w=!whole&&i===b-1?width-x:Math.round(h*shapes[i]);boxes.push({x,y,w,h});x+=w+gap;}
  y+=h+gap;
 }
 return {boxes,height:Math.max(0,y-gap)};
}
// The first pictures fill the room beside the large one completely. Each gives up a narrow edge for that, never more than a fifth.
// Returns how many found their place there, with it.
// give: how much of it they may give up where there are too few of them to choose from.
function wallBeside(shapes,width,height,want,gap,give=.24){
 let best={cost:Infinity,boxes:[]};if(width<want*.8||height<want*.6)return best;
 for(let rows=1;rows<=5;rows++)for(let n=rows;n<=Math.min(shapes.length,rows*6);n++){
  const total=shapes.slice(0,n).reduce((a,b)=>a+b,0),cuts=[0];let sum=0;
  for(let i=0;i<n&&cuts.length<rows;i++){sum+=shapes[i];if(sum>=total/rows*cuts.length-shapes[i]/2&&n-i-1>=rows-cuts.length)cuts.push(i+1);}
  if(cuts.length<rows)continue;cuts.push(n);
  const highs=cuts.slice(1).map((b,r)=>(width-gap*(b-cuts[r]-1))/shapes.slice(cuts[r],b).reduce((a,c)=>a+c,0));
  const k=(height-gap*(rows-1))/highs.reduce((a,b)=>a+b,0),off=Math.abs(Math.log(k));if(off>give)continue;
  const cost=off*4+highs.reduce((a,h)=>a+Math.abs(Math.log(h*k/want)),0)/rows;if(cost>=best.cost)continue;
  const boxes=[];let y=0;
  highs.forEach((h,r)=>{
   const tall=r===rows-1?height-y:Math.round(h*k);let x=0;
   for(let i=cuts[r];i<cuts[r+1];i++){const w=i===cuts[r+1]-1?width-x:Math.round(h*shapes[i]);boxes.push({x,y,w,h:tall});x+=w+gap;}
   y+=tall+gap;
  });
  best={cost,boxes};
 }
 return best;
}
// END PURE
const noctqWall=(()=>{
 const shapeOf=j=>{const s=j?.result?.size;return s?.[1]>0?Math.max(.4,Math.min(3,s[0]/s[1])):1;};
 let boxes=[],laid='',seen=new Set(),since=0,mark='';
 try{mark=localStorage.getItem('noctq.seenWall')??'';}catch{}
 const page=()=>document.getElementById('desktop');
 // The large picture: as large as the window lets it be, with room for its words below.
 function big(shape,width,phone){
  const low=innerHeight<=500,style=getComputedStyle(page()),free=innerHeight-parseFloat(style.paddingTop),below=parseFloat(style.getPropertyValue('--caption'))+parseFloat(style.getPropertyValue('--round-size'))+spacing('s4'),most=phone&&!low?Math.max(innerHeight*.5,free-236):free-(low?below:228);
  if(phone&&!low){const h=Math.min(width/shape,most);return {w:width,h:Math.round(h)};}
  const h=Math.max(150,Math.min(most,width*(low?.56:.62)/shape));return {w:Math.round(h*shape),h:Math.round(h)};
 }
 // Gives every tile its place. slots: the elements, in the order of jobs. Only what changed is touched.
 function lay(slots,jobs,current,more){
  const desktop=page(),reel=document.getElementById('reel'),phone=narrow.matches,low=innerHeight<=500,style=getComputedStyle(desktop),side=parseFloat(style.getPropertyValue('--gutter'))||0;
  const width=desktop.clientWidth-2*side,shape=Number(desktop.style.getPropertyValue('--shape'))||1.5,a=big(shape,width,phone),gap=spacing('wall-gap'),space=spacing('s2');
  desktop.style.setProperty('--big-w',a.w+'px');desktop.style.setProperty('--big-h',a.h+'px');desktop.classList.toggle('slim',a.w<240);
  const words=document.getElementById('about'),shelf=document.getElementById('folderRow'),under=parseFloat(style.getPropertyValue('--caption')),shelfHigh=shelf.hidden?0:shelf.offsetHeight||48;
  const shapes=jobs.map(shapeOf),key=JSON.stringify([width,a,shelfHigh,more,shapes,slots.map(s=>s.dataset.family)]);
  if(key===laid&&slots.every(s=>s.style.width))return;laid=key;
  const want=phone&&!low?Math.min(170,width*.36):low?120:Math.max(170,Math.min(240,width/6.2)),besideWide=width-a.w-gap;
  // Where the last pictures would be a row of one or two, more or fewer of them stand beside the large one.
  const beside_=give=>wallBeside(shapes,besideWide,a.h+under-space,want*.95,gap,give).boxes;let first=!phone||low?beside_():[];if(!first.length&&(!phone||low)&&!more&&shapes.length<12)first=beside_(.7);
  const n=first.length;
  const rest=wallRows(shapes.slice(n),width,want,gap,!more),top=a.h+under+(shelfHigh?shelfHigh+space:gap);
  boxes=[...first.map(b=>({...b,x:b.x+a.w+gap})),...rest.boxes.map(b=>({...b,y:b.y+top}))];
  slots.forEach((slot,i)=>{const b=boxes[i];for(const [name,v] of [['left',b.x],['top',b.y],['width',b.w],['height',b.h]])if(slot.style[name]!==v+'px')slot.style[name]=v+'px';});
  reel.style.height=(slots.length>n?top+rest.height:a.h+under)+'px';void words;
 }
 const forget=slots=>{for(const s of slots)s.removeAttribute('style');document.getElementById('reel').style.height='';laid='';};
 // The next tile in the direction of an arrow: the closest one whose middle lies there.
 function beside(at,key){
  const b=boxes[at];if(!b)return at;const cx=b.x+b.w/2,cy=b.y+b.h/2,flat=key==='ArrowLeft'||key==='ArrowRight';
  if(flat)return Math.max(0,Math.min(boxes.length-1,at+(key==='ArrowRight'?1:-1)));
  let best=at,far=Infinity;
  boxes.forEach((c,i)=>{const dy=c.y+c.h/2-cy,dx=Math.max(0,c.x-cx,cx-c.x-c.w);if(key==='ArrowDown'?c.y<b.y+b.h-2:c.y+c.h>b.y+2)return;const d=Math.abs(dy)+dx*3;if(d<far){far=d;best=i;}});
  return best;
 }
 // A dot for what was made since the last visit and was not opened yet.
 function visit(jobs){
  if(since)return;since=1;const newest=jobs[0]?.created??'';
  if(mark)for(const j of jobs)if(j.created>mark)seen.add(j.id);
  try{if(newest>mark)localStorage.setItem('noctq.seenWall',newest);}catch{}
 }
 const land=j=>{seen.add(j.id);}; // It came while somebody was elsewhere.
 const fresh=j=>seen.has(j.id),open=j=>{seen.delete(j?.id);try{if(j?.created>(localStorage.getItem('noctq.seenWall')??''))localStorage.setItem('noctq.seenWall',j.created);}catch{}};
 // The picture grows out of the place where it was pressed, or goes back to it. It is there once: place, where it lands, is empty until then.
 let landed=()=>{};
 function fly(src,from,to,place){
  landed();if(!src||!from?.width||!to?.width||calm.matches||document.documentElement.classList.contains('motion-off'))return;
  if(Math.abs(from.left-to.left)+Math.abs(from.top-to.top)+Math.abs(from.width-to.width)<4)return;
  const img=new Image();img.id='flight';img.alt='';img.src=src;Object.assign(img.style,{left:from.left+'px',top:from.top+'px',width:from.width+'px',height:from.height+'px'});document.body.append(img);
  place.classList.add('landing');const ends=landed=()=>{img.remove();place.classList.remove('landing');};
  img.animate([{left:from.left+'px',top:from.top+'px',width:from.width+'px',height:from.height+'px'},{left:to.left+'px',top:to.top+'px',width:to.width+'px',height:to.height+'px'}],{duration:place.id==='canvasFrame'?280:200,easing:'cubic-bezier(.2,0,0,1)',fill:'forwards'}).finished.then(ends,ends);
 }
 return Object.freeze({lay,forget,beside,visit,fresh,land,open,fly,shapeOf});
})();
