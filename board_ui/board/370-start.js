studio=createStudio();
// Whatever takes somebody to the box shows the box first.
// On a phone nothing but caret() asks for it, and only while somebody writes.
{const focus=prompt.focus.bind(prompt);prompt.focus=options=>{studio.make(true);focus(options);};}
// The way back of a phone closes what lies over the page, one after the other. A dialog has this from the browser.
function backCloses(node,isOpen,close){
 let watch=null;
 const look=()=>{
  if(isOpen()&&!watch&&finger.matches&&window.CloseWatcher){const mine=watch=new CloseWatcher();mine.onclose=()=>{if(watch!==mine)return;watch=null;if(isOpen())close();};}
  else if(!isOpen()&&watch){const old=watch;watch=null;old.destroy();}
 };
 new MutationObserver(look).observe(node,{attributes:true,attributeFilter:['hidden','open','class','data-to']});
}
backCloses(el('toWall'),()=>studio.inSet()>0,()=>studio.stepBack()); // One picture of a series: the others come first, as with a pull.
for(const [panel,button] of [['history','historyClose'],['info','infoClose'],['styleAnswer','dismissStyle'],['talk','talkClose']])backCloses(el(panel),()=>!el(panel).hidden,()=>el(button).click());
// A page of the settings covers the row that opened it, so it has a way back of its own.
for(const id of ['artMenu','writeMenu','exampleMenu']){const p=el(id),b=btn('',()=>{p.open=false;p.querySelector('summary').focus({preventScroll:true});},'ghost sheet-back');setIcon(b,'回到設定','M15 5l-7 7 7 7');p.querySelector('.sheet .with-tip').prepend(b);}
for(const p of pops)backCloses(p,()=>p.open,()=>{p.open=false;});
backCloses(el('samples'),()=>!el('samples').hidden,()=>noctqHome.samples(false));
backCloses(el('backToLook'),()=>!el('backToLook').hidden,()=>el('backToLook').click());
backCloses(el('moreBox'),()=>!el('moreBox').hidden,()=>openMore(false));backCloses(el('setBox'),()=>!el('setBox').hidden&&(studio.making()||studio.home()),()=>openSet(false));
backCloses(about.box,()=>about.isOpen(),()=>about.close());
backCloses(el('wideBar'),()=>!el('wideBar').hidden,()=>el('wideDone').click());
// What a new load of the page does not keep, in words. Empty when nothing gets lost.
const lostByLoading=()=>reading||assisting?'進行中的分析會中斷':styleText?'分析結果不會留著':draftBox.unsafe()||noctqApart.unsafe()?'加入的圖要再選一次':window.noctqUnapplied?.()?'沒套用的選區不會留著':'';
function loadAgain(){
 save();
 noctqHome.keep();
 location.reload();
}
// After an update, or with another model, a page that stayed open knows nothing of it. It says so when it hears of it, and each time somebody comes back to it.
let outdated=false;
function tellOutdated(){
 if(!outdated||document.hidden)return;const lost=lostByLoading();
 toast('工作台更新過了，重新載入才看得到新功能和新模型。'+(lost?lost+'。':''),loadAgain,'重新載入');
}
document.addEventListener('visibilitychange',tellOutdated);
// A pull from the top goes one step back, as it closes everything that lies over the page, see windows.js. Home is the ground, so there it loads the page again. An enlarged picture keeps the finger.
{
 const sign=el('pullSign'),icon=sign.firstElementChild,words=sign.lastElementChild,FULL=64;let from=null,far=0,busy=false;
 const atTop=node=>{for(let n=node;n&&n!==document.body;n=n.parentElement)if(n.scrollTop>0)return false;return true;};
 const rest=()=>{from=null;far=0;sign.hidden=true;sign.classList.remove('due');};
 document.addEventListener('touchstart',e=>{
  if(busy)return;rest();
  if(e.touches.length!==1||managing||document.querySelector('dialog[open]')||e.target.closest('input[type=range],textarea:not(:placeholder-shown),[data-pulls],#fan,#isle'+(studio.home()?'':',#form'))||!atTop(e.target)||e.target.closest('#canvasFrame')&&el('canvasZoom').value!=='fit')return;
  from={x:e.touches[0].clientX,y:e.touches[0].clientY,on:false};
 },{passive:true});
 document.addEventListener('touchmove',e=>{
  if(!from||busy)return;if(e.touches.length!==1)return rest();
  const x=e.touches[0].clientX-from.x,y=e.touches[0].clientY-from.y;
  if(!from.on){if(Math.max(Math.abs(x),y)<14&&y>-8)return;if(y<14||y<Math.abs(x)*1.4)return rest();from.on=true;from.y+=14;return;}
  far=Math.max(0,Math.min(88,y*.5));sign.hidden=!far;sign.style.translate='-50% '+far+'px';icon.style.rotate=far*4+'deg';
  const due=far>=FULL,atHome=studio.home(),lost=atHome?lostByLoading():'',set=studio.inSet(),said=!due?'':atHome?'放開就重新載入'+(lost&&'，'+lost):set?'放開就回這 '+set+' 張':noctqHome.from()==='wall'?'放開就回全部圖片':'放開就回主頁';if(words.textContent!==said)words.textContent=said;
  if(due!==sign.classList.contains('due')){sign.classList.toggle('due',due);if(due)navigator.vibrate?.(8);}
 },{passive:true});
 document.addEventListener('touchend',()=>{
  if(!from||far<FULL)return rest();
  if(!studio.home()){rest();studio.stepBack();return;}
  busy=true;from=null;words.textContent='重新載入中…';sign.classList.add('busy');loadAgain();
 });
 document.addEventListener('touchcancel',rest);
}
const saved=noctqShared.begin(load());art=savedArt(saved.art);artPicked=saved.artPicked===true;artBefore=saved.artBefore?{art:savedArt(saved.artBefore.art)}:null;pin=saved.pin??null;
const startDraft={images:noctqShared.older()&&Number(saved.images)||0};varyWords.checked=saved.vary!==false;{const kept=saved.writes??{new:saved.writeDetails,look:saved.writeDetails};for(const kind in writes)if(typeof kept[kind]==='boolean')writes[kind]=kept[kind];}for(const kind in lengths){const kept=saved.lengths?.[kind]??saved.writeLength;if(knownLength(kept)&&(saved.defaults===DEFAULTS||kept!=='usual'))lengths[kind]=kept;}if(typeof saved.written?.text==='string')written={text:saved.written.text,look:saved.written.look===true};promptEnabled=saved.promptEnabled===true;el('promptToggle').checked=promptEnabled;if(saved.intent==='style'&&typeof saved.adoptedStyle==='string'&&saved.adoptedStyle.trim()){intent='style';adoptedStyle=saved.adoptedStyle.slice(0,4000);}if(typeof saved.prompt==='string')prompt.value=saved.prompt;if(typeof saved.preset==='string')wantedPreset=saved.preset;if(typeof saved.negative==='string')wantedNegative=saved.negative;if(Object.hasOwn(ASPECT_NAMES,saved.aspect??'')||isOwn(saved.aspect))wantedAspect=saved.aspect;renderChoices();if([...size.options].some(o=>o.value===saved.size))size.value=saved.size;if(Object.hasOwn(BACKDROPS,saved.backdrop??''))backdrop=saved.backdrop;allSteps=saved.defaults!==DEFAULTS||saved.allSteps!==false;
studio.wake(saved);noctqHome.wire();
controls(true);count();studio.rest();poll();




