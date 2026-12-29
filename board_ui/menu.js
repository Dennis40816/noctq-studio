'use strict';
/* One menu for everything that has one: a picture, a style, a folder, a conversation, a video. It looks the same everywhere.
   It opens under the right button, under a finger that rests, with Shift+F10 or the menu key, and at a button with three dots.
   Used by the main page and by /video, so it knows no name of either. Read before both of them.

   Under a finger a long list is a sheet of signs at the lower edge. In a low window of a computer it stands in two columns, still beside the pointer. What it offers is the same.

   An entry can also be {says, of: [[name, what it does]], can}: a few short choices beside each other, such as the shapes for 延伸到.
   A menu is {label, at, groups, id, beside}. beside: it stands at the left of its button, and not below it. groups: [[[name, sign, what it does, may it be pressed, words, picture]]]. An entry that is null is left out, and so is an empty group. One that does nothing (null) only tells.
   The dangerous entry is the last, in a group of its own. words: what it asks first; only a second press does it. picture: it is shown in place of the sign. */
const noctqMenu=(()=>{
 const EDGE=8,HOLD=450,MOVED=10,FEW=8,DOTS='M5.500 12h.01M12 12h.01M18.500 12h.01';
 const things=new WeakMap(),seekers=[];
 let menu=null,from=null,place=null,spot=null,knob=null,by='',lifts=false,opened=0,back=null; // by: 'mouse', 'pen' or 'touch' for the last press, '' for a key. lifts: the finger that opened it is still down. back: what hears the way back of a phone.
 // Where a thing stood when the finger came down or the menu opened. A scroll is told only with the next frame, so one from before says that something moved, while it lies where the finger found it.
 const spotOf=n=>{const r=n.getBoundingClientRect();return {n,x:r.x,y:r.y};},left=s=>{const r=s.n.getBoundingClientRect();return Math.abs(r.x-s.x)>1||Math.abs(r.y-s.y)>1;};
 const byHand=()=>by==='touch',coarse=matchMedia('(pointer:coarse)'),isSheet=()=>!!menu?.classList.contains('as-sheet');

 const signed=d=>{
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');path.setAttribute('d',d);
  for(const [name,is] of Object.entries({fill:'none',stroke:'currentColor','stroke-width':'2','stroke-linecap':'round','stroke-linejoin':'round'}))svg.setAttribute(name,is);
  svg.append(path);return svg;
 };
 // A name that needs two lines goes on with one of these, and a number stays with what it counts. A browser breaks Chinese after every letter, and the one of a phone has no list of Chinese words to ask.
 // BEGIN PURE
 const PIECES=/((?:移到|到?資料夾|垃圾桶|提示詞|加入對話|對照|圖片|畫風|輸入框|整組|一次|一張|很像的|那句|改這張|和後來|改的|做一個|自己的|會留下|最新一版|就永久|(?:第 |這 )?\d+ [張筆])，?)/;
 const piecesOf=name=>name.split(PIECES).filter(Boolean);
 // END PURE
 function write(node,name){
  node.replaceChildren();
  for(const piece of piecesOf(name)){
   if(node.firstChild)node.append(document.createElement('wbr'));
   if(!/\d [張筆]/.test(piece)){node.append(piece);continue;}
   const held=document.createElement('span');held.textContent=piece;node.append(held);
  }
 }
 // What stands under a press, or null. The nearest thing counts.
 function about(t){
  for(let n=t instanceof Element?t:null;n;n=n.parentElement)if(things.has(n)){const made=things.get(n)();return made?{at:n,...made}:null;}
  for(const seek of seekers){const made=t instanceof Element&&seek(t,by);if(made)return made;}
  return null;
 }
 const writes=n=>n?.matches?.('textarea,[contenteditable],input:not([type=radio],[type=checkbox],[type=range],[type=file])');
 function close(home=false){
  const m=menu,ear=back;if(!m)return;menu=knob=back=null;ear?.destroy();m.remove();
  if(home&&from?.isConnected&&!(byHand()&&writes(from)))from.focus({preventScroll:true}); // No keyboard comes back by itself.
 }
 // A short list stands at its button when it has room there. A sheet is for a finger only: at the lower edge a sign would lie under the pointer of a mouse, and a second click would press it.
 function shape(){
  const at=menu.scrollTop,{classList:is}=menu;is.remove('as-sheet','in-five','in-two');
  const tall=menu.scrollHeight>menu.clientHeight+1,on=coarse.matches&&place.x===undefined&&(tall||menu.querySelectorAll('.menu-row').length>FEW);
  is.toggle('as-sheet',on);menu.toggleAttribute('data-pulls',on);
  if(on){ // Five signs in a row, unless that breaks a name which stands in one line among four.
   const lines=()=>[...menu.querySelectorAll('.menu-row>span')].map(s=>s.offsetHeight).join(),four=lines();is.add('in-five');if(lines()!==four)is.remove('in-five');
  }else if(tall){is.add('in-two');const w=menu.offsetWidth;if(place.x!==undefined&&place.x+w+EDGE>innerWidth&&place.x-w<EDGE)is.remove('in-two');} // Two columns stand beside the pointer, or there is one.
  menu.scrollTop=at;
 }
 function lay(){
  if(isSheet()){menu.style.left=menu.style.top='';return;}
  const r=menu.getBoundingClientRect(),inside=(v,size,room)=>Math.max(EDGE,Math.min(v,room-size-EDGE));
  if(place.x!==undefined){
   menu.style.left=Math.max(EDGE,place.x+r.width+EDGE>innerWidth?place.x-r.width:place.x)+'px';menu.style.top=inside(place.y,r.height,innerHeight)+'px';return;
  }
  // At a button or under a finger: below the thing, or above it, or at a side of it, and never on it when there is another place.
  const a=place.at.getBoundingClientRect(),below=a.bottom+EDGE,above=a.top-EDGE-r.height,left=a.left-EDGE-r.width,right=a.right+EDGE,full=below+r.height+EDGE>innerHeight&&above<EDGE;
  const side=left>=EDGE&&(place.beside||full)?left:full&&right+r.width+EDGE<=innerWidth?right:null;
  if(side!==null){menu.style.left=side+'px';menu.style.top=inside(a.top,r.height,innerHeight)+'px';return;}
  menu.style.left=inside(a.left+a.width/2>innerWidth/2?a.right-r.width:a.left,r.width,innerWidth)+'px';
  menu.style.top=(below+r.height+EDGE<=innerHeight?below:above>=EDGE?above:inside(below,r.height,innerHeight))+'px';
 }
 function choices({says,of,can=true}){
  const box=document.createElement('div'),told=document.createElement('span');box.className='menu-choices';box.setAttribute('role','group');box.setAttribute('aria-label',says);told.textContent=says;box.append(told);
  for(const [name,run] of of){
   const b=document.createElement('button'),word=document.createElement('span');b.type='button';b.className='menu-row';b.disabled=!can;b.setAttribute('role','menuitem');b.setAttribute('aria-label',says+' '+name);word.textContent=name;b.append(word);
   b.onclick=()=>{close(true);run();};box.append(b);
  }
  return box;
 }
 // e: the press of the mouse, whose place it takes. Without one it stands at the thing.
 function show(e,{label,groups,at,id='',beside=false}){
  close();const focused=document.activeElement;
  const node=document.createElement('div');node.id=id;node.className='context-menu';node.setAttribute('role','menu');node.setAttribute('aria-label',label);
  for(const group of typeof groups==='function'?groups():groups){
   const list=group.filter(Boolean);if(!list.length)continue;
   if(node.children.length)node.append(document.createElement('hr'));
   for(const item of list){
    if(item.of){node.append(choices(item));continue;}const [name,path,run,can=true,words='',picture='']=item;
    const b=document.createElement('button'),says=document.createElement('span'),sign=picture?document.createElement('img'):signed(path);if(picture){sign.alt='';sign.src=picture;}b.type='button';b.className='menu-row';b.setAttribute('role','menuitem');b.disabled=!can||!run;b.classList.toggle('only-tells',!run);write(says,name);b.append(sign,says);
    let asked=0; // The second half of a quick double press is no answer to what the first one asked.
    b.onclick=()=>{if(words&&!asked){asked=performance.now();b.classList.add('sure');write(says,words);lay();return;}if(words&&performance.now()-asked<HOLD)return;close(true);run();};
    node.append(b);
   }
  }
  if(!node.children.length)return;
  node.addEventListener('pointerdown',e=>e.stopPropagation()); // What stands behind it does not take the press for one beside itself, and stays open.
  menu=node;spot=spotOf(at);from=focused&&focused!==document.body?focused:at;place=e&&(e.clientX||e.clientY)?{x:e.clientX,y:e.clientY}:{at,beside};opened=performance.now();
  // A window makes everything outside it deaf, so the menu goes into the one that the thing stands in. Which of two open windows is on top cannot be told from their order in the page.
  (at.closest?.('dialog[open]')??document.body).append(node);
  window.noctqPulls?.(node,()=>menu===node&&isSheet(),()=>close(true)); // A pull downwards closes the sheet, see windows.js.
  if(coarse.matches&&window.CloseWatcher){const ear=back=new CloseWatcher();ear.onclose=()=>{if(back===ear){back=null;close(true);}};}
  shape();lay();node.querySelector('.menu-row:not(:disabled)')?.focus({preventScroll:true});
 }

 // The menu of a button. A second press on it closes the menu, and opens no new one.
 function press(button,made){button.focus({preventScroll:true});if(made){show(null,{at:button,...made});knob=button;}}

 // ---- the finger that rests. One that moves scrolls, and the lift of the one that opened the menu presses nothing.
 let timer=0,start=null,swallow=false;
 const forget=()=>{clearTimeout(timer);start=null;};
 document.addEventListener('pointerdown',e=>{
  by=e.pointerType;forget();swallow=lifts=false;
  const lies=menu&&isSheet(),r=lies&&performance.now()-opened<HOLD&&knob?.getBoundingClientRect(),twice=r&&e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom; // The sheet may lie on its button. The second of two quick presses is still one on the button.
  if(menu&&(twice||!menu.contains(e.target))){swallow=!!knob?.contains(e.target);close();if(byHand()||lies){swallow=true;e.stopImmediatePropagation();return;}} // The first tap beside it only closes it, and the menu behind it stays.
  if(!byHand()||!e.isPrimary||menu)return;
  const t=e.target;start={x:e.clientX,y:e.clientY,t,spot:spotOf(t)};
  timer=setTimeout(()=>{
   start=null;const what=t.isConnected&&about(t);if(!what)return;
   swallow=lifts=true;navigator.vibrate?.(12);show(null,what);
  },HOLD);
 },true);
 document.addEventListener('pointermove',e=>{if(start&&(!e.isPrimary||Math.hypot(e.clientX-start.x,e.clientY-start.y)>MOVED))forget();},true);
 for(const kind of ['pointerup','pointercancel'])document.addEventListener(kind,()=>{forget();lifts=false;},true);
 document.addEventListener('touchmove',e=>{if(lifts)e.stopImmediatePropagation();},{capture:true,passive:true}); // It does not pull the page behind the menu shut.
 document.addEventListener('click',e=>{if(!swallow||!e.detail)return;swallow=false;e.preventDefault();e.stopImmediatePropagation();},true);

 // ---- the right button, and the key for it. With Shift the browser shows its own menu, and words that are marked keep it as well.
 document.addEventListener('contextmenu',e=>{
  const finger=e.pointerType==='touch'||!e.pointerType&&byHand();
  if(menu?.contains(e.target)||finger&&menu){e.preventDefault();return;}
  if(finger){if(about(e.target))e.preventDefault();return;} // The browser means the same rest of the finger.
  close();if(e.defaultPrevented||e.shiftKey||!getSelection().isCollapsed)return;
  const what=about(e.target);if(!what)return;
  e.preventDefault();show(by===''?null:e,what);
 });
 document.addEventListener('wheel',e=>{forget();if(menu&&!lifts&&!menu.contains(e.target))close();},{capture:true,passive:true});
 // Only when the thing itself moved away under the menu. A text box that loses the focus also scrolls, and so does an answer that is being written.
 // The page may still run out from a wheel that was turned before. The menu stays then, and goes along with its button.
 document.addEventListener('scroll',e=>{
  const moves=s=>s&&e.target.contains(s.n)&&left(s);if(start&&moves(start.spot))forget();
  if(!menu||lifts||!moves(spot))return;
  if(performance.now()-opened<HOLD){spot=spotOf(spot.n);lay();}else close();
 },{capture:true,passive:true});
 for(const kind of ['blur','popstate'])addEventListener(kind,()=>close());
 // The keyboard of a phone goes when the menu comes, and the page grows. The menu stays and takes its new place.
 const fresh=()=>{if(menu)if(byHand()||performance.now()-opened<HOLD){shape();lay();}else close();};addEventListener('resize',fresh);coarse.addEventListener('change',fresh);
 // In the sheet and in two columns the arrows go to the neighbour on that side.
 function neighbour(rows,key){
  const b=document.activeElement,n=rows.indexOf(b),by={ArrowLeft:-1,ArrowRight:1}[key];if(by)return n+by;
  const box=e=>e.getBoundingClientRect(),r=box(b),down=key==='ArrowDown',far=e=>{const s=box(e);return Math.abs(s.top-r.top)*9+Math.abs(s.left-r.left);};
  const next=n<0?[]:rows.filter(e=>down?box(e).top>r.top+1:box(e).top<r.top-1).sort((a,c)=>far(a)-far(c));return next.length?rows.indexOf(next[0]):down?0:-1;
 }
 document.addEventListener('keydown',e=>{
  if(!menu){by='';return;}
  const rows=[...menu.querySelectorAll('.menu-row:not(:disabled)')],at=rows.indexOf(document.activeElement),to={ArrowDown:at+1,ArrowUp:at-1,Home:0,End:-1}[e.key],walks=menu.matches('.as-sheet,.in-two')&&e.key.startsWith('Arrow');
  if(e.key==='Escape'||e.key==='Tab')close(true);else if(walks)rows.at(neighbour(rows,e.key)%rows.length)?.focus();else if(to!==undefined)rows.at(to%rows.length)?.focus();else if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
  e.preventDefault();e.stopImmediatePropagation();
 },true);
 // A window that closes takes the menu along.
 document.addEventListener('close',e=>{if(menu&&!e.target.open&&e.target.contains?.(menu))close();},true); // It is told a moment later, and the window may be open again.

 // ---- a name is asked in a small window, #nameDialog of the page. save(name) tells what is wrong with it, or nothing.
 const node=id=>document.getElementById(id);
 function name({title,name:was,save}){
  const dialog=node('nameDialog'),field=node('nameField'),wrong=node('nameWrong'),keep=node('nameSave');
  node('nameTitle').textContent=title;field.value=was;wrong.hidden=true;keep.disabled=false;field.oninput=()=>{wrong.hidden=true;};node('nameClose').onclick=()=>dialog.close();
  node('nameForm').onsubmit=async e=>{
   e.preventDefault();const to=field.value.trim().replace(/\s+/g,' ');if(!to){field.focus();return;}
   if(to===was)return dialog.close();
   keep.disabled=true;const bad=await save(to);keep.disabled=false;if(!bad)return dialog.close();
   wrong.textContent=bad;wrong.hidden=false;
  };
  dialog.showModal();if(matchMedia('(pointer:coarse)').matches)keep.focus({preventScroll:true});else field.select();
 }

 return Object.freeze({
  show,close,name,DOTS,
  // make(): the menu of this node, or null when it has none now.
  of:(node,make)=>{things.set(node,make);node.classList.add('has-menu');return node;},
  // seek(what is under the press, 'touch', 'mouse' or ''): for things that are not nodes of their own.
  seek:find=>void seekers.push(find),
  // A button with three dots. It opens the menu that make() tells, and a second press closes it.
  dots(button,make){
   if(!button.firstElementChild)button.append(signed(DOTS));
   button.setAttribute('aria-haspopup','menu');button.addEventListener('click',()=>press(button,make()));return button;
  },
  press,
 });
})();
