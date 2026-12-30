// ---------- training a style ----------
let trainingLook=()=>{};let trainingRuns=async()=>''; // The name of the training that runs. Called while the graphics card trains, also when the window of the training is closed.
// The workbench keeps the pictures and runs the training. This page only shows its state, so it can be closed at any time.
(()=>{
 const dialog=el('trainDialog'),choice=el('trainChoice'),grid=el('trainGrid'),go=el('trainGo'),note=el('trainNote'),bar=el('trainBar'),stop=el('trainStop');
 const lookInput=el('trainLook'),fields=[...dialog.querySelectorAll('[data-key]')],cards=new Map();
 let now=null,version,timer=0,turn=0,line=Promise.resolve(),adding='',read='',armed='',kept=null,told=null; // kept: pictures that came before their training had a name. told: how adding or checking went, until the person does something else.
 let sweep='';try{sweep=sessionStorage.getItem('noctq.sweep')??'';}catch{} // The style whose pictures are all being described or checked, not one of them alone.
 const setSweep=name=>{sweep=name;try{sessionStorage.setItem('noctq.sweep',name)}catch{}};
 const address=(name,rest='')=>'/api/training/'+encodeURIComponent(name)+rest;
 const pictureAt=(file,trial=false)=>address(now.name,'/picture/'+encodeURIComponent(file))+(trial?'?of=trial':'');
 const cutAt=(p,more='')=>pictureAt(p.file)+'?of=cutout&v='+p.cut.made+more;
 async function ask(path,body){
  const r=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(60000),...(body?{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(body)}:{})});
  const out=await r.json().catch(()=>({}));if(!r.ok)throw Error(out.error||'沒有完成，請再試一次。');return out;
 }
 const say=(text,failed=false)=>{note.textContent=text;note.className=failed?'error':'quiet';};
 note.onclick=()=>note.classList.toggle('whole'); // a phone shows two lines of it
 // One after the other: words that were just typed arrive before the training that needs them. Every answer is the whole state.
 function act(what,body={},name=now.name){
  turn++;told=null;
  return line=line.then(async()=>{
   try{const next=await ask(address(name,'/'+what),typeof body==='function'?body():body);if(what!=='run'&&what!=='stop')read=next.run?.text??'';if(now?.name===name)show(next);return next;}
   catch(e){const why=reason(e,'請再試一次。');say(why,true);if(shown){toastError(why);if(now)fillPic();}return null;} // The large view lies over the note.
  });
 }
 async function look(name){
  clearTimeout(timer);const at=turn;
  try{const next=await ask(address(name));if(at===turn&&dialog.open&&choice.value===name){show(next);if(kept){const {files,folder}=kept;kept=null;void add(files,folder);}}}
  catch(e){if(dialog.open&&choice.value===name)say(reason(e,'稍後會再試。'),true);}
  if(dialog.open&&choice.value===name){clearTimeout(timer);timer=setTimeout(()=>look(name),now?.run?.stopping?400:now?.run?.going?2000:8000);}
 }
 // Three tabs in the order of the work: the pictures and how they are learned, the training itself, and what came of it.
 const tabs=el('trainTabs'),parts=el('trainParts');
 let placed=''; // The training whose tab was chosen for the person. From then on only the beginning and the end of a training turn it.
 const press=(box,value)=>{for(const b of box.children)b.setAttribute('aria-pressed',b.value===value);};
 const trains=()=>!el('trainLive').hidden,fitting=()=>trains()?'run':['pick','try'].includes(now.next)&&now.results.length?'pick':'prep';
 const typing=()=>pic.open||!!document.activeElement?.matches('#trainPictures :is(textarea,select,input:not([type=checkbox],[type=range]))'); // Nobody is taken away from the words that he types.
 function turnTab(tab){dialog.dataset.tab=tab;press(tabs,tab);if(now)showFoot();}
 // On a phone the pictures, their words and the training take turns. Elsewhere the pictures always stand beside the settings.
 function showPart(part=dialog.dataset.part){if(!narrow.matches&&part==='pics')part='words';dialog.dataset.part=part;press(parts,part);}
 tabs.onclick=e=>{const b=e.target.closest('button');if(b)turnTab(b.value);};
 parts.onclick=e=>{const b=e.target.closest('button');if(b)showPart(b.value);};
 narrow.addEventListener('change',()=>showPart(narrow.matches?'pics':undefined));showPart(narrow.matches?'pics':undefined);press(tabs,'prep');
 function showTabs(){
  tabs.hidden=false;const n=now.pictures.length,made=now.results.filter(r=>r.file).length,[prep,run,pick]=tabs.children;
  prep.lastChild.textContent=n||'';pick.lastChild.textContent=made||'';if(!trains())run.lastChild.textContent='';
 }
 const GAZE=/視線|目光|[看望]向|[看望]著|[注凝直]視|眼[^，。]*閉|閉[^，。]*眼/;
 // One picture. What can be changed about it hangs from its own ⋯, so the cards stay calm.
 // One description out of several. It is ready as it is, so its card only says where it comes from.
 const several=(state=now)=>!state.settings['純提示']&&state.settings['寫幾份']>1;
 const corrected=p=>!!p.merged&&!p.merged.waits&&!p.merged.whole,origin=p=>!p.merged?'':p.merged.waits?'等著合成 '+p.merged.of+' 份':p.merged.whole?'由 '+p.merged.of+' 份合成':'沒有合成，改用第 1 份';
 // Words that follow the hint already are written anew, with that hint. Otherwise only what it asks for changes.
 const anew=(p,said)=>!said||!!p.words&&said===p.said&&said!==p.hint;
 function card(p){
  const node=(tag,more={},...kids)=>{const n=Object.assign(document.createElement(tag),more);n.append(...kids);return n;};
  const file=p.file,name=now.name;let unsent=null,tries=0,saved=p.words,wordings=[...new Set([...p.older,saved])],at=wordings.indexOf(saved),sending=0,seen=p;
  const cut=node('img',{className:'clear',alt:''}),pair=node('button',{type:'button',className:'train-pair',title:'點一下放大',ariaLabel:'放大 '+file},node('img',{loading:'lazy',alt:file,src:pictureAt(file)}),cut);
  const shot=node('div',{className:'train-shot'},pair),away=node('button',{type:'button',className:'icon',textContent:'×',title:'移除這張圖',ariaLabel:'移除 '+file});
  const sheet=node('div',{className:'sheet deeds'}),menu=node('details',{className:'pop down train-menu'},node('summary',{className:'icon',textContent:'⋯',title:'調整這張圖',ariaLabel:'調整 '+file}),sheet);
  const words=node('textarea',{rows:8,placeholder:'留空讓模型寫。自己寫時，只寫畫面裡有什麼，不用寫畫風。',ariaLabel:file+' 的描述',value:saved});
  const about=node('small',{className:'quiet'}),long=node('small',{className:'quiet',hidden:true}),why=node('button',{type:'button',className:'tip',ariaLabel:'說明：模型這次沒有寫出定稿，所以留下第 1 份初稿，也自動修正過。',hidden:true}),weak=node('small',{className:'train-small'});
  // An answer to an earlier change still holds the words from before the last one.
  const send=(keep=false)=>{sending++;void act('words',{file,words:saved,keep},name).then(out=>{sending--;unsent=out?null:{keep};});};
  const turnTo=step=>{at+=step;words.value=saved=wordings[at];which();send(true);};
  const back=node('button',{type:'button',className:'quiet',textContent:'‹',title:'上一版描述',ariaLabel:file+' 的上一版描述',onclick:()=>turnTo(-1)}),count=node('small',{className:'quiet'});
  const on=node('button',{type:'button',className:'quiet',textContent:'›',title:'下一版描述',ariaLabel:file+' 的下一版描述',onclick:()=>turnTo(1)}),line=node('span',{className:'train-turn',hidden:true},back,count,on);
  const which=()=>{line.hidden=wordings.length<2;back.disabled=!at;on.disabled=at===wordings.length-1;count.textContent=(at+1)+'/'+wordings.length;};which();
  const wrong=node('div',{className:'train-doubts',hidden:true}),better=node('details',{className:'train-fixes',hidden:true},node('summary'),node('div'));
  const doing=node('span',{className:'train-doing',hidden:true},node('i',{className:'spin'}),node('span'));
  const full=node('button',{type:'button',className:'icon train-full',title:'看大圖和全部的描述',onclick:()=>openPic(file)});setIcon(full,'看 '+file+' 的大圖和全部的描述','M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7');
  const row=node('div',{className:'row'},line,long,about,why,weak,full),desk=node('div',{className:'train-desk'},words,row,wrong,better),item=node('div',{className:'train-card'},shot,away,menu,doing,desk);
  shot.style.setProperty('--shape',p.size[0]/p.size[1]);
  const deed=(run,note='')=>{
   const title=node('span'),b=node('button',{type:'button',className:'deed'},title,...(note?[node('small',{textContent:note})]:[]));
   b.onclick=()=>{if(menu.contains(b)){menu.open=false;menu.firstChild.focus({preventScroll:true});}run();};sheet.append(b);
   return (text,off=false)=>{b.hidden=!text;b.disabled=off;title.textContent=text;};
  };
  // While others are being done, this one joins the line.
  let drawn='',asking=false,waits=false; // Asked for, and its turn has not come yet. From its first picture on, the run tells who waits.
  const single=(step,more={})=>{if(now.run?.going)toast('排進去了，輪到就會做。');else setSweep('');unsent=null;asking=waits=true;return act('run',{step,file,...more},name).then(out=>{asking=false;waits=waits&&!!out;if(!out&&shown?.file===file)fillPic();if(now?.name===name)void look(name);return out;});};
  const list=(key,was=now.settings[key])=>now?.name===name?now.settings[key]:was,flip=(key,on=!list(key).includes(file))=>{ // A box says what is wanted itself: a second press may come before the answer to the first.
   const was=list(key);
   void act('settings',()=>({[key]:[...list(key,was).filter(x=>x!==file),...(on?[file]:[])]}),name);
  };
  // With a hint that was typed for this picture, or that is still to be followed.
  const rewrite=said=>{hints.delete(file);return single('describe',{hint:said}).then(out=>{if(!out&&said&&now?.name===name&&!hints.get(file))hints.set(file,said);return out;});};
  const write=deed(()=>rewrite((hints.get(file)??seen.told).trim())),compare=deed(()=>single('check')),empty=deed(()=>void clearWords([file]));
  const recut=deed(()=>single('cut')),whole=deed(()=>flip('不去背')),kept=deed(()=>flip('考題'),'考題不拿去訓練。訓練後照它的描述畫一張，和它並排比。');
  words.onchange=()=>{saved=wordings[at]=words.value.trim();tries=0;send();};
  // What the check found. A click takes over what the picture shows, or takes out what is not there. The words can still be typed.
  let doubted='';
  const doubt=list=>{
   if(doubted===JSON.stringify(list))return;doubted=JSON.stringify(list);wrong.hidden=!list.length;
   wrong.replaceChildren('可能寫錯，按一下就改：',...list.map(([said,shows])=>node('button',{type:'button',title:shows?'改成這樣':'拿掉這一句',onclick:()=>{
    words.value=shows?swapped(words.value,said,shows):without(words.value,said);words.onchange();caret(words);}},node('del',{textContent:said}),' → '+(shows||'拿掉'))));
  };
  // What the model changed by itself. A click takes one change back, and ‹ takes all of them back.
  let bettered='';
  const fix=list=>{
   // The models are often unsure where somebody looks. Then it goes, and only a person can put the right words there.
   better.firstChild.textContent='模型改了 '+list.length+' 處'+(list.some(([was])=>GAZE.test(was))&&!GAZE.test(saved)?'。視線拿掉了，請自己補':'');
   if(bettered===JSON.stringify(list))return;bettered=JSON.stringify(list);better.hidden=!list.length;
   better.lastChild.replaceChildren(...list.map(([was,is])=>node('button',{type:'button',title:'按一下改回來',onclick:e=>{
    e.currentTarget.disabled=true;bettered=drawn=''; // One click is enough. The answer makes the list anew.
    words.value=was&&is?swapped(words.value,is,was):is?without(words.value,is):words.value.trim().replace(/[，。；,;]*$/,latin(was)?', ':'，')+was+(latin(was)?'':'。');words.onchange();better.firstChild.focus({preventScroll:true});}},
    ...(was?[node('del',{textContent:was}),' → '+(is||'拿掉')]:['補上 '+is]))));
  };
  away.onclick=async()=>{if(await act('remove',{file},name))wayBack('已移除這張圖。',()=>act('remove',{file,back:true},name));el('trainAdd').focus({preventScroll:true});};
  pair.onclick=()=>openPic(file);
  desk.onclick=e=>{if(narrow.matches&&e.target===desk&&item.contains(desk))openPic(file);}; // A phone shows three lines on the card, and they are written in large.
  // The same words serve the card and the large view, so that both always say the same.
  const lend=()=>{item.style.minHeight=item.offsetHeight+'px';el('picTurn').replaceChildren(line);el('picDesk').replaceChildren(desk);};
  const home=()=>{if(words.value.trim()!==saved)words.onchange();row.prepend(line);doing.after(desk);item.style.minHeight='';};
  const deeds={picWrite:rewrite,picCheck:()=>single('check'),picClear:()=>void clearWords([file]),picRecut:()=>single('cut'),picOnly:()=>flip('不去背',!el('picOnly').checked),picExam:()=>flip('考題',el('picExam').checked),picDrop:()=>away.onclick()};
  return {item,file,pair,lend,home,deeds,waits:()=>waits,fill(p){
   if(seen.older.length&&!p.older.length&&!p.words)wordings=[saved],at=0,which(); // Emptied, and what stood there before too.
   seen=p;const size=narrow.matches?words.value.length:0,told=size?size.toLocaleString()+' 字':'';if(long.textContent!==told){long.textContent=told;long.hidden=!told;}
   const run=now.run,going=!!run?.going,mine=isInWork(file);if(!asking)waits=going&&['describe','cut','check'].includes(run.step)&&(run.file?!mine&&!!run.waits?.includes(file):waits);
   const exam=now.settings['考題'].includes(file),all=now.settings['不去背'].includes(file),cuts=now.settings['去背']&&!exam,busy=!!now.elsewhere||going&&!['describe','cut','check'].includes(run.step);
   // Writing the same into a hundred cards every two seconds makes the page stutter. Words that are not kept yet are looked after below.
   const said=(hints.get(file)??p.told).trim(),next=JSON.stringify([p,mine,waits,exam,all,cuts,busy,said]);if(next===drawn&&p.words===saved&&!unsent)return;drawn=next;
   item.classList.toggle('doing',mine);doing.classList.toggle('waits',waits);doing.hidden=!mine&&!waits;if(waits)doing.lastChild.textContent='排隊中';
   const src=p.cut?.found?cutAt(p):'';cut.hidden=!src;
   if((cut.getAttribute('src')??'')!==src){if(src)cut.src=src;else cut.removeAttribute('src');}
   if(p.words===saved)unsent=null;else if(unsent&&!sending&&tries++<3)send(unsent.keep); // They did not arrive. The words on the screen are the ones that count.
   if(p.words!==saved&&!sending&&!unsent&&document.activeElement!==words){ // Written by the model meanwhile.
    wordings=p.words||p.older.length?[...new Set([...wordings.filter(w=>w&&!p.older.includes(w)),...p.older,p.words])]:[''];at=wordings.indexOf(p.words);words.value=saved=p.words;which();
   }
   if(p.words===saved&&wordings.length<2&&p.older.some(w=>w!==saved)){wordings=[...new Set([...p.older,saved])];at=wordings.indexOf(saved);which();}
   write(!anew(p,said)?'照提示'+(p.words?'重寫':'寫'):p.words?'重寫描述':'替這張寫描述',busy||mine||waits);compare(p.words?'檢查描述':'',busy||mine||waits);empty(p.words||p.older.length?'清空描述':'',busy||mine||waits);doubt(p.doubts.filter(([said])=>saved.includes(said)));if(p.words===saved)fix(p.fixes); // Not below older words than those it is about.
   recut(!cuts||all?'':p.cut?'重做去背':'替這張去背',busy);whole(!cuts?'':all?'這張也去背':'這張不去背');kept(exam?'拿來訓練':'留作考題');
   about.textContent=[exam?'考題':cuts&&all?'不去背':'',said?'有提示':'',origin(p)].filter(Boolean).join(' · ');why.hidden=!corrected(p);weak.textContent=p.half?'描述沒寫完':p.odd?.length?'提示和圖不同':p.cut?.found===false?'找不到主體':p.small?'偏小':'';
   weak.title=p.half?'模型寫到一次回答的上限就停了。可以自己補完，或按 ⋯ 重寫。':p.odd?.length?'你說「'+p.odd.join('、')+'」，模型看到的不一樣。描述照你的寫了。':p.cut?.found===false?'這張會整張都學。也可以按 ⋯ 重做去背。':'短邊不到 512，學到的線條和皮膚會偏糊。有大圖請換掉。';
  }};
 }
 grid.addEventListener('toggle',e=>{if(!e.target.open)return;for(const m of grid.querySelectorAll('.train-menu[open]'))if(m!==e.target)m.open=false;e.target.lastChild.scrollIntoView({block:'nearest'});},true);
 grid.addEventListener('keydown',e=>{const m=e.key==='Escape'&&e.target.closest('.train-menu[open]');if(m){e.preventDefault();m.open=false;m.firstChild.focus();}});
 dialog.addEventListener('pointerdown',e=>{for(const m of grid.querySelectorAll('.train-menu[open]'))if(!m.contains(e.target))m.open=false;});
 // What was taken away comes back with one click. When a file was in use, nothing is lost, and the offer stays.
 const wayBack=(text,again)=>toast(text,async()=>{if(!await again())wayBack('還沒有全部復原。內容都還在，請再按一次。',again);});
 // To begin anew. For a moment one click brings back the words, and those that they were before.
 async function clearWords(files){
  const name=now.name,n=files.length;
  if(await act('clear',{files},name))wayBack(n>1?'已清空 '+n+' 張的描述。':'已清空這張的描述。',()=>act('clear',{files,back:true},name));
 }
 function showPictures(){
  const keys=now.pictures.map(p=>JSON.stringify([now.name,p.file,p.size]));
  for(const [key,c] of cards)if(!keys.includes(key)){c.item.remove();cards.delete(key);}
  now.pictures.forEach((p,i)=>{
   let c=cards.get(keys[i]);if(!c)cards.set(keys[i],c=card(p));
   if(grid.children[i]!==c.item)grid.insertBefore(c.item,grid.children[i]);
   c.fill(p);
  });
  el('trainCut').checked=now.settings['去背'];el('trainSlide').hidden=!now.pictures.some(p=>p.cut?.found);
  const small=now.pictures.filter(p=>p.small).length,kept=now.pictures.filter(p=>now.settings['考題'].includes(p.file)).length,n=now.pictures.length;
  el('trainCount').textContent=[n+' 張'+(kept?'，'+kept+' 張留作考題':''),n<10?'建議 10 到 30 張':'',small?small+' 張偏小':''].filter(Boolean).join(' · ');
 }
 // One picture in large, with its words and buttons beside it. The arrows go through the pictures that the page lists.
 const pic=el('picDialog'),photo=el('picPhoto'),picZoom=wireCanvasZoom(photo.parentElement,photo,el('picZoom'),[],{size:()=>sizeOfPic(),grown:n=>{ // It comes with 2048 pixels at most. Somebody who looks closer gets all of them.
  const size=sizeOfPic(),src=photo.dataset.of;if(size&&src&&photo.naturalWidth<size[0]&&n*size[0]>photo.naturalWidth&&photo.dataset.whole!==src){photo.dataset.whole=src;bringIn(photo,[photo.currentSrc,src.replace('large=1','whole=1')]);}
 }}),sizeOfPic=()=>now?.pictures.find(p=>p.file===shown?.file)?.size;
 for(const id of ['picBack','picNext'])picZoom.join(el(id));
 const hint=el('picHint'),hints=new Map(); // What was typed for a picture and not sent yet.
 let shown=null,order=[],known=new Set(),cutToo=false,backdrop=false,warned='';
 const cardOf=file=>[...cards.values()].find(c=>c.file===file);
 function openPic(file){
  const files=now.pictures.map(p=>p.file);order=files.filter(f=>cardOf(f)?.item.checkVisibility());known=new Set(files);warned=now.run?.failed?now.run.text:'';
  if(!pic.open)pic.showModal();if(!el('toast').hidden&&dialog.contains(el('toast')))pic.append(el('toast'));turnPic(file);
 }
 // What is said about a picture is kept as it is typed, so that it holds when all of them are written.
 function keepHint(){
  const file=shown?.file,p=now?.pictures.find(p=>p.file===file);if(!p||!hints.has(file))return;
  const text=hints.get(file).trim();if(text===p.told)return void hints.delete(file);
  void act('tell',{file,text}).then(out=>{if(out&&hints.get(file)?.trim()===text){hints.delete(file);if(shown)fillPic();}});
 }
 // The words go back to their card, and its menu tells of a hint that was typed here.
 function leaveCard(){const last=shown;if(!last)return;keepHint();last.home();const p=now?.pictures.find(p=>p.file===last.file);if(p)last.fill(p);}
 function turnPic(file){
  leaveCard();shown=cardOf(file);shown.lend();el('picPanel').scrollTop=0;hint.value=hints.get(file)??'';picZoom.reset();fillPic();tick();
  const strip=el('picStrip'),b=strip.querySelector('[aria-current]');if(b)strip.scrollLeft=b.offsetLeft-strip.offsetLeft-(strip.clientWidth-b.offsetWidth)/2;
 }
 function fillPic(){
  // One that was taken out makes room for the next. Those that came meanwhile, or came back, join the line.
  const files=now.pictures.map(p=>p.file),there=file=>files.includes(file),was=order.indexOf(shown.file),next=[shown.file,...order.slice(was+1),...order.slice(0,was).reverse()].find(there);
  order=files.filter(f=>order.includes(f)||!known.has(f));known=new Set(files);
  if(next!==shown.file)return next?turnPic(next):pic.close();
  const at=order.indexOf(next),p=now.pictures[files.indexOf(next)];
  const cut=!!p.cut?.found,on=cut&&cutToo,src=on?cutAt(p,'&large=1'):pictureAt(p.file)+'?large=1';
  el('picTitle').textContent=photo.alt=p.file;el('picAt').textContent='第 '+(at+1)+' / '+order.length+' 張 · '+p.size.join(' × ');
  el('picBack').disabled=!at;el('picNext').disabled=at===order.length-1;
  el('picSides').hidden=!cut;el('picWhole').setAttribute('aria-pressed',!on);el('picCut').setAttribute('aria-pressed',on);
  const run=now.run,going=!!run?.going,mine=isInWork(p.file),waits=shown.waits(),busy=!!now.elsewhere||going&&!['describe','cut','check'].includes(run.step),wrong=p.doubts.length,mark=el('picMark');
  mark.textContent=!p.words?'還沒有':wrong?wrong+' 句可能寫錯':origin(p)||(p.checked?'檢查過了':'還沒檢查');mark.className=!p.words?'':wrong?'warn':p.checked?'good':'';el('picWhy').hidden=!p.words||!!wrong||!corrected(p);
  el('picDeeds').hidden=mine||waits;el('picBusy').hidden=!mine&&!waits;el('picLeave').hidden=!waits;el('picBusy').firstChild.hidden=!mine;if(waits)el('picBusy').lastChild.textContent='排隊中，輪到就會做';
  if(!mine&&!waits&&!hints.has(p.file)&&hint.value!==p.told)hint.value=p.told;
  const box=hint.value.trim();
  el('picWrite').textContent=!anew(p,box)?'照提示'+(p.words?'重寫':'寫'):p.words?'重寫描述':'讓模型寫描述';hint.placeholder=p.words?'哪裡寫錯或漏了？例如：她看的是右邊，不是鏡頭':'模型看不出來的事，例如：她叫小夜，手上是長笛。可以不填';el('picCheck').hidden=el('picClear').hidden=!p.words;for(const id of ['picWrite','picCheck','picClear','picRecut'])el(id).disabled=busy;
  // Without this nobody could tell whether the hint had been of any use.
  const [asked,why,what]=run?.missed?.[p.file]??[],missed=!!why&&asked===box,odd=p.odd??[],told=el('picSaid');told.hidden=mine||waits||!missed&&!(p.said&&p.said===box);told.className=missed||odd.length?'warn':'quiet';
  told.textContent=!missed?odd.length?'你說「'+odd.join('、')+'」，模型看到的不一樣。描述照你的寫了，說錯的話改掉提示再重寫。':p.asked&&p.fixes.length?'已照提示改了 '+p.fixes.length+' 處，列在描述下面。':'已照提示寫好。':why==='late'?'你剛才改了描述，所以留著你改的，沒有換成模型寫的。提示還留著，要的話再按一次。':
   why==='part'?'改過了，但可能還沒完全照提示：'+what+'。提示還留著，可以再按一次，或換個說法。':'模型看了提示，但沒有改出不一樣的描述。提示還留著：換個說法，或直接寫出要的詞，再試一次。';
  const cuts=now.settings['去背'],whole=now.settings['不去背'].includes(p.file),exam=now.settings['考題'].includes(p.file),only=el('picOnly'),recut=el('picRecut');
  only.checked=cuts&&!whole&&!exam;only.disabled=!cuts||exam;el('picExam').checked=exam;recut.hidden=!only.checked||mine||waits;recut.textContent=p.cut?'重做去背':'現在就去背';
  el('picOnlyNote').textContent=!cuts?'整批的「去背，只學主體」沒有打開。':exam?'考題不拿去訓練，所以不用去背。':whole?'這張連背景一起學。':p.cut&&!cut?'找不到主體，這張會整張都學。':'背景不會學進畫風。';
  fillStrip();
  const focus=document.activeElement;if(!pic.contains(focus)||focus.disabled||!focus.checkVisibility())photo.parentElement.focus({preventScroll:true}); // Or the arrow keys would go nowhere.
  if(photo.dataset.of===src)return;
  const small=on?cutAt(p):pictureAt(p.file);photo.dataset.of=src;delete photo.dataset.whole;
  el('picState').textContent='正在載入圖片…';el('picState').hidden=false;photo.hidden=true;showClear(photo,{alpha:on,size:p.size});bringIn(photo,[small,src]);
 }
 function fillStrip(){
  const strip=el('picStrip'),files=JSON.stringify(order);strip.hidden=order.length<2;
  if(strip.dataset.files!==files){
   strip.dataset.files=files;strip.replaceChildren(...order.map(file=>{
    const b=document.createElement('button');b.type='button';b.className='pic-thumb';b.onclick=()=>turnPic(file);b.append(Object.assign(document.createElement('img'),{src:pictureAt(file),alt:''}));return b;}));
  }
  order.forEach((file,i)=>{
   const b=strip.children[i],p=now.pictures.find(p=>p.file===file),n=p?.doubts.length,state=isInWork(file)?'doing':!p?.words?'empty':n?'doubt':'';
   b.dataset.state=state;b.dataset.count=n;b.title=file;b.setAttribute('aria-label',file+{doing:'，正在處理',empty:'，還沒有描述',doubt:'，'+n+' 句可能寫錯','':''}[state]);
   if(file===shown.file)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');
  });
 }
 const stepPic=by=>{const next=shown&&order[order.indexOf(shown.file)+by];if(next)turnPic(next);};
 photo.onload=()=>{el('picState').hidden=true;photo.hidden=false;picZoom.refresh();};
 photo.onerror=()=>{if(pic.open){photo.hidden=true;el('picState').hidden=false;el('picState').textContent='無法載入圖片，檔案可能已移動。';}};
 el('picBack').onclick=()=>stepPic(-1);el('picNext').onclick=()=>stepPic(1);
 for(const [id,on] of [['picWhole',false],['picCut',true]])el(id).onclick=()=>{cutToo=on;if(shown)fillPic();};
 hint.oninput=()=>{if(shown){hints.set(shown.file,hint.value);fillPic();}};
 hint.onchange=keepHint;
 hint.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&!e.repeat&&!el('picWrite').disabled){e.preventDefault();el('picWrite').click();}};
 el('picWrite').onclick=()=>{
  const file=shown?.file,name=now?.name,said=hint.value.trim();if(!file||shown.waits())return;
  shown.deeds.picWrite(said).then(out=>{if(!out&&now?.name===name&&shown?.file===file)fillPic();}); // It stays in its field, also when it did not arrive.
 };
 for(const id of ['picCheck','picClear','picRecut','picOnly','picExam','picDrop'])el(id).onclick=()=>shown?.deeds[id]();
 // In a picture that is enlarged the arrow keys move it, as everywhere.
 pic.addEventListener('keydown',e=>{
  const by={ArrowLeft:-1,ArrowRight:1}[e.key];if(!by||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.target.closest('textarea,select,[type=text]')||photo.parentElement.contains(e.target)&&el('picZoom').value!=='fit')return;
  e.preventDefault();e.stopPropagation();stepPic(by);
 },true);
 pic.addEventListener('pointerdown',e=>{backdrop=e.target===pic;});
 pic.addEventListener('click',e=>{if(backdrop&&e.target===pic)pic.close();backdrop=false;});
 // The words go back to their card, and what can still be undone stays in reach.
 function leavePic(){
  const last=shown;if(!last)return null;
  leaveCard();shown=null;bringIn(photo,[]);delete photo.dataset.of;photo.removeAttribute('src');photo.hidden=true;el('picStrip').replaceChildren();delete el('picStrip').dataset.files;
  if(pic.contains(el('toast')))(dialog.open?dialog:document.body).append(el('toast'));
  return last;
 }
 pic.addEventListener('close',()=>{if(pic.open)return;const last=leavePic();if(last?.item.isConnected){last.pair.focus({preventScroll:true});last.item.scrollIntoView({block:'nearest'});}});
 // One trial picture in the whole window. The keys, the buttons and a finger go to another scene or to another result. The place and the scale stay, so only the difference moves.
 const trial=el('trialDialog'),trialPhoto=el('trialPhoto'),trialOwn=el('trialOwn'),trialCut=el('trialCut'),trialZoom=wireCanvasZoom(trialPhoto.parentElement,trialPhoto,el('trialZoom'),[[trialOwn.parentElement,trialOwn]],{alike:true,stage:el('trialStage')});
 const stepsOf=r=>r.file?r.steps+' 步':'沒有訓練',loaded=new Map();
 let viewed=null; // {from: what was pressed, scene: its place, row: the result, way: how it is compared}
 // Pictures that were seen or may be next stay in the page while the view is open. Between two of them nothing flickers.
 function load(src){
  if(!loaded.has(src)){
   const here=fetch(src).then(async r=>{if(!r.ok)throw Error();const url=URL.createObjectURL(await r.blob()),image=new Image();image.src=url;await image.decode();return {url,image};});
   loaded.set(src,here);here.catch(()=>loaded.delete(src));
  }
  return loaded.get(src);
 }
 function showLarge(img,src,tell=()=>{}){
  if(img.dataset.of===src)return;
  img.dataset.of=src;let here=false;
  if(!src){img.hidden=true;return img.removeAttribute('src');}
  const gone=text=>{img.hidden=true;tell(text);};
  load(src).then(({url})=>{here=true;if(img.dataset.of!==src)return;img.src=url;img.hidden=false;trialZoom.refresh();tell('');},()=>{here=true;if(img.dataset.of!==src)return;delete img.dataset.of;gone('無法載入圖片，檔案可能已移動。');}); // The next look tries again.
  setTimeout(()=>{if(!here&&img.dataset.of===src)gone('正在載入圖片…');},120);
 }
 const setCut=share=>{const n=Math.max(0,Math.min(100,share));el('trialStage').style.setProperty('--cut',n.toFixed(2)+'%');trialCut.setAttribute('aria-valuenow',Math.round(n));};
 function openTrial(from,scene,row,way){
  if(trial.open||!row)return;
  viewed={from,scene,row,way};trialZoom.reset();setCut(50);trial.showModal();turnTrial({});trialPhoto.parentElement.focus({preventScroll:true});
 }
 function turnTrial(next){
  Object.assign(viewed,next);fillTrial();el('trialSteps').querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
  // First the other results of this scene, then what the arrows lead to.
  const {row,scene}=viewed,others=[...now.results.map(r=>r.pictures[scene]),row.pictures[scene+1],row.pictures[scene-1]].filter(Boolean),mine=row.pictures[scene];
  void Promise.resolve(mine&&load(pictureAt(mine,true))).catch(()=>{}).then(()=>{if(viewed?.row.file===row.file&&viewed.scene===scene)for(const file of others)load(pictureAt(file,true)).catch(()=>{});});
 }
 const stepScene=by=>{if(now.scenes[viewed.scene+by])turnTrial({scene:viewed.scene+by});};
 const stepResult=by=>{const row=now.results[now.results.findIndex(r=>r.file===viewed.row.file)+by];if(row)turnTrial({row});};
 // Also at every look of the page. A new result joins the line, and what somebody looks at stays, even when its training is no longer listed.
 function fillTrial(){
  const {results,scenes,run}=now;if(!scenes.length)return trial.close();
  const row=viewed.row=results.find(r=>r.file===viewed.row.file)??viewed.row,n=viewed.scene=Math.min(viewed.scene,scenes.length-1),scene=scenes[n],file=row.pictures[n],name=stepsOf(row);
  const way=!scene.file?'one':viewed.way==='cut'&&!file?'pair':viewed.way,note=r=>r.pictures[n]?'':trialNote(run,now.next,r),state=el('trialState'),put=(id,text)=>{if(el(id).textContent!==text){el(id).textContent=text;el(id).classList.remove('open');}};
  put('trialTitle','第 '+(n+1)+' 題 · '+name);put('trialWords',(scene.file?'考題：':'')+scene.words);el('trialWords').title=scene.words;put('trialName',name);put('trialAt',(n+1)+' / '+scenes.length);
  el('trialStage').dataset.way=way;el('trialWays').hidden=!scene.file;for(const b of el('trialWays').children)b.setAttribute('aria-pressed',b.value===viewed.way);
  el('trialBack').disabled=!n;el('trialNext').disabled=n===scenes.length-1;
  const box=el('trialSteps'),listed=JSON.stringify(results.map(r=>r.file));
  if(box.dataset.now!==listed){
   const held=box.contains(document.activeElement)?document.activeElement.value:null;box.dataset.now=listed;
   box.replaceChildren(...results.map(r=>{const b=document.createElement('button');b.type='button';b.value=r.file??'';b.textContent=stepsOf(r);b.onclick=()=>turnTrial({row:now.results.find(x=>x.file===r.file)??r});return b;}));
   if(held!==null)[...box.children].find(b=>b.value===held)?.focus({preventScroll:true});
  }
  results.forEach((r,i)=>{const b=box.children[i],why=note(r);b.setAttribute('aria-pressed',r.file===row.file);b.classList.toggle('waits',!!why);b.title=why;b.setAttribute('aria-label',stepsOf(r)+(why&&'（'+why+'）'));});
  trialPhoto.alt=name+'：'+scene.words;showLarge(trialOwn,scene.file?pictureAt(scene.file)+'?large=1':'');
  showLarge(trialPhoto,file?pictureAt(file,true):'',text=>{state.textContent=text;});if(!file)put('trialState',note(row));
  const focus=document.activeElement;if(!trial.contains(focus)||focus.disabled||!focus.checkVisibility())trialPhoto.parentElement.focus({preventScroll:true}); // Or the keys would go nowhere.
 }
 unfolds(el('trialWords'));el('trialBack').onclick=()=>stepScene(-1);el('trialNext').onclick=()=>stepScene(1);
 for(const b of el('trialWays').children)b.onclick=()=>turnTrial({way:b.value});
 // With Shift the arrows move a picture that is enlarged.
 trial.addEventListener('keydown',e=>{
  const side={ArrowLeft:-1,ArrowRight:1}[e.key],up={ArrowUp:-1,ArrowDown:1}[e.key];
  if(!side&&!up||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.target.closest('select'))return;
  e.preventDefault();e.stopPropagation();
  if(up)stepResult(up);else if(e.target===trialCut)setCut(Number(trialCut.getAttribute('aria-valuenow'))+2*side);else stepScene(side);
 },true);
 trialCut.onpointerdown=e=>{if(e.button!==0)return;e.preventDefault();trialCut.setPointerCapture(e.pointerId);trialCut.focus({preventScroll:true});};
 trialCut.onpointermove=e=>{if(!trialCut.hasPointerCapture(e.pointerId)||trialZoom.both())return;const r=trialOwn.parentElement.getBoundingClientRect();setCut((e.clientX-r.left)/r.width*100);};
 trialZoom.join(trialCut); // The line lies over the middle, where one of two fingers often comes down.
 wireWipe(el('trialStage'),e=>e.target!==trialCut&&el('trialZoom').value==='fit',(x,y)=>{if(Math.abs(x)>Math.abs(y))stepScene(x<0?1:-1);else stepResult(y<0?1:-1);});
 trial.addEventListener('close',()=>{
  if(trial.open)return; // Opened again before this was heard.
  const from=viewed?.from;viewed=null;
  for(const img of [trialPhoto,trialOwn]){delete img.dataset.of;img.hidden=true;img.removeAttribute('src');}
  for(const here of loaded.values())here.then(({url})=>URL.revokeObjectURL(url),()=>{});
  loaded.clear();el('trialState').textContent='';[from,el('liveTrials').querySelector('button'),el('trainClose')].find(e=>e?.checkVisibility()).focus({preventScroll:true}); // The end of a run turns to another side meanwhile.
 });
 const edge=el('trainEdge'),ownSides=[el('trainWide'),el('trainHigh')],ownEdge=()=>typeof now.settings['圖片邊長']==='string'?now.settings['圖片邊長'].split('x'):null;
 const learned=()=>now.pictures.filter(p=>!now.settings['考題'].includes(p.file)).map(p=>p.learned);
 function showSettings(){
  if(document.activeElement!==lookInput)lookInput.value=now.settings['畫風說明'];
  for(const input of fields)if(document.activeElement!==input){
   const value=input===edge&&ownEdge()?'own':now.settings[input.dataset.key];
   if(input.tagName==='SELECT'&&![...input.options].some(o=>o.value===String(value)))input.add(new Option(String(value),String(value)));
   input.value=Array.isArray(value)?value.join('\n'):value;
  }
  const own=ownEdge();el('trainOwn').hidden=!own;
  for(const [n,input] of ownSides.entries())if(own&&document.activeElement!==input)input.value=own[n];
  const sizes=[...new Map(learned().map(size=>[size.join(' × '),size[0]*size[1]]))].sort((a,b)=>a[1]-b[1]).map(([name])=>name);
  el('trainEdgeNote').textContent=!sizes.length?'':[sizes.length<2?(own?'每張保持自己的比例，用 ':'每張都用 ')+sizes[0]+'。':own?'每張保持自己的比例，像素和 '+own.join(' × ')+' 差不多。':now.settings['圖片邊長']?'':'最小的用 '+sizes[0]+'，最大的用 '+sizes.at(-1)+'。',
   own&&own[0]*own[1]>1920*1080?'比 1920 × 1080 大，會更慢，也更吃顯示卡記憶體。':''].join('');
 }
 let versionsShown='',scenesShown='';
 function showResults(){
  const rows=now.results;el('trainResults').hidden=el('trainUse').hidden=!rows.length;if(!rows.length)return;
  if(!rows.some(r=>r.file===version))version=rows.at(-1).file;
  const listed=JSON.stringify([now.name,rows.map(r=>r.file)]);
  if(versionsShown!==listed){
   versionsShown=listed;
   el('trainVersions').replaceChildren(...rows.map(r=>{
    const label=document.createElement('label'),radio=document.createElement('input'),text=document.createElement('span');
    radio.type='radio';radio.name='train-version';radio.value=r.file??'';text.textContent=stepsOf(r);
    radio.onchange=()=>{version=r.file;showResults();showKeep();};label.append(radio,text);return label;
   }));
  }
  const strip=el('trainVersions');for(const radio of document.getElementsByName('train-version'))if(radio.checked=radio.value===(version??''))strip.scrollLeft=radio.parentElement.offsetLeft-strip.offsetLeft-(strip.clientWidth-radio.parentElement.offsetWidth)/2;
  const asked=JSON.stringify([now.name,now.scenes]);
  if(scenesShown!==asked){
   scenesShown=asked;
   el('trainScenes').replaceChildren(...now.scenes.map((scene,n)=>{
    const item=document.createElement('figure'),view=document.createElement('button'),said=document.createElement('figcaption');
    view.type='button';view.setAttribute('aria-haspopup','dialog');
    if(scene.file){const own=document.createElement('img');own.src=pictureAt(scene.file);own.alt='你的圖';own.className='own';view.append(own);}
    const drawn=document.createElement('img'),note=document.createElement('span');drawn.className='drawn';drawn.alt='畫出來的';note.className='not-drawn';view.append(drawn,note);
    view.onclick=()=>openTrial(view,n,now.results.find(r=>r.file===version),'pair');
    said.textContent=(scene.file?'考題：左邊是你的圖。':'')+scene.words;said.title=scene.text&&scene.text!==scene.words?'補寫成：'+scene.text:scene.words;item.append(view,unfolds(said));return item;
   }));
  }
  const row=rows.find(r=>r.file===version),missing=trialNote(now.run,now.next,row);
  el('trainScenes').querySelectorAll('.drawn').forEach((img,i)=>{
   const file=row.pictures[i],src=file?pictureAt(file,true):'',view=img.parentElement,note=file?'':missing;view.classList.toggle('waits',!file);
   if(img.nextSibling.textContent!==note)img.nextSibling.textContent=note;
   view.setAttribute('aria-label','放大：'+now.scenes[i].words+(note&&'（'+note+'）'));
   if(img.getAttribute('src')!==src){if(src)img.src=src;else img.removeAttribute('src');}
  });
  const use=el('trainUse');use.textContent=version?'用 '+row.steps+' 步這份':'選一份';use.disabled=!version;use.className=now.next==='pick'?'primary':'button';
 }
 // The look that has results of this training, or the one that the picked result would make.
 el('trainExport').onclick=()=>{
  el('trainKeep').open=false;
  const row=now.results.find(r=>r.file===version&&r.file),own=ownLooks.find(x=>x.loras?.some(l=>madeBy(l.file)?.name===now.name));
  void readTrained().then(()=>{if(now)return openPack(own??(row?withLora({name:now.name,text:''},row.file,{words:now.look}):null),now.name);});
 };
 const straight=()=>!!now.settings['寫完就訓練']; // The training begins by itself when the words are there.
 // What comes and goes with the words stands below the switches. A click that begins on a switch must also end there.
 const withWords=()=>now.pictures.filter(p=>p.words||p.older.length);
 function showWriting(){
  const some=now.pictures.filter(p=>p.words),full=withWords(),left=some.filter(p=>!p.checked).length,bad=now.pictures.filter(p=>p.doubts.length).length,busy=!!now.run?.going||!!now.elsewhere;
  const again=el('trainAgain'),compare=el('trainCheck'),only=el('trainDoubts');grid.classList.toggle('rich',now.settings['描述長度']==='rich');
  el('trainStraight').checked=straight();el('trainFix').checked=now.settings['自動修正'];el('trainPointsRow').hidden=!now.settings['自動修正']&&!several()||now.settings['描述長度']!=='rich';el('trainPhrasesRow').hidden=now.settings['描述長度']!=='rich';el('trainFixNote').hidden=!now.settings['自動修正']||now.measured;el('trainUnfixed').hidden=!straight()||now.settings['自動修正']||several();
  el('trainFixRow').hidden=several();const plain=now.settings['純提示'];el('trainDraftsNote').hidden=plain?!(now.settings['寫幾份']>1):!several()||now.measured;el('trainDraftsNote').textContent=plain?'用「純 prompt」時只寫一份':'這個檢查模型沒測過，合成時可能選錯'; // Making one out of several puts them right anyway.
  drawEfforts();
  if(document.activeElement!==el('trainPoints'))el('trainPoints').value=now.points;
  again.hidden=!some.length;again.disabled=busy;again.textContent=armed==='*'?'再按一次，'+now.pictures.length+' 張都重寫'+(straight()?'，然後訓練':''):'全部重寫';
  const clear=el('trainClear');clear.hidden=!full.length;clear.disabled=busy;clear.textContent=armed==='**'?'再按一次，'+full.length+' 張的描述都清空':'全部清空';
  const none=el('trainEmpty');none.hidden=!now.pictures.length;none.disabled=busy;none.textContent=armed==='***'?'再按一次，'+now.pictures.length+' 張都移除':'全部移除';
  showHarness();
  compare.hidden=!some.length;compare.disabled=busy||!left;compare.textContent=left?'檢查有沒有寫錯 · '+left+' 張':'都檢查過了';
  el('trainAll').hidden=!now.pictures.length;
  if(!bad)grid.classList.remove('doubted');const on=grid.classList.contains('doubted');
  const drop=el('trainDrop'),n=now.pictures.reduce((sum,p)=>sum+p.doubts.length,0);drop.hidden=!n;drop.disabled=busy;drop.textContent='可能寫錯的都拿掉 · '+n+' 句';
  only.hidden=!bad;only.setAttribute('aria-pressed',on);only.textContent=on?'顯示全部圖片':'只看可能寫錯的 · '+bad+' 張';
 }
 // What the model is told in every step. It can be read here, and some of the steps can be left out.
 function showHarness(){
  const pure=now.settings['純提示'],all=el('trainSent');el('trainPlain').checked=pure;all.hidden=!pure;if(all.lastChild.textContent!==now.sent)all.lastChild.textContent=now.sent;
  el('trainAsked').inert=pure;el('trainFix').disabled=pure;el('trainFix').parentElement.title=pure?'用「純 prompt」時不會自動修正':'';el('trainDrafts').disabled=pure;
  const box=el('trainAsked'),next=JSON.stringify([now.name,now.harness]),off=now.harness.filter(s=>!s.on).length;
  el('trainOff').textContent=pure?'純 prompt':off?'略過 '+off+' 步':'';if(box.dataset.now===next)return;
  const open=new Set([...box.querySelectorAll('details[open]')].map(d=>d.dataset.key)),focus=box.contains(document.activeElement)?document.activeElement.dataset.key:'';box.dataset.now=next;
  box.replaceChildren(...now.harness.map(s=>{
   const make=(tag,more,...kids)=>{const n=Object.assign(document.createElement(tag),more);n.append(...kids);return n;};
   const tick=make('input',{type:'checkbox',checked:s.on,disabled:!s.optional,ariaLabel:s.name});tick.dataset.key=s.key;
   tick.onchange=()=>void act('settings',()=>({'略過的指示':now.harness.filter(x=>x.key===s.key?!tick.checked:!x.on).map(x=>x.key)}));
   const text=make('details',{open:open.has(s.key)},make('summary',{textContent:'看內容'}),make('pre',{textContent:s.text}));text.dataset.key=s.key;
   return make('div',{className:'train-step'},make('label',{},tick,make('span',{textContent:s.name}),...(s.optional?[]:[make('small',{className:'quiet',textContent:'一定會做'})])),make('small',{className:'quiet',textContent:s.note}),text);
  }));
  if(focus)box.querySelector('input[data-key="'+focus+'"]')?.focus({preventScroll:true});
 }
 el('trainAgain').onclick=()=>{
  if(armed!=='*'){armed='*';return showWriting();}
  armed='';run('describe',{all:true});
 };
 el('trainClear').onclick=()=>{
  if(armed!=='**'){armed='**';return showWriting();}
  armed='';el('trainAll').open=false;void clearWords(withWords().map(p=>p.file));
 };
 el('trainEmpty').onclick=async()=>{
  if(armed!=='***'){armed='***';return showWriting();}
  armed='';el('trainAll').open=false;const name=now.name,files=now.pictures.map(p=>p.file);
  if(await act('remove',{files},name)){wayBack('已移除 '+files.length+' 張圖。',()=>act('remove',{files,back:true},name));el('trainPick').focus({preventScroll:true});}
 };
 el('trainCheck').onclick=()=>run('check');
 el('trainOnward').onclick=()=>run('train',{onward:true});
 el('trainDrop').onclick=async()=>{el('trainAll').open=false;if(await act('drop',{},now.name))toast('拿掉了。按描述下面的 ‹ 可以拿回來。');};
 el('trainDoubts').onclick=()=>{grid.classList.toggle('doubted');showWriting();};
 function showKeep(){
  el('trainKeep').hidden=false;el('trainForget').firstChild.textContent=armed===now.name?'再按一次就永久刪除':'刪除這個訓練';
 }
 const HINTS={
  open:'加入同一種畫風的圖，可以選檔、選資料夾或拖進來。長寬可以不一樣，人物、角度和場景越不同越好。',
  describe:'模型會看圖，把空白的描述一次寫完，再{fix}。已經有字的不會動。只想改其中一張，按那張圖上的 ⋯。',
  straight:'模型會把空白的描述寫完，{fix}，然後直接開始訓練，訓練約 {}。不會停下來等你看。訓練時還是可以生圖，它會先讓你畫。關掉網頁也會繼續。',
  cut:'模型會圈出每張圖的主體。原圖不會改，做完可以拉滑桿檢查。',
  train:'先看過每一段描述，寫錯的改掉。改過之後可以按「檢查有沒有寫錯」。訓練時還是可以生圖，它會先讓你畫。關掉網頁也會繼續。',
  merged:'描述合成好了，可以直接訓練。想改就直接打字，想看初稿按 ‹。訓練時還是可以生圖，它會先讓你畫。關掉網頁也會繼續。',
  cutout:'拉滑桿檢查去背，圈錯的按 ⋯ 重做，或改成不去背。描述合成好了，可以直接訓練。訓練時還是可以生圖，它會先讓你畫。關掉網頁也會繼續。',
  checked:'拉滑桿檢查去背，圈錯的按 ⋯ 重做，或改成不去背。描述改過之後，可以按「檢查有沒有寫錯」。訓練時還是可以生圖，它會先讓你畫。關掉網頁也會繼續。',
  try:'每一份都用同樣的句子畫一次，才能比較。',
  pick:'挑畫法像、而且每個人還是不同人的那一份。',
 };
 const long=m=>m<90?m+' 分鐘':(m/60).toFixed(1)+' 小時';
 function showFoot(){
  const run=now.run,going=!!run?.going,empty=now.pictures.filter(p=>!p.words).length,bare=now.uncut.length,first=el('trainCutNow');
  stop.hidden=!going;bar.hidden=!going||trains()&&dialog.dataset.tab==='run';el('trainSpin').hidden=bar.hidden;el('trainClock').hidden=bar.hidden||!run.file&&!(trains()&&held);go.hidden=going||!!adding;el('trainOnward').hidden=true;
  el('trainRestart').hidden=go.hidden||now.next==='open'||!el('trainRestart').textContent; // It only tells. The button works.
  showNeeds();
  first.hidden=go.hidden||now.next!=='describe'||!bare;first.textContent='先去背 · '+bare+' 張';first.disabled=!!now.elsewhere;
  const waits=going?run.waits?.length??0:0;el('trainLine').hidden=!waits;el('trainLine').textContent='排隊 '+waits+' 張';
  if(going){
   if(trains()){bar.max=1;if(held)bar.value=most;else bar.removeAttribute('value');}else if(run.total){bar.max=run.total;bar.value=run.done+portion();}else bar.removeAttribute('value');
   stop.disabled=!!run.stopping;stop.textContent=run.stopping?'正在停止…':'停止';
   if(bar.hidden)return say('要生圖就照常送出，訓練會先讓你畫。可以關掉網頁，它會繼續。'+(canTell()?'網頁開著的話，做完會跳通知。':''));
   return say(run.text+(run.total?'，做完 '+run.done+' / '+run.total:'')+(run.step==='describe'&&run.whole&&!run.stopping&&straight()?'。寫完會接著訓練。':''));
  }
  go.textContent={open:'加入圖片',describe:(straight()?'寫描述並訓練 · ':'讓模型寫描述 · ')+empty+' 張',cut:'去背 · '+bare+' 張',train:'開始訓練 · 約 '+long(now.minutes),try:'試畫比較',pick:'重新訓練 · 約 '+long(now.minutes)}[now.next];
  const rest=now.rest,onward=el('trainOnward'),on=!!rest?.same&&!['open','describe','cut'].includes(now.next);onward.hidden=!on;onward.disabled=!!now.elsewhere;
  if(on){onward.textContent='從第 '+rest.step+' 步接著練 · 約 '+long(rest.minutes);if(now.next==='train')go.textContent='重新訓練 · 約 '+long(now.minutes);}
  go.className=on||now.next==='pick'?'text-action':'primary';go.disabled=!!now.elsewhere&&now.next!=='open';
  if(adding)return say(adding);
  if(now.elsewhere)return say('「'+now.elsewhere+'」正在處理，做完才能開始。');
  const own=run&&run.text!==read&&(run.failed||run.tells||run.text.startsWith('已停止'));
  if(told&&!own)return say(told.text,told.failed);
  if(!own&&rest&&now.next!=='open')return say(rest.same?'上次練到第 '+rest.step+' / '+rest.steps+' 步。接著練，前面的不用重來。':'圖片、描述或設定改過了，所以不能從第 '+rest.step+' 步接著練。要重新訓練。');
  const whole=now.pictures.every(p=>p.merged&&!p.merged.waits&&!p.doubts.length); // Nothing is left to look at.
  say(own?run.text:HINTS[now.next==='train'&&(now.settings['去背']||whole)?whole?now.settings['去背']?'cutout':'merged':'checked':now.next==='describe'&&straight()?'straight':now.next].replace('{}',long(now.minutes)).replace(/，(再?)\{fix\}/,(_,then)=>now.settings['純提示']?'':'，'+then+(several()?'把每張的 '+now.settings['寫幾份']+' 份合成一份':now.settings['自動修正']?'自動修正':'檢查一次')),own&&run.failed);
 }
 // What the training needs, looked at again and again until it begins. It only tells: the button works with any of it missing.
 let needs=null,seeking='';
 const about=()=>JSON.stringify([now.name,now.next,...['描述模型','檢查模型','純提示','寫完就訓練'].map(k=>now.settings[k])]);
 async function seek(){
  const wanted=about();if(seeking===wanted)return;seeking=wanted;
  try{const found=(await ask(address(now.name,'/needs'))).needs;if(now&&about()===wanted){needs=found;showNeeds();}}catch{/* The next look may do better. */} // It may take seconds, and by then another model may be chosen.
  finally{if(seeking===wanted)seeking='';}
 }
 function showNeeds(){
  if(now.run?.going||now.elsewhere)needs=null; // Nobody looks during a run, so this would be old at its end.
  const box=el('trainNeeds'),next=JSON.stringify(needs);box.hidden=go.hidden||!!now.run?.going||!!now.elsewhere;if(box.hidden||box.dataset.now===next)return;box.dataset.now=next;
  // The line has its place from the start. An answer that comes seconds later must not push up what somebody is about to click.
  if(!needs){box.dataset.verdict='';box.firstChild.textContent='正在確認模型有沒有到齊…';return void box.lastChild.replaceChildren();}
  const node=(tag,more={},...kids)=>{const n=Object.assign(document.createElement(tag),more);n.append(...kids);return n;};
  const some=v=>needs.filter(x=>x.verdict===v),bad=some('no'),later=some('unsure'),worst=bad.length?'no':later.length?'unsure':'yes';
  box.dataset.verdict=worst; // Only the person opens it. By itself it would take the room of the pictures, on a phone nearly all of it.
  box.firstChild.textContent=VERDICTS[worst][0]+' '+(bad.length?'還缺 '+bad.length+' 項：'+bad.map(x=>x.what).join('、')+'。補好會自己變綠':later.length?'有 '+later.length+' 項要開始之後才能確認':'需要的模型都準備好了');
  box.lastChild.replaceChildren(...[...bad,...later,...some('yes')].map(x=>{
   const said=node('small',{textContent:x.todo});if(x.link)said.append(' ',node('a',{href:x.link,target:'_blank',rel:'noopener noreferrer',textContent:'下載頁 ↗'}));
   const li=node('li',{},node('span',{className:'mark',role:'img',ariaLabel:VERDICTS[x.verdict][1],textContent:VERDICTS[x.verdict][0]}),node('span',{},x.what+(x.name?'：'+x.name:''),...(x.todo?[said]:[])));
   li.dataset.verdict=x.verdict;return li;
  }));
 }
 // A run of an hour or more. Between two answers of the workbench its clock goes on here, once a second.
 let clock=0,held=null,since=0,most=0;
 const inWork=()=>{const run=now?.run;return !run?.going||!run.file?[]:run.doing?.length?run.doing:[run];}; // The pictures in work, the oldest first. A fast engine has several at the same time.
 const isInWork=file=>inWork().some(work=>work.file===file);
 const working=work=>(Date.now()-work.begun)/1000; // Seconds that the model has had this picture.
 const portion=()=>inWork().reduce((sum,work)=>sum+(work.usual?Math.min(.95,working(work)/work.usual):0),0); // The share of these pictures that is probably done.
 const ending=left=>{
  const step=left>1200?300000:60000,at=new Date(Math.ceil((Date.now()+left*1000)/step)*step),days=Math.round((new Date(at).setHours(0,0,0,0)-new Date().setHours(0,0,0,0))/864e5);
  return (days===1?'明天 ':days>1?days+' 天後 ':'')+String(at.getHours()).padStart(2,'0')+':'+String(at.getMinutes()).padStart(2,'0');
 };
 function tick(){
  const run=now?.run;if(!run?.going)return;
  const at=Date.now();if(held)held=steadyLeft(held,held.id,NaN,at);
  const works=inWork(),slow=work=>working(work)>Math.max(90,3*(work.usual||60*(several()?now.settings['寫幾份']:1)));
  for(const work of works){
   const own=formatDuration(working(work)),chip=cardOf(work.file)?.item.querySelector('.train-doing>span');
   const part=/第 \d+ \/ \d+ 份/.exec(work.text)?.[0]??'',deed=/寫描述|合成|檢查|修正|去背/.exec(work.text)?.[0];if(chip)chip.textContent=(part||deed==='合成'?(part||deed)+' · ':'')+own;
   if(shown?.file===work.file)el('picBusy').lastChild.textContent='正在'+(deed??'處理')+(part?'，'+part:'')+' · '+own;
  }
  if(works.length){
   const one=works.length<2;
   el('trainClock').textContent=(one?'這張 ':'最久的一張 ')+formatDuration(working(works[0]))+' · '+(works.some(slow)?(one?'這張':'有一張')+'比較久，還在等模型':held?held.left<1.5?'快好了':'全部還要約 '+longLeft(held.left)+'，預計 '+ending(held.left)+' 完成':'第一張要先載入模型，做完才知道還要多久');
   if(run.total&&!trains())bar.value=run.done+portion();
  }
  if(!trains())return;
  if(!held){el('liveLeft').textContent=works.length?(works.length<2?'這張 ':'最久的一張 ')+formatDuration(working(works[0])):'';return;}
  const spent=(at-since)/1000,share=Math.min(.99,spent/(spent+held.left||1));most=Math.max(most,share);
  const percent=Math.floor(most*100);el('livePercent').textContent=tabs.children[1].lastChild.textContent=percent+'%';bar.value=most;
  if(!run.file)el('trainClock').textContent=percent+'% · '+(held.left<1.5?'快好了':'還要約 '+longLeft(held.left))+(run.curve?.length?' · 誤差 '+run.curve.at(-1)[1].toFixed(3):'');
  el('liveRing').setAttribute('aria-valuenow',percent);el('liveRing').style.setProperty('--part',(most*100).toFixed(2));
  el('liveLeft').textContent=held.left<1.5?'快好了':'還要約 '+longLeft(held.left);
  el('liveEnd').textContent=!run.phase?'':'預計 '+ending(held.left)+' 完成'+(run.after>0?'，含試畫約 '+Math.max(1,Math.round(run.after/60))+' 分鐘':'');
 }
 // Whoever points at the curve reads the error of that step. It is kept as a step, so it stays the same while new ones come in.
 const curve=el('liveCurve'),lastStep=run=>Math.max(run.phase==='train'?run.total:0,run.curve.at(-1)[0]);
 let looked=null,curveRun;
 function showCurve(){
  const run=now.run,points=run.curve??[];if(curveRun!==run.began){curveRun=run.began;looked=null;}
  el('liveCurveBox').hidden=points.length<2;if(points.length<2)return;
  const total=lastStep(run),c=curveOf(points,total),n=looked===null?-1:nearestPoint(points,looked),spot=el('liveSpot'),dot=el('liveDot'),error=p=>p[1].toFixed(3);
  const saved=now.results.filter(r=>r.steps<=total&&r.file?.includes('-v'+run.version+'-')).map(r=>'M'+ +(r.steps/total*100).toFixed(2)+',40V34').join('');
  for(const [name,d] of [['.line',c.line],['.under',c.under],['.saved',saved]])curve.querySelector(name).setAttribute('d',d);
  dot.style.left=c.at.at(-1)[0]+'%';dot.style.top=c.at.at(-1)[1]/40*100+'%';
  spot.hidden=n<0;if(n>=0){spot.style.left=c.at[n][0]+'%';spot.style.setProperty('--at',c.at[n][1]/40*100+'%');}
  el('liveHigh').textContent=c.high.toFixed(3);el('liveLow').textContent=c.low.toFixed(3);
  const said=el('liveCurveNow'),point=points.at(n);said.textContent=n<0?error(points[0])+' → '+error(point):'第 '+point[0]+' 步 · 誤差 '+error(point);said.classList.toggle('quiet',n<0);
  for(const [key,value] of Object.entries({min:points[0][0],max:points.at(-1)[0],now:point[0],text:'第 '+point[0]+' 步，誤差 '+error(point)}))if(curve.getAttribute('aria-value'+key)!==String(value))curve.setAttribute('aria-value'+key,value);
 }
 const lookAt=step=>{looked=step;if(now?.run?.curve?.length>1)showCurve();};
 curve.onpointerdown=curve.onpointermove=e=>{
  const points=now?.run?.curve,box=curve.getBoundingClientRect();if(e.isPrimary&&points?.length>1)lookAt(points[nearestPoint(points,(e.clientX-box.left)/box.width*lastStep(now.run))][0]);
 };
 curve.onpointerleave=curve.onblur=()=>lookAt(null); // A finger that is lifted leaves as well.
 curve.onfocus=()=>{if(looked===null&&curve.matches(':focus-visible'))lookAt(now?.run?.curve?.at(-1)?.[0]??null);};
 curve.onkeydown=e=>{
  const points=now?.run?.curve,by={ArrowLeft:-1,ArrowRight:1,Home:-Infinity,End:Infinity}[e.key];if(!by||!points?.length||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
  e.preventDefault();lookAt(points[Math.min(points.length-1,Math.max(0,(looked===null?points.length-1:nearestPoint(points,looked))+by))][0]);
 };
 function showLive(){
  const run=now.run,on=!!run?.going&&['train','try'].includes(run.step);el('trainLive').hidden=!on;
  if(!run?.going||!Number.isFinite(run.elapsed)){clearInterval(clock);clock=0;held=null;return;}
  if(held?.id!==run.began)most=0; // Another run.
  for(const work of inWork())work.begun=Date.now()-work.spent*1000;
  since=Date.now()-run.elapsed*1000; // Without the time for which it let others draw.
  held=steadyLeft(held,run.began,Number.isFinite(run.left)?run.left+(run.after||0):NaN,Date.now());
  clock||=setInterval(()=>{if(dialog.open)tick();else{clearInterval(clock);clock=0;}},1000);
  if(!on)return;
  const ready=run.phase==='ready'||!!run.file;el('liveTitle').textContent=run.text+(run.phase==='train'&&run.trying==null?' · 第 '+run.done+' / '+run.total+' 步':'');el('liveRing').classList.toggle('ready',ready);
  const phases=[...el('livePhases').children],place=phases.findIndex(x=>x.dataset.phase===run.phase);el('livePhases').hidden=run.step!=='train';
  phases.forEach((x,i)=>{x.className=i<place?'past':'';if(i===place)x.setAttribute('aria-current','step');else x.removeAttribute('aria-current');});
  showCurve();
  // What was drawn last comes first. The others keep their elements, so only a new one appears.
  const drawn=run.trials??[],strip=el('liveTrials'),names=new Set(drawn.map(([file])=>file)),made=[...new Set(drawn.map(([,steps])=>steps))];strip.hidden=!drawn.length;strip.style.setProperty('--asks',now.scenes.length||1);
  for(const old of [...strip.children])if(!names.has(old.dataset.file))old.remove();
  drawn.forEach(([file,steps,scene],i)=>{
   let item=[...strip.children].find(x=>x.dataset.file===file);
   if(!item){
    const img=document.createElement('img'),view=document.createElement('button'),name=document.createElement('figcaption');item=document.createElement('figure');item.dataset.file=file;
    name.textContent=steps?steps+' 步':'沒有訓練';img.src=pictureAt(file,true);img.alt=view.title=name.textContent+'：'+(now.scenes[scene]?.words??'');
    view.type='button';view.setAttribute('aria-haspopup','dialog');view.append(img);item.append(view,name);
    view.onclick=()=>openTrial(view,scene,now.results.find(r=>r.pictures[scene]===file),'one');
   }
   item.style.setProperty('--row',made.indexOf(steps)+1);item.style.setProperty('--column',scene+1); // One line for every result, and one column for every scene.
   if(strip.children[i]!==item)strip.insertBefore(item,strip.children[i]??null);
  });
 }
 const still=change=>holdPlace(grid.closest('.style-editor'),[...grid.children],change);
 // The end of a long run is worth a notice. Its own slow look, because the window of the training may be closed by then.
 const DONE={train:['訓練完成','試畫也畫好了，可以挑一份。'],try:['試畫完成','可以挑一份了。'],describe:['描述寫好了','打開訓練頁就能開始訓練。'],check:['描述檢查好了','有可能寫錯的已經標出來。'],cut:['去背做好了','請檢查圈得對不對。']};
 let watched='',watching=0;
 function watch(name){if(watched===name)return;watched=name;clearInterval(watching);watching=setInterval(peek,15000);}
 async function peek(){
  const name=watched;let out;try{out=await ask('/api/training');}catch{return;}
  if(watched!==name||out.running===name)return;
  clearInterval(watching);watched='';const last=out.last;if(last?.name!==name||last.stopped)return;
  const [title,body]=last.failed?[last.step==='train'?'訓練沒有完成':'訓練的準備沒有做完','打開訓練頁看原因。']:DONE[last.step]??DONE.train;
  tellAway(title,body,()=>{if(!dialog.open)el('trainOpen').click();});
 }
 trainingLook=()=>{if(dialog.open&&now)void look(now.name);};
 trainingRuns=async()=>{if(!watched)try{const out=await ask('/api/training');if(out.running)watch(out.running);}catch{/* The next look may do better. */}return watched;};
 // After a sweep only what needs a look is left on the page, unless somebody is reading or typing in a card. With one description out of several nothing does.
 function sift(state){
  if(sweep!==state.name||state.run?.going)return;
  setSweep('');if(state.run?.step==='train')return; // It went on by itself.
  const bad=state.run?.step==='describe'&&several(state)?0:state.pictures.filter(p=>p.doubts.length).length,left=state.pictures.filter(p=>p.words&&!p.checked).length;
  const more=left?'有 '+left+' 張沒有檢查完，可以再按一次「檢查有沒有寫錯」。':'';if(state.run?.failed||!bad&&!left)return;
  if(!bad)return void(told={text:more});
  const only=!grid.contains(document.activeElement)&&!pic.open;if(only)grid.classList.add('doubted');
  told={text:'檢查好了，'+bad+' 張有可能寫錯的句子。'+(only?'下面先只列出這幾張。':'')+'按一下標出來的句子就會改。'+more};
 }
 function show(state){
  sift(state);now=state;if(state.run?.going)watch(state.name);el('trainNew').hidden=true;el('trainPictures').hidden=false;
  const before=trains();still(()=>{showLive();showPictures();showSettings();showWriting();showResults();showKeep();});showTabs();
  const fresh=placed!==state.name,turns=fresh||trains()!==before&&(before?dialog.dataset.tab==='run':!typing());placed=state.name;if(turns)turnTab(fitting());else showFoot();
  if(shown)fillPic();if(viewed)fillTrial();tick();if(!state.run?.going&&!state.elsewhere&&!adding)void seek();
  if(state.run?.going)warned='';else if(shown&&state.run?.failed&&state.run.text!==read&&state.run.text!==warned)toastError(warned=state.run.text);
 }
 function choose(name){
  leavePic();pic.close();trial.close();hints.clear();clearTimeout(timer);turn++;now=told=needs=kept=null;version=undefined;read=armed='';choice.value=name;grid.classList.remove('doubted');el('trainKeep').hidden=tabs.hidden=true;el('trainKeep').open=el('trainAll').open=el('trainNeeds').open=false;placed='';
  el('trainNew').hidden=!!name;el('trainPictures').hidden=el('trainResults').hidden=el('trainLive').hidden=el('trainUse').hidden=bar.hidden=stop.hidden=go.hidden=el('trainOnward').hidden=el('trainRestart').hidden=el('trainNeeds').hidden=true;
  if(!name){const taken=[...choice.options].map(o=>o.value);el('trainNames').replaceChildren(...ownLooks.filter(x=>!taken.includes(x.name)).map(x=>new Option(x.name,x.name)));for(const c of cards.values())c.item.remove();cards.clear();say('給它一個名字，之後會出現在畫風選單。選現有的名字，練好的 LoRA 會加進那個畫風。');caret(el('trainName'));return;}
  say('');void look(name);
 }
 let listed=0; // A list that comes late must not take away what somebody has begun meanwhile.
 async function list(wanted){
  const mine=++listed,out=await ask('/api/training');if(mine!==listed)return;
  el('trainRestart').textContent=out.restart??'';
  choice.replaceChildren(...out.styles.map(s=>nameOption(s.name,s.name)),new Option('＋ 新的畫風',''));
  choose(wanted??out.running??out.styles[0]?.name??'');
 }
 el('trainOpen').onclick=()=>{dialog.showModal();choice.replaceChildren();el('trainName').value='';list().catch(e=>say(reason(e,'請稍後再開一次。'),true));};
 choice.onchange=()=>choose(choice.value);
 el('trainCut').onchange=()=>void act('settings',{'去背':el('trainCut').checked});
 const split=el('trainSplit'),slide=()=>grid.style.setProperty('--cut',split.value+'%');split.oninput=slide;slide();
 el('trainNew').onsubmit=async e=>{
  e.preventDefault();const name=el('trainName').value.trim();
  try{await ask(address(name,'/create'),{});el('trainName').value='';const held=kept;await list(name);if(held&&choice.value===name)kept=held;}catch(e){say(reason(e,'請再試一次。'),true);}
 };
// A folder may hold anything, and two folders may hold the same name, so every file keeps the place it came from.
 const place=f=>f.place||f.webkitRelativePath||f.name,stem=f=>place(f).replace(/\.[^./]+$/,'');
 const isText=f=>/\.txt$/i.test(f.name),isPicture=f=>/\.(png|jpe?g|webp)$/i.test(f.name),isSystem=f=>/^(\.|desktop\.ini$|thumbs\.db$)/i.test(f.name);
 async function within(entry){
  if(entry.isFile){const file=await new Promise((ok,bad)=>entry.file(ok,bad));file.place=entry.fullPath;return [file];}
  const reader=entry.createReader(),files=[];
  for(let some;(some=await new Promise((ok,bad)=>reader.readEntries(ok,bad))).length;)for(const e of some)files.push(...await within(e));
  return files;
 }
 // A text file with the name of a picture is its description.
 async function add(files,folder=false){
  if(!now||adding)return;
  const texts=new Map(files.filter(isText).map(f=>[stem(f),f])),others=files.filter(f=>!isText(f)&&!isSystem(f)),pictures=folder?others.filter(isPicture):others;
  if(!pictures.length){if(folder)say('這個資料夾裡沒有 PNG、JPG 或 WebP 圖片。',true);return;}
  pictures.sort((a,b)=>place(a).localeCompare(place(b),undefined,{numeric:true}));
  const good=pictures.filter(valid),failed=pictures.filter(f=>!valid(f)).map(f=>f.name),name=now.name;let had=now.pictures.map(p=>p.file),same=0;
  for(const [i,file] of good.entries()){
   adding='正在加入第 '+(i+1)+' / '+good.length+' 張';showFoot();
   const next=await(file.at?act('copy',{path:file.at},name):act('picture',{file:file.name,data:await bytes(file)},name)),added=next?.pictures.find(p=>!had.includes(p.file));
   if(next)had=next.pictures.map(p=>p.file);
   if(!next)failed.push(file.name);
   else if(!added)same++;
   else if(texts.has(stem(file))){const words=(await texts.get(stem(file)).text()).trim();if(words)await act('words',{file:added.file,words},name);}
   if(now?.name!==name)break;
  }
  adding='';if(now?.name!==name)return;
  const news=[],skipped=others.length-pictures.length;
  if(failed.length)news.push(failed.length+' 張沒有加入：'+failed.slice(0,3).join('、')+(failed.length>3?' 等':'')+'。請選每張 '+limits.upload_mib+' MiB 以下的 PNG、JPG 或 WebP。');
  if(same)news.push(same+' 張已經有了，沒有再加一次。');
  if(skipped)news.push('跳過 '+skipped+' 個不是 PNG、JPG 或 WebP 的檔案。');
  if(news.length)told={text:news.join(''),failed:!!failed.length};
  showFoot();
 }
 // Pictures for a training that has no name yet wait here, and go in as soon as it is there.
 function keep(files,folder=false){
  if(now)return add(files,folder); // It opened meanwhile.
  const all=[...kept?.files??[],...files],n=all.filter(isPicture).length;
  if(!n)return say('這個資料夾裡沒有 PNG、JPG 或 WebP 圖片。',true);
  kept={files:all,folder:folder||!!kept?.folder};if(el('trainNew').hidden)return;
  say('先收著 '+n+' 張圖片。取好名稱，按「建立」就會加進去。');caret(el('trainName'));
 }
 el('trainAdd').onclick=()=>el('trainFile').click();
 el('trainPick').onclick=()=>el('trainFolder').click();
 el('trainPc').onclick=()=>adding?toast('正在加入圖片，加完再選。'):noctqPick(files=>void add(files,true)); // The computer copies them itself, and the words beside them too.
 for(const id of ['trainFile','trainFolder'])el(id).onchange=()=>{const files=[...el(id).files];el(id).value='';void add(files,id==='trainFolder');};
 for(const [kind,data] of [['paste','clipboardData'],['drop','dataTransfer']])dialog.addEventListener(kind,e=>{
  const files=[...e[data]?.files??[]];if(!files.length)return;
  e.preventDefault();e.stopPropagation();
  const entries=[...e[data].items].map(i=>i.webkitGetAsEntry?.()).filter(Boolean);
  const take=now?add:keep;
  if(!entries.some(x=>x.isDirectory))return void(now||files.some(isPicture)?take(files):importStyle(arrived,files[0]));
  Promise.all(entries.map(within)).then(found=>take(found.flat(),true),()=>say('讀不到這個資料夾。請改按「選資料夾」。',true));
 });
 lookInput.onchange=()=>void act('settings',{'畫風說明':lookInput.value});
 for(const input of fields)input.onchange=()=>{
  const key=input.dataset.key,was=now.settings[key];
  void act('settings',{[key]:Array.isArray(was)?input.value.split('\n').map(x=>x.trim()).filter(Boolean):typeof was==='number'?Number(input.value):input.value.trim()});
 };
 // It begins with the size that the pictures have now.
 edge.onchange=()=>edge.value!=='own'?void act('settings',{'圖片邊長':Number(edge.value)}):void act('settings',{'圖片邊長':(learned()[0]??[1024,1024]).join('x')}).then(()=>{if(caret(ownSides[0]))ownSides[0].select();});
 for(const input of ownSides)input.onchange=()=>{if(input.reportValidity())void act('settings',{'圖片邊長':ownSides.map(i=>i.value).join('x')});};
 for(const [id,key,thinks] of [['trainWriter','描述模型','描述思考'],['trainChecker','檢查模型','檢查思考']]){
  el(id).replaceChildren(...helperOptions());
  effortChoice(el(id+'Think'),{model:()=>now?.settings[key]??'builtin',chosen:id=>now?.settings[thinks]?.[tagOf(id)],choose:(id,level)=>act('settings',{[thinks]:{[tagOf(id)]:level}}),say:text=>text&&toastError(text)});
 }
 el('trainModels').hidden=Object.keys(HELPERS).length<2;
 el('trainPlain').onchange=()=>void act('settings',{'純提示':el('trainPlain').checked});
 el('trainFix').onchange=()=>void act('settings',{'自動修正':el('trainFix').checked});
 el('trainFixOn').onclick=()=>{el('trainFix').focus({preventScroll:true});void act('settings',{'自動修正':true});}; // The button goes away with its line.
 el('trainPoints').onchange=()=>void act('settings',{'必寫項目':el('trainPoints').value.trim()});
 el('trainStraight').onchange=()=>{const on=el('trainStraight').checked;if(on)askToTell();void act('settings',{'寫完就訓練':on});}; // It may be switched on during the writing, and then no other click follows.
 const menus=[el('trainKeep'),el('trainAll')];
 dialog.addEventListener('pointerdown',e=>{for(const m of menus)if(!m.contains(e.target))m.open=false;if(armed==='*'&&e.target!==el('trainAgain')||armed==='**'&&e.target!==el('trainClear')||armed==='***'&&e.target!==el('trainEmpty')){armed='';if(now)showWriting();}});
 for(const m of menus)m.onkeydown=e=>{if(e.key==='Escape'&&m.open){e.preventDefault();m.open=false;m.firstChild.focus();}};
 const run=(step,more={})=>{const name=now.name;el('trainAll').open=false;if(['describe','check','cut'].includes(step)){turnTab('prep');if(narrow.matches)showPart('pics');}if(step==='train'||step==='describe'&&straight())askToTell();void act('run',{step,...more}).then(next=>{if(next)setSweep(['describe','check'].includes(step)?name:'');if(now?.name===name)void look(name);});};
 go.onclick=()=>now.next==='open'?el('trainFile').click():run(now.next==='pick'?'train':now.next);
 el('trainCutNow').onclick=()=>run('cut');
 el('picLeave').onclick=()=>{const file=shown.file,run=now.run;void act('unqueue',{key:run.key,places:run.places.filter(([,f])=>f===file).map(([n])=>n)});};
 stop.onclick=()=>{const name=now.name;stop.disabled=true;stop.textContent='正在停止…';void act('stop').then(()=>{if(now?.name===name)void look(name);});};
 const wear=(name,said)=>{setArt({key:'m:'+name,values:{}});dialog.close();artMenu.open=false;toast(said);caret();};
 async function use(title,text,file,drawn=''){
  let name;try{name=await addTrained(title,text,file);}catch(e){return say(reason(e,'請再試一次。'),true);}
  if(drawn&&!lookCover('m:'+name))try{const img=new Image();img.src=drawn;await img.decode();await firstCover(name,img);}catch{/* The first picture that is made with it becomes the preview. */}
  wear(name,'已選畫風「'+name+'」。寫一句話就能畫。');void backUp(name,file);
 }
 el('trainUse').onclick=()=>{const row=now.results.find(r=>r.file===version),drawn=row.pictures.find(Boolean);void use(now.name,now.look,row.file,drawn&&pictureAt(drawn,true));};
 // A training comes back into this window. A style without one is chosen at once.
 async function arrived(out){
  if(!dialog.open)return keepStyle(out);
  if(out.kind==='training'){await list(out.name);toast('已匯入「'+out.name+'」。');return;}
  if(out.kind==='lora'&&!out.text)return say('已存到本機。這個檔案沒有附畫風的說法，請在「畫風」選單選自己的畫風，按「編輯」，再用「加入 LoRA」把「'+loraName(out.file)+'」放進一個畫風。');
  const name=await (out.kind==='style'?takeLook(out):addTrained(out.name,out.text,out.file));
  if(out.training){await list(out.training);toast('已匯入畫風「'+name+'」和訓練用的圖片。');}else wear(name,'已匯入並選用畫風「'+name+'」。');
 }
 el('trainImport').onclick=()=>importStyle(arrived);
 el('trainForget').onclick=async()=>{
  const name=now.name;if(armed!==name){armed=name;return showKeep();}
  armed='';turn++;
  try{await ask(address(name,'/forget'),{});await list();toast('已刪除「'+name+'」的訓練資料。');}catch(e){showKeep();say(reason(e,'請再試一次。'),true);}
 };
 el('trainClose').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{if(dialog.open)return;leavePic();pic.close();trial.close();clearTimeout(timer);turn++;now=null;for(const c of cards.values())c.item.remove();cards.clear();});
})();

