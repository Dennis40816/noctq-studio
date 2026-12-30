// A window in layers: the list of its groups, one group, and in it what folds away. A wide window shows the list beside the group.
// A narrow one shows either of them, with a way back. tell() puts what a group has to say beside its name, so nobody has to go there to find out.
const narrow=matchMedia(PHONE);
// A long text gets the whole screen of a phone. The button stands beside the text as soon as some of it is out of sight.
{
 const button=el('writeWide'),bar=el('wideBar'),desktop=el('desktop'),isWide=()=>!bar.hidden;
 setIcon(button,'放大來寫','M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7');
 const wide=on=>{
  if(isWide()===on)return;
  const at=prompt.scrollTop/Math.max(1,prompt.scrollHeight-prompt.clientHeight);
  bar.hidden=!on;desktop.classList.toggle('wide',on);fitWriting();
  prompt.scrollTop=at*(prompt.scrollHeight-prompt.clientHeight);
  if(on)caret();else prompt.blur();
 };
 fitWriting=()=>{
  const n=prompt.value.length,words=n.toLocaleString();
  prompt.classList.toggle('long',n>60||prompt.value.includes('\n'));button.hidden=isWide()||n<60||prompt.scrollHeight<=prompt.clientHeight+4;fade();
  const back=canGoBack(),name=wordsBack?.undone?'重做':'復原';
  for(const b of [el('promptBack'),el('wideBack')])b.hidden=!back;
  if(el('wideBack').textContent!==name){el('wideBack').textContent=el('promptBack').lastChild.textContent=el('promptBack').title=name;}
  el('promptClear').hidden=!n;el('promptBar').hidden=!n&&!back;
  const told=words+' 字'+(n>limits.prompt?'，超過 '+(n-limits.prompt).toLocaleString()+' 字':'');if(el('wideCount').textContent!==told)el('wideCount').textContent=told;
  el('wideCount').classList.toggle('over',n>limits.prompt);el('wideClear').disabled=el('wideCopy').disabled=!n;
 };
 button.onclick=()=>wide(true);el('wideDone').onclick=()=>wide(false);setIcon(el('wideDone'),'縮小','M10 4v6H4M10 10L4 4M14 20v-6h6M14 14l6 6');el('wideGo').onclick=()=>submit.click();
 // While somebody writes, the rest of a phone folds away. A press takes the focus, all of it comes back, and the button is somewhere else when it is let go.
 for(const e of [button,el('promptClear'),el('promptBack'),el('submit')])e.addEventListener('mousedown',x=>{if(document.activeElement===prompt)x.preventDefault();});
 el('wideCopy').onclick=()=>void copy(prompt.value,'已複製提示詞。');
 el('wideClear').onclick=el('promptClear').onclick=()=>{putWords('',null);noctqShared.flush();caret();};
 el('wideBack').onclick=el('promptBack').onclick=goBack;
 // A long text goes on below its edges, and never ends in the middle of a line.
 // The line that is written in stays clear. While somebody types it may be the first or the last one that is seen.
 const fade=()=>{prompt.classList.toggle('above',prompt.scrollTop>6);prompt.classList.toggle('below',prompt.scrollHeight-prompt.clientHeight-prompt.scrollTop>6);};
 prompt.addEventListener('scroll',fade,{passive:true});
 for(const kind of ['input','keydown'])prompt.addEventListener(kind,()=>prompt.classList.add('typed'));for(const kind of ['wheel','touchmove'])prompt.addEventListener(kind,()=>prompt.classList.remove('typed'),{passive:true});
 narrow.addEventListener('change',fitWriting);new ResizeObserver(()=>fitWriting()).observe(prompt);
}
// A press beside something that lies over the page puts it away, and does nothing else. The bar at the bottom and a panel at the side are no part of the page.
let quietUntil=0;
const ofPage=e=>!!e.target.closest?.('#desktop')&&!e.target.closest('.composer,.side,#history,#styleAnswer');
function onlyAway(e){if(ofPage(e))quietUntil=performance.now()+700;}
addEventListener('click',e=>{const mine=performance.now()<quietUntil;quietUntil=0;if(mine&&ofPage(e)&&e.detail){e.preventDefault();e.stopImmediatePropagation();}},true);
// A drawer opens from its button. A press beside it, Escape, and the way back of a phone put it away again.
function drawer(button,box,beside=true){
 const set=on=>{if(box.hidden!==on)return;box.hidden=!on;button.setAttribute('aria-expanded',String(on));if(on)box.scrollTop=0;};
 button.onclick=()=>set(box.hidden);
 if(beside)document.addEventListener('pointerdown',e=>{if(!box.hidden&&!box.contains(e.target)&&!button.contains(e.target)&&!document.querySelector('dialog[open]')){onlyAway(e);set(false);}});
 return set;
}
const openMore=drawer(el('moreOpen'),el('moreBox')),openSet=drawer(el('setOpen'),el('setBox'),false);
el('shortText').after(el('maskAdvice'));el('writeBox').append(el('shortText'));
el('setOpen').addEventListener('click',()=>{if(!el('setBox').hidden&&finger.matches)prompt.blur();}); // The keyboard would leave no room for it.
prompt.addEventListener('focus',()=>{if(finger.matches)openSet(false);});
// The line that is written in stays in sight when the keyboard comes up.
addEventListener('resize',()=>{if(document.activeElement===prompt&&prompt.selectionEnd===prompt.value.length)prompt.scrollTop=prompt.scrollHeight;});
{
 // Whatever is chosen in the drawer takes its place.
 el('moreBox').addEventListener('click',e=>{const way=e.target.closest('.way');if(way&&way.localName!=='summary')openMore(false);});
 el('wayPick').onclick=()=>{studio.browse();if(!managing)el('manage').click();};
 el('wayLine').onclick=()=>el('lineOpen').click();
 el('wayFolders').onclick=()=>noctqFolders.browse();
 el('wayStars').onclick=()=>{studio.library(true);switchHistory(false);el('filter').value='starred';el('filter').dispatchEvent(new Event('change'));};
 el('wayFailed').onclick=()=>{failures.read(...failures.unread());studio.library(true);switchHistory(false);el('filter').value='failed';el('filter').dispatchEvent(new Event('change'));};
 el('wayTrash').onclick=()=>{studio.library(true);switchHistory(true);};
 el('wayTrain').onclick=()=>el('trainOpen').click();
 el('wayCard').onclick=()=>island?.open();
 // Something in there waits to be seen.
 const calls=()=>el('moreOpen').classList.toggle('calls',!!el('moreBox').querySelector('.news,.warned'));
 new MutationObserver(calls).observe(el('moreBox'),{subtree:true,attributes:true,attributeFilter:['class']});calls();
 // The button that opened a window is behind the round one by now.
 document.addEventListener('close',()=>{const at=document.activeElement;if((!at||at===document.body||!at.checkVisibility())&&!document.querySelector('dialog[open]')&&!studio?.making()){el('moreOpen').focus({preventScroll:true});if(studio?.home()&&hasKeys.matches&&!finger.matches)prompt.focus({preventScroll:true});}},true);
 // How high the bar or the panel is. The picture, the messages and the end of the page keep clear of it.
 const composer=el('composer'),turned=matchMedia('(min-width:560px) and (max-width:960px) and (max-height:500px)'),look=()=>{ // On a phone that is turned the picture stands beside the panel.
  const making=studio?.making(),part=making?el('form'):el('nextRow'),root=document.documentElement.style,r=(making?el('panelHead'):el('nextRow').querySelector('.bar')).getBoundingClientRect();
  const top=part.getBoundingClientRect().top;root.setProperty('--foot',Math.max(0,Math.round(innerHeight-top))+'px');el('desktop').classList.toggle('packed',!!making&&narrow.matches&&!turned.matches&&top<140);
  // Over the panel a message has a line of its own, which the panel makes room for. Else it lies above the bar, and above whatever stands there, so the next sentence can begin at any time.
  // On a turned phone the reason of a failure and its buttons end right there. Then it stands below the picture.
  const f=el('form').getBoundingClientRect();
  // Something may stand above the bar. The page ends above that, so everything on it can be brought into sight.
  const told=composer.querySelector('.said').getBoundingClientRect();root.setProperty('--low',Math.max(0,Math.round(innerHeight-(told.height?Math.min(top,told.top):top)))+'px');
  // On home they stand above the title, and nothing below them moves.
  const home=studio?.home(),tight=innerHeight<=500;
  if(home?f.width:r.width)for(const [name,v] of home?[['--say-x',f.left],['--say-w',f.width],['--say-b',innerHeight-(told.height?told.top:f.top)+(tight?2:8)],['--say-h',44]]:making?[['--say-x',f.left+8],['--say-w',f.width-16],['--say-b',innerHeight-f.top-54],['--say-h',46]]:turned.matches&&!el('lost').hidden&&composer.getBoundingClientRect().left>400?[['--say-x',12],['--say-w',composer.getBoundingClientRect().left-24],['--say-b',12],['--say-h',48]]:[['--say-x',r.left],['--say-w',el('moreOpen').getBoundingClientRect().right-r.left],['--say-b',innerHeight-Math.min(top-(parseFloat(getComputedStyle(el('desktop')).getPropertyValue('--row'))||0),told.height?told.top:top)+8],['--say-h',48]])root.setProperty(name,Math.round(v)+'px');
 };
 placeMessage=look;const watch=new ResizeObserver(look);watch.observe(composer);watch.observe(el('form'));watch.observe(el('nextRow'));watch.observe(el('panelHead'));addEventListener('resize',look);
}
function layered(box,opener,seen=()=>{}){
 const dialog=box.closest('dialog'),goes=[...box.querySelectorAll('.layer-go')],groupOf=go=>el(go.getAttribute('aria-controls')),goTo=id=>goes.find(go=>groupOf(go).id===id),named=opener.title;
 let at=goes[0];
 for(const go of goes)groupOf(go).querySelector('.layer-name').tabIndex=-1;
 const inside=()=>narrow.matches&&box.classList.contains('inside');
 function show(go){
  at=go;for(const g of goes){if(g===go)g.setAttribute('aria-current','true');else g.removeAttribute('aria-current');groupOf(g).hidden=g!==go;}
  groupOf(go).scrollTop=0;seen(groupOf(go).id);
 }
 function enter(go){box.classList.add('inside');show(go);if(narrow.matches)groupOf(go).querySelector('.layer-name').focus({preventScroll:true});else go.focus({preventScroll:true});}
 function leave(){box.classList.remove('inside');at.focus({preventScroll:true});}
 goes.forEach((go,n)=>{
  go.onclick=()=>enter(go);
  go.onkeydown=e=>{const to={ArrowDown:goes[n+1],ArrowUp:goes[n-1],Home:goes[0],End:goes.at(-1)}[e.key];if(!to)return;e.preventDefault();to.focus();if(!narrow.matches)show(to);};
 });
 box.querySelector('.layer-back').onclick=leave;
 // Escape, and the way back of a phone, leave one layer at a time.
 dialog.addEventListener('cancel',e=>{if(e.target===dialog&&inside()){e.preventDefault();leave();}});
 return {
  open(id){dialog.showModal();if(id)enter(goTo(id));else{show(at);leave();}},
  tell(id,text,bad=false){
   const go=goTo(id),said=go.querySelector('small');if(said.textContent!==text)said.textContent=text;go.classList.toggle('warned',bad);
   const wrong=goes.filter(g=>g.classList.contains('warned')).map(g=>g.querySelector('span').textContent+'：'+g.querySelector('small').textContent);
   opener.classList.toggle('warned',!!wrong.length);opener.title=[named,...wrong].join('\n');
  }
 };
}
const settingsWindow=layered(el('settingsLayers'),el('settingsOpen'),id=>{if(id==='phoneBox')phone.look();}); // Tailscale is only asked while somebody looks at it.
function openSettings(id){settingsWindow.open(id);models.open();void backups.open();void phone.open();} // In models.js, backup.js and phone.js, as is askBackup.
el('settingsOpen').onclick=()=>openSettings();
// Only what was trained: the words of the style, its preview and this one LoRA. Its reference pictures stay here.
async function backUp(name,file){
 const look=ownLooks.find(x=>x.name===name),row=look?.loras?.find(x=>x.file===file);if(!row)return;
 try{
  const out=await askBackup('/style',{name,text:look.text,soft:!!look.soft,lora:file,loras:[row]});
  if(out.folder&&out.waiting)toast('備份資料夾現在連不上。這份先記著，連上後會自動補存。');
 }catch(e){toastError('這份沒有備份。'+reason(e,'可以到「編輯」按「匯出」自己存一份。'));}
}
el('promptToggle').onchange=()=>{
 promptEnabled=el('promptToggle').checked;
 if(!promptEnabled){el('promptPair').hidden=true;el('promptHelpStatus').textContent='';}
 save();setButton();
};
el('promptTranslate').onclick=async()=>{
 if(!promptEnabled||el('promptTranslate').disabled)return;
 const source=prompt.value;assisting=true;setButton();el('promptPair').hidden=true;el('promptHelpStatus').textContent='本機助手整理中…';poll();
 try{
  const r=await fetch('/api/prompt-preview',{method:'POST',signal:patience(110000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(withHelper({text:source}))});
  const result=await r.json();if(!r.ok)throw Error(result.error??'無法產生對照。');
  if(!promptEnabled||prompt.value!==source){el('promptHelpStatus').textContent='草稿已變更，未套用舊結果。';return;}
  promptPair={zh:result.zh,en:result.en,source};
  el('promptZh').textContent=promptPair.zh;el('promptEn').textContent=promptPair.en;
  el('promptPair').hidden=false;el('promptZh').scrollTop=el('promptEn').scrollTop=0;el('promptHelpStatus').textContent='對照已就緒，原文未變更。';
 }catch(e){el('promptHelpStatus').textContent=e.name==='TimeoutError'?'整理逾時，原文未變更。':(e.message??'整理失敗，原文未變更。');}
 finally{
  assisting=false;
  if(data.vision?.stage==='prompt'){data={...data,analyzing:false,vision:null};listingTag=null;listingBody=null;}
  setButton();visionControls();void poll();
 }
};
function usePromptVersion(lang){
 if(!promptPair||prompt.value!==promptPair.source)return;
 const value=promptPair[lang];
 if(typeof value!=='string'||!value.trim())return;
 originalPrompt={before:promptPair.source,applied:value};
 prompt.value=value;promptPair=null;el('promptPair').hidden=true;
 prompt.dispatchEvent(new Event('input'));caret();
 el('promptHelpStatus').textContent='已使用所選版本，尚未生圖。';
}
el('usePromptEn').onclick=()=>usePromptVersion('en');
el('promptPairClose').onclick=()=>{promptPair=null;el('promptPair').hidden=true;};
el('promptRestore').onclick=()=>{
 if(!originalPrompt||prompt.value!==originalPrompt.applied)return;
 prompt.value=originalPrompt.before;originalPrompt=null;prompt.dispatchEvent(new Event('input'));caret();
 el('promptHelpStatus').textContent='已還原原文。';
};
// Keep repeated actions beside their content. Use the same strokes as history icons.
const copyPath='M9 9h11v12H9zM5 15H4V3h11v2';
for(const [id,label,d] of [
 ['copyStyleZh','複製中文',copyPath],['copyStyle','複製英文',copyPath],
 ['reload','重新整理','M20 10a8 8 0 1 0-1.5 7M20 4v6h-6'],
 ['keys','快捷鍵 (?)','M2 5h20v14H2zM6 9h.2M10 9h.2M14 9h.2M18 9h.2M6 12h.2M10 12h.2M14 12h.2M18 12h.2M8 15.5h8']
]){
 const action=el(id);action.replaceChildren();action.classList.add('inline-icon');setIcon(action,label,d);
}
