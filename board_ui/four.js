'use strict';
/* The pictures of one press while they are drawn, side by side: at most four cells, each with its number. Read before board.js. It uses the names of board.js only when it is called.
   The canvas, the wall and the page of the island show the same cells. They ask the server for nothing of their own: a cell takes the step picture and the small picture that the page has already. */
// BEGIN PURE
// Which pictures have a cell, as places from 0 on. at: the one that is drawn, else the last one that there is.
// Up to four stand there all. Of more, the first three keep their cells to the end, and the fourth cell follows the work. So only one cell ever changes, and the order stays.
const fourOf=(total,at=0)=>total<5?Array.from({length:total},(_,i)=>i):[0,1,2,Math.max(3,Math.min(total-1,at))];
// The largest cells of this shape (width through height) that find room, all of one size and none cut. was: the columns of the last time. They stay until others are clearly better, or the cells would jump with every line of the page.
// foot: the room that every cell needs below its picture.
function fourFit(n,shape,width,height,gap,was=0,foot=0){
 let best=null;
 for(const cols of n===4?[2,1,4]:n===3?[3,1,2]:n===2?[2,1]:[1]){
  const rows=Math.ceil(n/cols),w=Math.min((width-gap*(cols-1))/cols,((height-gap*(rows-1))/rows-foot)*shape),worth=w*(cols===was?1.25:!was&&n===4&&cols===2?1.12:1); // Two by two reads best, so the others have to be worth it.
  if(!best||worth>best.worth)best={cols,rows,w,worth};
 }
 const {cols,rows}=best,w=Math.max(1,Math.floor(best.w)),h=Math.max(1,Math.floor(best.w/shape)),line=k=>k*w+(k-1)*gap;
 return {cols,rows,w,h,width:line(cols),height:rows*h+(rows-1)*gap,boxes:Array.from({length:n},(_,i)=>{const row=Math.floor(i/cols),here=Math.min(cols,n-row*cols);return {x:Math.round((line(cols)-line(here))/2)+i%cols*(w+gap),y:row*(h+gap)};})};
}
// The number of the picture at place i of a request, as in its group. jobs: what the request has so far, by place. batch: the request, while it is drawn. The workbench tells which number comes next, so those that are still to come get that one and the ones behind it.
// null when nobody can tell: the request waits in line, or that place was never drawn. The number may go to another picture. Old pictures of one sentence can each be a group of their own. They are only counted.
function slotNumber(jobs,i,batch){
 const any=jobs.find(Boolean);if(jobs.some(j=>j&&j.family!==any.family))return i+1;
 return jobs[i]?.number??(batch?.next&&i>=batch.ids.length?batch.next+i-batch.ids.length:null);
}
const slotName=(number,i)=>(number?'第 '+number:'這次的第 '+(i+1))+' 張';
// END PURE
const noctqFour=(()=>{
 const last=new Map(); // The columns of every place, so that nothing jumps.
 function fit(place,n,shape,width,height,gap){
  const key=place+' '+n+(shape<1?' high':' wide')+Math.round(Math.log2(width/height)),lay=fourFit(n,shape,width,height,gap,last.get(key));
  last.delete(key);last.set(key,lay.cols);if(last.size>24)last.delete(last.keys().next().value);return lay;
 }
 const stateOf=j=>!j?'next':j.result?'done':j.id===data.active?'now':j.status==='failed'?'lost':'next',LOOKS={next:'waits',now:'drawing',done:'ready',lost:'lost',none:'waits'};
 // It fills its cell. One of another shape stands in it whole.
 const whole=e=>{const img=e.target,box=img.parentElement;if(box?.clientHeight&&img.naturalHeight)img.classList.toggle('loose',Math.abs(img.naturalWidth/img.naturalHeight/(box.clientWidth/box.clientHeight)-1)>.04);};
 function cellOf({i,number:n,job:j,state},old){
  const still=state==='next'||state==='none',cell=document.createElement('button'),number=document.createElement('b'),name=slotName(n,i),word=still?state==='none'?'沒有畫':'等待中':'';
  cell.className='cell '+LOOKS[state];number.className='cell-number';number.textContent=n;
  cell.type='button';
  if(still){const said=document.createElement('span');said.textContent=word;cell.append(said);cell.setAttribute('aria-label',name+'，'+word+'，看它的字');}
  else{cell.setAttribute('aria-label',name+(state==='done'?'，看這一張':state==='now'?'，正在畫，看這一張':'，'+noPicture(j)));}
  if(state==='now'){const img=document.createElement('img');img.alt='';img.hidden=true;img.onload=e=>{img.hidden=false;whole(e);};img.onerror=()=>{img.hidden=true;};cell.append(img,document.createElement('i'));}
  else if(state==='done'){
   const img=document.createElement('img'),step=old?.querySelector('img:not([hidden])')?.src;if(step&&old.dataset.id===j.id)cell.style.backgroundImage='url("'+step+'")'; // the last step, until the picture is there
   img.alt='';img.draggable=false;setThumb(img,j.result.thumb_url&&j.result.thumb_url+'?w=640',j.result.url);showClear(img,j.result);img.addEventListener('load',whole);cell.append(img);
  }else if(state==='lost')cell.append(...lacking(j));
  if(n)cell.append(number);cell.dataset.id=j?.id??'';cell.dataset.at=i;return cell;
 }
 // Only replace cells that changed. The canvas and the island use the same positions.
 function fill(box,all,wire,lay,left,top){
  box.classList.toggle('tiny',lay.h<48); // A small cell has room for its number only.
  while(box.children.length>all.length)box.lastChild.remove();
  all.forEach((one,k)=>{
   const {job:j}=one,state=one.state??=stateOf(j),key=[state,j?.id,one.i,one.number].join(),old=box.children[k];let cell=old;
   if(old?.dataset.key!==key){cell=cellOf(one,old);cell.dataset.key=key;wire(cell,one);if(old){const had=old===document.activeElement;old.replaceWith(cell);if(had)cell.focus({preventScroll:true});}else box.append(cell);}
   const at=lay.boxes[k];for(const [name,v] of [['left',left+at.x],['top',top+at.y],['width',lay.w],['height',lay.h]]){const to=v+'px';if(cell.style[name]!==to)cell.style[name]=to;}
   if(state!=='now')return;
   const img=cell.querySelector('img'),src=j.preview>0?'/api/preview/'+j.id+'?n='+j.preview:'';if(src&&img.getAttribute('src')!==src)img.src=src;cell.style.setProperty('--done',j.total>0?j.step/j.total:0);
  });
 }
 // The button on the fourth cell: how many have no cell. It leads to all of them.
 // short: that cell has words of its own, and a long name would lie on them.
 function rest(b,total,lay,left=0,top=0,short=false){
  b.hidden=total<5;if(b.hidden)return;
  const at=lay.boxes[3],small=lay.h<76||lay.w<84,words=small||short?'+'+(total-4):'還有 '+(total-4)+' 張';if(b.textContent!==words)b.textContent=words;b.classList.toggle('tight',small);b.classList.toggle('short',short&&!small);b.classList.toggle('slim',small&&lay.h>=76);
  b.title='還有 '+(total-4)+' 張，全部一起看';b.setAttribute('aria-label',b.title);
  b.style.left=left+at.x+lay.w+'px';b.style.top=top+at.y+lay.h+'px';
 }
 // Where the work is in a series: the picture that is drawn, else the last one that there is.
 const at=all=>{const now=all.findIndex(j=>j&&j.id===data.active);return now<0?all.findLastIndex(j=>j):now;};
 return Object.freeze({fit,fill,rest,at});
})();
