// The other pictures: the wall below the newest one, or one row while there are only a few. One place for a group, and one tab stop. Arrows move inside it.
const WALL_LEAST=6,reel=el('reel'),tiles=new Map();
const SEEK='M10.500 4.500a6 6 0 1 0 0 12 6 6 0 1 0 0-12M15 15l5 5',FOLDER='M4 6h5l2 2.500h9V18.500H4z',reelStands=()=>el('desktop').classList.contains('wall'); // The page scrolls there, so a finger spreads a group sideways.
reel.onkeydown=e=>{
 const all=[...reel.querySelectorAll('.tile')],at=all.indexOf(document.activeElement);
 if(at>=0&&e.key==='Delete'&&!e.repeat){e.preventDefault();const drop=all[at].parentElement.querySelector('.tile-drop');if(!drop.hidden)drop.click();return;}
 if(at>=0&&!reelStands()&&e.key==='ArrowUp'&&all[at].parentElement.classList.contains('stacked')){e.preventDefault();window.noctqGroup.open(all[at],{focus:true});return;}
 const step=reelStands()&&/^Arrow/.test(e.key)?noctqWall.beside(at,e.key):{ArrowDown:at+1,ArrowRight:at+1,ArrowUp:at-1,ArrowLeft:at-1}[e.key],to={Home:0,End:all.length-1}[e.key]??step;
 if(at<0||to===undefined||e.ctrlKey||e.altKey||e.metaKey)return;
 e.preventDefault();const next=all[Math.max(0,Math.min(all.length-1,to))];next.focus();next.scrollIntoView({block:'nearest',inline:'nearest'});
};
// Why there is no picture, in a word. The drawing of it stands on the picture it was to be made from.
// BEGIN PURE
const noPicture=j=>j.missing?'原檔不在':j.result?'':j.status==='failed'?wasStopped(j)?'已停止':'沒畫成':j.status==='running'?'處理中':'排隊中';
// END PURE
function lacking(j){
 const parts=[],word=noPicture(j),base=j.reference_thumb_url||j.reference_url;
 if(base){const x=document.createElement('img');x.alt='';x.draggable=false;x.className='was';setThumb(x,base,j.reference_url);parts.push(x);}
 const said=document.createElement('span'),name=document.createElement('small');said.className='lack';
 setIcon(said,'',{已停止:'M7 7h10v10H7z',沒畫成:'M12 5v8m0 5v.01',原檔不在:'M12 5v8m0 5v.01',排隊中:'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18'}[word]??'M12 3a9 9 0 1 0 9 9');
 said.removeAttribute('aria-label');said.removeAttribute('title');name.textContent=word;said.append(name);parts.push(said);
 return parts;
}
// Brings one of a row into the middle of it. The page itself stays where it is, which scrollIntoView() does not promise.
function bringAside(row,one){if(!one?.isConnected||row.hidden)return;const a=row.getBoundingClientRect(),b=one.getBoundingClientRect();row.scrollLeft+=b.left+b.width/2-a.left-a.width/2;}
// What did not come out has no place on the wall. A word above the pictures leads there until it was read. Later it is found with the failed ones, under the three lines.
const failures=(()=>{
 const KEY='noctq.readFailed',DAY=864e5;let read=[];try{read=JSON.parse(localStorage.getItem(KEY))??[];}catch{}if(!Array.isArray(read))read=[];
 const unread=()=>data.jobs.filter(j=>j.status==='failed'&&!wasStopped(j)&&!j.archived_at&&Date.now()-Date.parse(j.created)<DAY&&!read.includes(j.id));
 return {unread,has:id=>read.includes(id),read(...jobs){const news=jobs.filter(j=>j.status==='failed'&&!read.includes(j.id)).map(j=>j.id);if(!news.length)return;read=[...news,...read].slice(0,200);try{localStorage.setItem(KEY,JSON.stringify(read));}catch{}}};
})();
let shelfKey='';
function renderShelf(){
 const row=el('folderRow'),list=data.folders??[],all=reelStands(),lost=all?failures.unread():[],key=JSON.stringify([all,lost.map(j=>j.id),list.map(f=>[f.id,f.name])]);if(key===shelfKey)return;shelfKey=key;
 const shelf=(word,title,path,go)=>{const b=named(btn('',go,'shelf'),title,path,''),name=document.createElement('span');b.append(nameEnds(name,word));return b;};
 const bad=lost.length?[shelf('沒畫成 '+lost.length,lost.length>1?'看這 '+lost.length+' 筆沒畫成的':'看為什麼沒畫成','M12 8v5M12 16.200v.1M3.500 12a8.500 8.500 0 1 0 17 0 8.500 8.500 0 1 0-17 0',()=>lost.length>1?el('wayFailed').click():studio.show(lost[0]))]:[];bad[0]?.classList.add('lost');
 row.hidden=!list.length&&!bad.length;row.replaceChildren(...bad,...(all&&list.length?[shelf('圖庫','打開圖庫，可以搜尋',SEEK,()=>studio.browse())]:[]),...list.map(f=>shelf(f.name,'打開資料夾「'+f.name+'」',FOLDER,()=>noctqFolders.show(f.id))));
}
el('folderRow').addEventListener('wheel',e=>{const row=el('folderRow');if(!e.shiftKey&&!e.deltaX&&row.scrollWidth>row.clientWidth){const was=row.scrollLeft;row.scrollLeft+=e.deltaY;if(row.scrollLeft!==was)e.preventDefault();}},{passive:false});
function renderReel(){
 if(studio?.home()){el('desktop').classList.remove('few');return noctqHome.draw();} // The wall stays as it is for the way back.
 renderShelf();
 const page=el('desktop'),onWall=reelStands(),now=data.jobs.find(j=>j.id===data.active),seen=data.jobs.find(j=>j.id===studio?.current()&&!j.folder),shown=seen&&familyOf(seen),first=now&&familyOf(now);
 // While there are only a few, one that did not come out stands among them. On the wall failures say it.
 const drawn=f=>!!f.shown.result||f.id===first,all=families(data.jobs.filter(j=>j===now||(j.result||j.status==='failed'&&!onWall)&&!j.missing&&!j.archived_at&&!j.folder),data.families??{}).filter((f,i)=>drawn(f)||i<16),many=all.filter(drawn).length;
 page.classList.toggle('few',!onWall&&many<WALL_LEAST);
 if(!onWall&&many>=WALL_LEAST){reel.hidden=true;el('reelMore').hidden=true;return;} // Nobody sees them now. They stay as they are for the way back.
 const list=onWall?all.filter(f=>f.id!==shown):[...all.filter(f=>f.id===first),...all.filter(f=>f.id!==first)];
 const beside=!onWall&&seen?seriesOf(seen)?.jobs??[]:[]; // They stand in a row below their sentence already.
 reel.hidden=!list.length||!onWall&&list.every(f=>f.id===shown||beside.some(x=>x.id===f.shown.id));
 const top=page.scrollTop,held=onWall&&top>80?[...tiles.values()].map(t=>t.parentElement).filter(s=>s.isConnected&&s.offsetTop+reel.offsetTop>=top).sort((a,b)=>a.offsetTop-b.offsetTop)[0]:null,was=held?.offsetTop;
 for(const [id,tile] of tiles)if(!list.some(f=>f.id===id)){tile.parentElement.remove();tiles.delete(id);}
 list.forEach((f,i)=>{
  // A group that is drawn on keeps its newest finished picture as the cover, and the progress lies on it.
  const j=f.shown,run=f.id===first&&!now.result?now:null;let tile=tiles.get(f.id);
  if(!tile){
   tile=document.createElement('button');tile.type='button';tile.onclick=()=>{const k=data.jobs.find(x=>x.id===tile.dataset.job);if(!k)return;studio.open(k,tile);if(k.status==='failed')studio.info(true);};tiles.set(f.id,tile);
   const slot=document.createElement('div');slot.className='tile-slot';slot.dataset.family=f.id;
   const count=btn('',e=>window.noctqGroup.press(tile,e),'tile-count');
   const drop=btn('',e=>{if(samePress(e))return;const place=[...reel.children].indexOf(slot);void trashFamily(f.id,drop,()=>{const left=[...reel.querySelectorAll('.tile')];return left[Math.min(place,left.length-1)];});},'tile-drop');
   setIcon(drop,'移到垃圾桶','M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5');drop.tabIndex=-1;slot.append(tile,count,drop);
  }
  const slot=tile.parentElement,[,count,drop]=slot.children,many=f.size>1;if(reel.children[i]!==slot)reel.insertBefore(slot,reel.children[i]??null);
  slot.classList.toggle('stacked',many);if(many)window.noctqGroup?.wire(tile);
  drop.hidden=!!run||!eligible(j);tile.dataset.job=run?.id??j.id;
  const none=run?'':noPicture(j),part=run?.total>0?run.step/run.total:0,cls='tile'+(run?' running':'')+(run&&j.result?' over':'')+(none?' lacks':'')+(needsLook(j)?' warned':'')+(onWall&&noctqWall.fresh(j)?' fresh':''),key=[cls,none,tile.dataset.job,j.id,f.size,onWall].join();
  if(tile.key!==key){
   tile.key=key;tile.className=cls;tile.replaceChildren();
   if(j.result){const x=document.createElement('img');x.alt='';x.draggable=false;setThumb(x,j.result.thumb_url&&onWall?j.result.thumb_url+'?w=640':j.result.thumb_url,j.result.url);showClear(x,j.result);tile.append(x);}
   if(run)tile.append(document.createElement('span'));else if(none)tile.append(...lacking(j));
   const words=asked(run??j).replace(/\s+/g,' ').slice(0,80);tile.title=many?'':words;tile.setAttribute('aria-label',(run?'處理中：':none?none+'：':'')+(cls.includes(' fresh')?'新的：':'')+words+(many?'（這組 '+f.size+' 張）':''));
   count.hidden=!many;count.textContent=f.size;count.setAttribute('aria-label','看這組最近幾張，共 '+f.size+' 張');
   drop.title=many?allToTrash(f.size):'移到垃圾桶';drop.setAttribute('aria-label',drop.title+'：'+words.slice(0,20));
  }
  if(run){tile.style.setProperty('--done',part);const far=part?Math.round(part*100)+'%':'…';if(tile.lastChild.textContent!==far)tile.lastChild.textContent=far;}
  if(shown===f.id)tile.setAttribute('aria-current','true');else tile.removeAttribute('aria-current');
 });
 const stop=list.some(f=>f.id===shown)?shown:[...tiles].find(x=>x[1]===document.activeElement)?.[0]??list[0]?.id;for(const [id,tile] of tiles){tile.tabIndex=id===stop?0:-1;tile.nextElementSibling.tabIndex=tile.tabIndex;}
 const slotsNow=list.map(f=>tiles.get(f.id).parentElement),older=wallGoesOn();
 el('reelMore').hidden=!onWall||!older;el('reelMore').disabled=olderBusy;el('reelMore').textContent=olderBusy?'載入中…':'較早的圖';
 if(onWall)noctqWall.lay(slotsNow,list.map(f=>f.shown),seen,older);else noctqWall.forget(slotsNow);
 if(held?.isConnected&&held.offsetTop!==was)page.scrollTop+=held.offsetTop-was; // What is looked at stays where it is when a new picture comes in above it.
}
// Older pictures come by themselves before the end of the wall is reached.
const wallGoesOn=()=>data.has_more===true&&!(past.jobs.query===''&&past.jobs.left===false);
function wallAsks(){const page=el('desktop');if(reelStands()&&wallGoesOn()&&!olderBusy&&!pollingError&&page.scrollHeight-page.scrollTop-page.clientHeight<innerHeight)void loadOlder({plain:true});}
el('reelMore').onclick=()=>void loadOlder({plain:true});
