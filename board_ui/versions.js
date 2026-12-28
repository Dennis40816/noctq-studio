'use strict';
/* The steps of a group: one row for each thing that somebody asked for, the newest on top. A row tells only the difference: the words, the place that changed before and after,
   the whole picture with a frame around that place, and settings that are not the same. What they are comes from change.js.
   The window of the group in board.js owns the list and says what a press does. Read after board.js. */
window.noctqVersions=(()=>{
 const WIDE=matchMedia('(min-width:1000px) and (min-height:560px)'),STARRED='M12 3.500l2.600 5.400 5.900.800-4.300 4.100 1 5.900L12 16.900l-5.200 2.800 1-5.900L3.500 9.700l5.900-.800z',DAYS=12;
 const make=(tag,cls='',text='')=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e;};
 // More pictures of the same request that are still to come. Only the workbench knows of them.
 const toCome=step=>{const b=data.batch;return b&&step.pics.some(p=>b.ids.includes(p.j.id))?Math.max(0,b.total-b.ids.length):0;};
 const whyOf=j=>j.status==='failed'?j.error?.replace(/ComfyUI 在 \S+ 步驟(?:停止|失敗)。?/,'').trim()||(wasStopped(j)?'':'沒有回報原因。'):'';

 function create(box,{open}){
  const rows=new Map();let look='',nearby=null,shape=1,width=0,em=15,least=96,roomy=true; // least: how high the pictures of a row stand.
  // ---- the pictures of a row. They are asked for when it comes near, and nothing moves when they arrive.
  function near(node,go){node.arrive=go;nearby.observe(node);}
  function watch(){
   nearby?.disconnect();nearby=new IntersectionObserver(all=>{for(const {isIntersecting,target} of all)if(isIntersecting){nearby.unobserve(target);target.arrive?.();}else target.away=true;},{root:box,rootMargin:'400px 0px'});
  }
  const inSight=node=>{if(!node.isConnected)return false;const a=node.getBoundingClientRect(),b=box.getBoundingClientRect();return a.bottom>b.top-400&&a.top<b.bottom+400;};
  // Until it is calculated both stand whole. When somebody has scrolled on meanwhile, the row waits until it comes near again.
  async function found(node,j,a,b,go){const what=await noctqChange.seen(j,a,b,()=>inSight(node));if(what)go(what);else if(node.isConnected)near(node,()=>void found(node,j,a,b,go));}
  const frame=(w,h,cls='vwhole')=>{const s=make('span',cls);s.style.width=w+'px';s.style.height=h+'px';return s;};
  const show=(holder,img)=>{img.alt='';img.draggable=false;holder.querySelector('img')?.remove();holder.prepend(img);};
  const mark=(holder,places,w,h)=>holder.append(...noctqChange.linesOf(places,w,h).slice(0,3).map(([x,y,X,Y])=>{const u=make('u');Object.assign(u.style,{left:x+'px',top:y+'px',width:X-x+'px',height:Y-y+'px'});return u;}));
  // A square or an upright picture is narrow, and beside it there is room. Its row is higher, until the whole picture is about as large as a wide one. A low window keeps its low rows. shown: width to height.
  function highOf(node,shown){
   const wide=Math.min(least*16/9,width*.4),high=roomy?Math.round(Math.max(least,Math.min(least*1.5,wide*.75/Math.sqrt(shown)))):least;
   if(high>least)node.style.setProperty('--more',high-least+'px');return high;
  }
  // It lies on the picture, or beside a narrow one, where all of it can be read. So the row keeps its height.
  const note=(line,holder,kind)=>{const say=noctqChange.SAYS[kind];if(!say)return;const on=holder.offsetWidth>=say.length*em*.8+24;(on?holder:line).append(make('span','vkind'+(on?'':' beside'),say));};
  function onePicture(node,step){
   const {j}=step.pics[0],line=make('span','vpics'),mine=j.result?.size?j.result.size[0]/j.result.size[1]:shape,high=highOf(node,mine);
   line.style.height=high+'px';
   const both=Math.min(high*mine,(width-28)/2),before=j.reference_url&&!noctqChange.refined(j);
   const was=before?frame(both,both/mine):null,to=before?make('i','vto','›'):null,is=frame(before?both:Math.min(high*mine,width),before?both/mine:Math.min(high,width/mine));
   line.append(...[was,to,is].filter(Boolean));
   near(node,()=>{
    if(!j.result){if(was)void noctqChange.load(noctqChange.beforeOf(j)).then(a=>show(was,a),()=>{});return;}
    void Promise.allSettled([before?noctqChange.load(noctqChange.beforeOf(j)):null,noctqChange.load(noctqChange.afterOf(j))]).then(([a,b])=>{
     if(b.value)show(is,b.value);else is.classList.add('lost');if(a.value)show(was,a.value);if(!a.value||!b.value)return;
     void found(node,j,a.value,b.value,what=>{
      if(what.kind!=='places')return note(line,is,what.kind);
      // The cuts are as wide as the place asks for, so nothing of it is cut off: from .6 of the height to all the room there is.
      const {box:place}=noctqChange.together(what.places),w=Math.min(high*mine,width*.4),tall=noctqChange.around(place,.01),each=Math.max(high*.6,Math.min((width-w-10)/2,high*Math.max(tall.w,.17)*mine/tall.h));
      const two=make('span','vpair'),cuts=[make('canvas'),make('canvas')],q=noctqChange.around(place,each/high/mine);two.append(...cuts);
      is.style.width=w+'px';is.style.height=w/mine+'px';mark(is,what.places,w,w/mine);line.replaceChildren(two,is);
      noctqChange.sharpCut(cuts[0],a.value,n=>noctqChange.beforeOf(j,n),q,each,high);noctqChange.sharpCut(cuts[1],b.value,n=>noctqChange.afterOf(j,n),q,each,high);
     });
    });
   });
   if(!j.result)going(is,j);
   return line;
  }
  // One that is drawn right now shows how far it is, at the place where it will stand.
  function going(holder,j){holder.classList.add('vgoing');const say=make('span','vsay');holder.append(say);tell(holder,j);}
  function tell(holder,j){
   const src=j.status==='running'&&j.preview>0?'/api/preview/'+j.id+'?n='+j.preview:'';let img=holder.querySelector('img');
   if(src){if(!img){img=make('img');show(holder,img);}if(img.getAttribute('src')!==src)img.src=src;}
   const say=j.status==='running'?j.total&&j.step?j.step+' / '+j.total:'…':'等候',at=holder.querySelector('.vsay');if(at.textContent!==say)at.textContent=say;
  }
  // Several pictures of one request, the newest first as everywhere. All of them are cut to the same place, so that one look compares them. What is said of one stands below it, and nothing lies on it.
  function strip(node,step){
   const list=make('div','vstrip'),{pics}=step,first=pics.find(p=>p.j.result)??pics[0],size=first.j.result?.size,mine=Math.max(.56,Math.min(1.8,size?size[0]/size[1]:shape)),before=!!first.j.reference_url&&!noctqChange.refined(first.j);
   const cols=mine>1.2?3:width>=300?5:4,W=(width-8*(cols-1))/cols,H=W/mine;list.style.setProperty('--cols',cols);
   const cell=()=>{const c=make('span','vcell');c.style.height=H+'px';return c;};
   const was=before?make('span','vwas'):null,wasCell=was&&cell();if(was){was.append(wasCell,make('small','','之前'));list.append(was);}
   for(let i=toCome(step);i>0;i--){const e=make('span','vwas');const c=cell();c.classList.add('vgoing');c.append(make('span','vsay','等候'));e.append(c);list.append(e);} // The next one takes the last of these places.
   const cells=pics.map(({j,n,own})=>{
    const b=btn('',e=>{e.stopPropagation();open(j,b);},'vpic'),c=cell(),cap=make('small');b.dataset.id=j.id;b.dataset.batchFocus='view-'+j.id;
    if(j.starred)cap.append(star());cap.append(make('span','vn',String(n)));if(own)cap.append(' '+own);b.append(c,cap);
    b.setAttribute('aria-label','第 '+n+' 張'+(j.starred?'，已收藏':'')+(own?'，'+own:'')+(j.result?'':'，'+noPicture(j)));
    if(!j.result)going(c,j);list.append(b);return {j,c};
   });
   near(node,()=>{
    const drawn=cells.filter(x=>x.j.result);
    void Promise.allSettled([was?noctqChange.load(noctqChange.beforeOf(first.j)):null,...drawn.map(x=>noctqChange.load(noctqChange.afterOf(x.j)))]).then(([a,...rest])=>{
     if(a.value)show(wasCell,a.value);rest.forEach((r,i)=>{if(r.value)show(drawn[i].c,r.value);else drawn[i].c.classList.add('lost');});if(!a.value)return;
     const compare=async()=>{
      const all=[];
      for(const [i,x] of drawn.entries())if(rest[i].value){const what=await noctqChange.seen(x.j,a.value,rest[i].value,()=>inSight(node));if(!what)return void(node.isConnected&&near(node,compare));all.push({...x,img:rest[i].value,what});}
      if(all.some(x=>x.what.kind!=='places'&&x.what.kind!=='none'))return;
      const places=all.flatMap(x=>x.what.places);if(!places.length)return;
      const q=noctqChange.around(places.reduce((p,r)=>{const x=Math.min(p.x,r.x),y=Math.min(p.y,r.y);return {x,y,w:Math.max(p.x+p.w,r.x+r.w)-x,h:Math.max(p.y+p.h,r.y+r.h)-y};}),1);
      for(const [c,img,src] of [[wasCell,a.value,n=>noctqChange.beforeOf(first.j,n)],...all.map(x=>[x.c,x.img,n=>noctqChange.afterOf(x.j,n)])]){const sheet=make('canvas');c.querySelector('img')?.replaceWith(sheet);noctqChange.sharpCut(sheet,img,src,q,W,H);}
     };void compare();
    });
   });
   return list;
  }
  const star=()=>{const s=setIcon(make('span','vstar'),'',STARRED);s.removeAttribute('title');s.removeAttribute('aria-label');return s;};
  // ---- a row
  function row(step,next){
   const several=step.pics.length>1||!!toCome(step),{j,own}=step.pics[0],from=noctqChange.fromWords(step,next);
   const node=several&&!step.lost?make('div','vstep several'):btn('',()=>open(j,node),'vstep'+(step.lost?' lost':''));
   if(!several||step.lost){node.dataset.id=j.id;node.dataset.batchFocus='view-'+j.id;}
   node.dataset.all=step.pics.map(p=>p.j.id).join(' ');
   const head=make('span','vsaid'),says=make('b'),no=make('span','vno',noctqChange.numberOf(step.pics)),facts=make('span','vfacts');
   showRequest(says,j,step.words);
   if(!several&&j.starred)no.prepend(star());
   if(step.lost){
    const sign=setIcon(make('span','vsign'),'',wasStopped(j)?'M7 7h10v10H7z':'M12 5v8m0 5v.01');sign.removeAttribute('title');sign.removeAttribute('aria-label');
    const say=(several?step.pics.length+' 次都':'')+noPicture(j)+(step.why?'：'+step.why:'');node.append(sign,says,make('span','vwhy',say),no);
    node.setAttribute('aria-label','第 '+noctqChange.numberOf(step.pics)+' 張，'+say+'：'+step.words);return node;
   }
   if(from)facts.append(make('em','',from));
   if(step.again)facts.append(make('span','','和 '+step.again+' 同一句'));
   for(const f of step.facts)facts.append(make('span','',noctqChange.tight(noctqChange.factWords(f))));
   if(!several&&own)facts.append(make('span','',own));
   if(step.chance)facts.append(make('span','','各張只差種子'));
   if(!j.result)facts.append(make('span','vstate',stateOf(j)));
   const more=[j.reference2_url&&smallRef(j.reference2_url),...(j.helpers??[]).map(h=>h.thumb_url)].filter(Boolean);
   if(more.length){const f=make('span','vadded','加了 '+more.length+' 張圖');for(const src of more.slice(0,3)){const img=make('img');img.alt='';img.loading='lazy';img.src=src;f.append(img);}facts.append(f);}
   head.append(says,no);
   const words=make('span','vwords');words.append(head,facts);
   node.append(words,several?strip(node,step):onePicture(node,step));
   if(!several)node.setAttribute('aria-label','第 '+step.pics[0].n+' 張：'+step.words+[from,...step.facts.map(noctqChange.factWords),j.result?'':noPicture(j),j.starred?'已收藏':''].filter(Boolean).map(x=>'，'+x).join(''));
   return node;
  }
  const stateOf=j=>j.status==='running'?'正在畫':plainStage(j.stage)||'排隊中';
  // The photo that everything began with.
  function photo(j){
   const node=btn('',()=>open(ownPhotoOf(j),node),'vstep'),high=highOf(node,shape),line=make('span','vpics'),is=frame(high*Math.min(1.6,shape),high),head=make('span','vsaid');line.style.height=high+'px';line.append(is);head.append(make('b','','你的照片'));node.append(head,line);node.dataset.own='1';
   near(node,()=>void noctqChange.load(noctqChange.beforeOf(j)).then(a=>{const shape=a.naturalWidth/a.naturalHeight,w=Math.min(high*shape,width*.6);is.style.width=w+'px';is.style.height=w/shape+'px';show(is,a);},()=>is.classList.add('lost')));return node;
  }
  const dayOf=j=>new Date(j.created).toLocaleDateString('zh-TW',{month:'long',day:'numeric'});
  // steps: as stepsIn() gives them. own: the oldest change of a photo that somebody added, or null. missing: so many older ones did not come, again: asks for them once more.
  function draw(steps,{own:base=null,now='',loading=false,missing=0,again=null}={}){
   if(!box.clientWidth)return; // It is not on the page, so there is nothing to measure.
   const style=getComputedStyle(box);const room=box.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight),cols=style.gridTemplateColumns.split(' ').length;
   const size=steps.flatMap(s=>s.pics).find(p=>p.j.result?.size)?.j.result.size,to=[cols>1?(room-parseFloat(style.columnGap)*(cols-1))/cols:room,parseFloat(style.fontSize),WIDE.matches?84:96,size?size[0]/size[1]:1,innerHeight>=560];
   const laid=JSON.stringify(to);if(laid!==look||!nearby){look=laid;[width,em,least,shape,roomy]=to;rows.clear();box.replaceChildren();watch();}
   const keep=new Map(),nodes=[],days=steps.length>DAYS;let day='';
   for(const [i,s] of steps.entries()){
    const next=steps.slice(i+1).find(x=>!x.lost)??(base?'own':null);
    if(days&&dayOf(s.pics[0].j)!==day){day=dayOf(s.pics[0].j);const key='day '+day+(keep.has('day '+day)?i:'');const e=rows.get(key)??{node:make('h3','vday',day)};keep.set(key,e);nodes.push(e.node);}
    // The oldest picture names the row, so another one of the same request joins it.
    const key=s.pics.at(-1).j.id,state=JSON.stringify([s.words,s.why,s.facts,s.again,noctqChange.fromWords(s,next),toCome(s),s.chance,s.pics.map(({j,n,own})=>[j.id,n,j.starred,j.status,!!j.result,j.missing,own,missedPoints(j)])]);
    const old=rows.get(key),entry=old?.state===state?old:{state,node:row(s,next)};keep.set(key,entry);nodes.push(entry.node);
    if(entry===old&&s.pics.some(p=>!p.j.result))for(const {j} of s.pics)if(!j.result&&!s.lost){const at=s.pics.length>1||toCome(s)?entry.node.querySelector('[data-id="'+j.id+'"]'):entry.node,holder=at?.querySelector('.vgoing');if(holder)tell(holder,j);const say=entry.node.querySelector('.vstate');if(say&&say.textContent!==stateOf(j))say.textContent=stateOf(j);}
   }
   if(base){const key='own '+base.id,e=rows.get(key)??{node:photo(base)};keep.set(key,e);nodes.push(e.node);}
   if(loading){const e=rows.get('loading')??{node:make('p','quiet','正在載入更早的…')};keep.set('loading',e);nodes.push(e.node);}
   if(missing){const key='missing '+missing,e=rows.get(key)??{node:lacksOlder(missing,again)};keep.set(key,e);nodes.push(e.node);}
   const stay=new Set(nodes),change=()=>{
    for(const n of [...box.children])if(!stay.has(n))n.remove();nodes.forEach((n,i)=>{if(box.children[i]!==n)box.insertBefore(n,box.children[i]??null);});
   };
   if(rows.size)holdPlace(box,[...box.children].filter(n=>stay.has(n)),change);else change();
   rows.clear();for(const [k,v] of keep)rows.set(k,v);
   here(now);
  }
  // Which one is looked at. '' is the photo that everything began with. sight: bring its row there.
  function here(id,sight=''){
   for(const n of box.querySelectorAll('[aria-current]'))if(n.dataset.id!==id){n.removeAttribute('aria-current');n.closest('.vstep').classList.remove('now');}
   const at=id?box.querySelector('[data-id="'+id+'"]')??box.querySelector('[data-all~="'+id+'"]'):box.querySelector('[data-own]');if(!at)return null;at.setAttribute('aria-current','true');const step=at.closest('.vstep');step.classList.add('now');
   if(sight)step.scrollIntoView({block:sight});return at;
  }
  function end(){nearby?.disconnect();nearby=null;rows.clear();look='';box.replaceChildren();}
  // Up and down go from one thing to press to the next.
  box.addEventListener('keydown',e=>{
   if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||box.closest('#imagePreview')||!e.target.matches?.('.vstep,.vpic'))return;
   const all=[...box.querySelectorAll('button.vstep,.vpic')],at=all.indexOf(e.target),to={ArrowDown:at+1,ArrowRight:at+1,ArrowUp:at-1,ArrowLeft:at-1,Home:0,End:all.length-1}[e.key];if(to===undefined)return;
   e.preventDefault();const next=all[Math.max(0,Math.min(all.length-1,to))];next.focus({preventScroll:true});next.closest('.vstep').scrollIntoView({block:'nearest'});
  });
  return {draw,here,end,whyOf};
 }
 // The photo as the large picture shows it. It has no number, and stands behind the oldest change.
 const ownPhotoOf=j=>({title:'你的照片',result:{url:j.reference_url},created:j.created});
 function lacksOlder(n,again){const p=make('p','quiet vmissing','較早的 '+n+' 張沒有載入。');if(again)p.append(btn('再載入一次',again,'text-action'));return p;}
 return Object.freeze({create,whyOf,ownPhotoOf,lacksOlder,wide:WIDE});
})();
