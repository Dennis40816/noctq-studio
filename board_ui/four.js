'use strict';
/* The pictures of one press while they are drawn, side by side: at most four cells, each with its number. Read before board.js. It uses the names of board.js only when it is called.
   A cell without a picture always says what goes on with it, and the words that a model writes for it stand there letter by letter.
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
 // The text of the set that is written at this moment, see doing() in board.js. One picture writes those of the pictures behind it too, so it is not always its own cell that they belong to.
 const penNow=()=>{const b=data.batch,j=b&&data.jobs.find(j=>j.id===data.active&&b.ids.includes(j.id)),d=j&&doing(j);return d?.pen>=0?d:null;};
 // What a cell without a picture says, in the words of the line below: what goes on with it, and its words as far as they are there. live: they are written right now.
 function sayOf({i,job:j,state},pen){
  if(state==='none')return {says:'沒有畫'};
  if(pen?.pen===i)return {says:pen.says,far:pen.far,text:pen.words(i),live:true};
  const b=data.batch,o=j?.options,text=(pen&&i<pen.pen?pen.words(i):'')||(j?o.expanded&&(o.style_only&&o.style_details||j.prompt):b?.words?.[i-b.ids.length])||'';
  if(state==='now'&&!pen){const d=doing(j);return {says:d.says||'正在畫',why:d.why,text};}
  return text?{says:'寫好了',far:noctqPaper.letters(text.length),text}:{says:'等待中'};
 }
 // The same in one line, for the window with all of them. i: which one of the set that is made now.
 const says=i=>{const j=data.jobs.find(j=>j.id===data.batch?.ids[i]),{says,why,far,live}=sayOf({i,job:j,state:stateOf(j)},penNow());return says+(why?'：'+why:far&&!live?' · '+far:'');};
 // The parts of the state are on their own, so that a small cell leaves out whole ones, see four.css.
 function say(cell,{says,why='',far='',text='',live=false}){
  let box=cell.querySelector('.cell-says');if(!box){box=document.createElement('span');box.className='cell-says';box.innerHTML='<span class="cell-state"></span><span class="cell-text"></span>';cell.insertBefore(box,cell.querySelector('.cell-number'));}
  const [state,words]=box.children,parts=[...says.split(/(?=第 \d+ 份|，|（| · |中$)/),far&&' · '+far].filter(Boolean),put=(node,t)=>{if(node.textContent!==t)node.textContent=t;};
  while(state.children.length>parts.length)state.lastChild.remove();while(state.children.length<parts.length)state.append(document.createElement('span'));
  parts.forEach((t,k)=>put(state.children[k],t.replace(/(第|共|\d) (?=\d|[份字])/g,'$1\u00a0')));put(words,why||text); // A number stays with its unit at the end of a line.
  cell.toggleAttribute('data-live',live);cell.toggleAttribute('data-words',live||!!(why||text));
  const name='第 '+(Number(cell.dataset.at)+1)+' 張，'+says+(cell.dataset.id?'，看這一張':'，看它的字');if(cell.getAttribute('aria-label')!==name)cell.setAttribute('aria-label',name);
  const room=words.clientHeight,all=words.scrollHeight;words.scrollTop=live?all:0;words.classList.toggle('more',all>room+1);words.classList.toggle('none',room<26);
 }
 function cellOf({i,job:j,state},old){
  const cell=document.createElement('button'),number=document.createElement('b'),name='第 '+(i+1)+' 張';
  cell.className='cell '+LOOKS[state];number.className='cell-number';number.textContent=i+1;
  cell.type='button';
  if(j)cell.setAttribute('aria-label',name+(state==='done'?'，看這一張':'，'+noPicture(j)));
  if(state==='now'){const img=document.createElement('img');img.alt='';img.hidden=true;img.onload=e=>{img.hidden=false;whole(e);};img.onerror=()=>{img.hidden=true;};cell.append(img,document.createElement('i'));}
  else if(state==='done'){
   const img=document.createElement('img'),step=old?.querySelector('img:not([hidden])')?.src;if(step&&old.dataset.id===j.id)cell.style.backgroundImage='url("'+step+'")'; // the last step, until the picture is there
   img.alt='';img.draggable=false;setThumb(img,j.result.thumb_url&&j.result.thumb_url+'?w=640',j.result.url);showClear(img,j.result);img.addEventListener('load',whole);cell.append(img);
  }else if(state==='lost')cell.append(...lacking(j));
  cell.append(number);cell.dataset.id=j?.id??'';cell.dataset.at=i;return cell;
 }
 // Only replace cells that changed. The canvas and the island use the same positions.
 function fill(box,all,wire,lay,left,top){
  const pen=penNow();
  box.classList.toggle('tiny',lay.h<48);box.dataset.room=lay.h<72||lay.w<140&&lay.h<100?'line':lay.w<140?'high':'wide'; // A small cell has room for one line, and the smallest one only for a word beside its number.
  while(box.children.length>all.length)box.lastChild.remove();
  all.forEach((one,k)=>{
   const {job:j}=one,state=one.state??=stateOf(j),key=[state,j?.id,one.i].join(),old=box.children[k];let cell=old;
   if(old?.dataset.key!==key){cell=cellOf(one,old);cell.dataset.key=key;wire(cell,one);if(old){const had=old===document.activeElement;old.replaceWith(cell);if(had)cell.focus({preventScroll:true});}else box.append(cell);}
   const at=lay.boxes[k];for(const [name,v] of [['left',left+at.x],['top',top+at.y],['width',lay.w],['height',lay.h]]){const to=v+'px';if(cell.style[name]!==to)cell.style[name]=to;}
   if(['now','next','none'].includes(state))say(cell,sayOf(one,pen));
   if(state!=='now')return;
   const img=cell.querySelector('img'),src=j.preview>0?'/api/preview/'+j.id+'?n='+j.preview:'';if(src&&img.getAttribute('src')!==src)img.src=src;cell.style.setProperty('--done',j.total>0?j.step/j.total:0);
  });
 }
 // New letters of a text. Says whether they stand in the right cell: with another text the work is at another one, and then all of them are laid out again.
 function tell(){
  const pen=penNow(),live=[...document.querySelectorAll('.four>.cell[data-live]')].filter(c=>c.checkVisibility());if(!pen||!live.length||live.some(c=>Number(c.dataset.at)!==pen.pen))return false;
  for(const c of live)say(c,sayOf({i:pen.pen},pen));return true;
 }
 // The button on the fourth cell: how many have no cell. It leads to all of them.
 // short: that cell has words of its own, and a long name would lie on them.
 function rest(b,total,lay,left=0,top=0,short=false){
  b.hidden=total<5;if(b.hidden)return;
  const at=lay.boxes[3],small=lay.h<76||lay.w<84,words=small||short?'+'+(total-4):'還有 '+(total-4)+' 張';if(b.textContent!==words)b.textContent=words;b.classList.toggle('tight',small);b.classList.toggle('short',short&&!small);b.classList.toggle('slim',small&&lay.h>=76);
  b.title='還有 '+(total-4)+' 張，全部一起看';b.setAttribute('aria-label',b.title);
  b.style.left=left+at.x+lay.w+'px';b.style.top=top+at.y+lay.h+'px';
 }
 // Where the work is in a series: the text that is written, the picture that is drawn, else the last one that there is.
 const at=all=>{const now=all.findIndex(j=>j&&j.id===data.active);return now<0?all.findLastIndex(j=>j):penNow()?.pen??now;};
 return Object.freeze({fit,fill,rest,at,tell,says});
})();
