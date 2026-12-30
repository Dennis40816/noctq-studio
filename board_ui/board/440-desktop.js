;(()=>{
 const box=el('motionOff');
 try{box.checked=localStorage.getItem('noctq.motionOff')==='1'}catch{}
 document.documentElement.classList.toggle('motion-off',box.checked);
 box.onchange=()=>{
  document.documentElement.classList.toggle('motion-off',box.checked);
  try{localStorage.setItem('noctq.motionOff',box.checked?'1':'0')}catch{}
 };
})();

;
/* Append after board.js in 12cd484. Desktop utility controls; no network requests. */
(()=>{
 const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;};
 const report=el('styleAnswer'),zh=el('styleZh'),en=el('styleText');
 const reading=make('details','v154-reading');reading.append(make('summary',null,'閱讀設定'));
 const readingRow=make('div','v154-reading-row');
 function range(label,min,max,step,value){const l=make('label');l.textContent=label;const x=document.createElement('input');x.type='range';x.min=min;x.max=max;x.step=step;x.value=value;const o=make('output');l.append(x,o);readingRow.append(l);return {x,o};}
 const font=range('字級',16,28,1,18),line=range('行距',1.3,2.2,0.1,1.6);
 reading.append(readingRow);report.querySelector('.answer-head').after(reading);
 try{const v=JSON.parse(localStorage.getItem('noctq-reading-v154')||'null');if(v&&Number.isFinite(v.font)&&v.font>=16&&v.font<=28&&Number.isFinite(v.line)&&v.line>=1.3&&v.line<=2.2){font.x.value=v.font;line.x.value=v.line;}}catch{}
 function applyReading(){const f=Number(font.x.value),h=Number(line.x.value);zh.style.fontSize=f+'px';en.style.fontSize=(f-1)+'px';zh.style.lineHeight=en.style.lineHeight=String(h);font.o.value=f+'px';line.o.value=h.toFixed(1);try{localStorage.setItem('noctq-reading-v154',JSON.stringify({font:f,line:h}));}catch{}}
 font.x.addEventListener('input',applyReading);line.x.addEventListener('input',applyReading);applyReading();

 function readSize(w,h){
  const side=editSide(presets[preset.value],w,h,slots[1]?'original':'');
  return side?' → 輸出約 '+encodedSize(w,h,side).join(' × '):'';
 }
 function updateSize(){
  const [w,h]=baseSize(),has=!usesText()&&w>0&&h>0&&!slots[0]?.waits,locked=!!regionFile&&intent==='edit';
  const own=usesText()&&ownNow(),drawn=own&&ownRender(presets[preset.value],own),typed=!!drawn&&backdropNow()!=='tile'&&String(own)!==String(drawn);
  const dims=!usesText()?null:backdropNow()==='tile'?drawn??presets[preset.value]?.render?.[aspectNow()]??textSize():textSize(),grown=has&&extendTo()?extendSize(presets[preset.value],w,h,extendTo()):null;
  const ratio=usesText()?dims[0]/dims[1]:16/9,mark=el('ratioMark').style;
  mark.width=Math.round(ratio>=1?14:14*ratio)+'px';mark.height=Math.round(ratio>=1?14/ratio:14)+'px';
  const said=locked?(has?'維持原圖 '+w+' × '+h:'維持原圖尺寸'):usesText()&&isOwn(aspectNow())&&!own?ownRange():typed?'先畫 '+drawn.join(' × ')+(own[0]*own[1]>drawn[0]*drawn[1]*1.02?'，再放大成 '+own.join(' × ')+'，細節不會變多':'，存成 '+own.join(' × ')):dims?dims.join(' × '):grown?'原圖 '+w+' × '+h+' → 延伸到 '+grown.join(' × '):has?'原圖 '+w+' × '+h+readSize(w,h):'';
  if(el('sizenote').textContent!==said)el('sizenote').textContent=said;taskSteps.changed();
 }
 window.noctqSizeChanged=updateSize;size.addEventListener('change',updateSize);el('thumb1').addEventListener('load',updateSize);
 new MutationObserver(updateSize).observe(el('regionStatus'),{childList:true,characterData:true,subtree:true});

 const roles=make('div','v154-roles');roles.hidden=true;const roleLabel=make('label',null,'參考圖用途');const role=document.createElement('select');role.setAttribute('aria-label','參考圖用途');
 for(const [value,label] of [['','由提示詞決定'],['color','色彩'],['material','材質'],['composition','構圖'],['pose','姿勢'],['person','人物'],['art','畫風']])role.add(new Option(label,value));roleLabel.append(role);window.noctqRole=role;
 const roleDetails=make('details','v154-role-preview');roleDetails.append(make('summary',null,'查看送出文字與圖序'));const roleText=make('pre');roleDetails.append(roleText);roles.append(roleLabel,roleDetails);el('refGrid').after(roles);
 const descriptions={color:'只參考 pic2 的色彩；以 pic1 為底圖，其他內容依指令保留。',material:'只參考 pic2 的材質與紋理；以 pic1 為底圖，其他內容依指令保留。',composition:'參考 pic2 的構圖；以 pic1 為底圖，其他內容依指令保留。',pose:'參考 pic2 的姿勢；以 pic1 為底圖，其他內容依指令保留。',
  person:'把 pic2 的人物放進 pic1，保留這個人的五官與髮型；以 pic1 為底圖，其他內容依指令保留。',art:'換成 pic2 的畫風。只借 pic2 的畫法、筆觸、顏色與紙張，不要畫出 pic2 裡的東西；以 pic1 為底圖，其他內容依指令保留。'};
 desktopRoleText=function(t){return t&&intent==='edit'&&slots[0]&&slots[1]&&descriptions[role.value]?t+'\n\n'+descriptions[role.value]:t;};
 function refreshRoles(){if(role.value==='art'&&artNow())role.value='';roles.hidden=!(slots[0]&&slots[1]&&intent==='edit');const t=effectiveEdit();roleText.textContent='圖序：pic1 是底圖，pic2 是參考圖。送進模型前，這兩個名稱會換成圖片標記。\n\n送出文字（'+t.length+' / '+limits.prompt.toLocaleString()+' 字）：\n'+t;}
 window.noctqRefreshRoles=()=>{refreshRoles();if(parts.open)refreshChoice()};window.noctqSlotChanged=i=>{if(i)role.value='';refreshRoles();queueMicrotask(updateSize)};
 role.addEventListener('change',()=>{touchComposer();if(role.value==='art'&&art.key){setArt(NO_ART);toast('改用參考圖的畫風，已取消選單的畫風。');}count();refreshRoles();});prompt.addEventListener('input',refreshRoles);
 for(const id of ['intentEdit','intentStyle','regionFile','regionClear'])el(id).addEventListener('change',()=>{refreshRoles();updateSize();});
 el('regionClear').addEventListener('click',updateSize);updateSize();refreshRoles();

 const selected=make('button','button v154-selection','加入選取英文');selected.type='button';selected.disabled=true;selected.hidden=true;
 const status=make('span','quiet v154-selection-status','反白英文分析，就能只加入那一段。');status.setAttribute('role','status');report.querySelector('.answer-head').append(selected);reading.append(status);
 let selection=null;
 document.addEventListener('selectionchange',()=>{const s=window.getSelection();if(!s||s.isCollapsed)return;if(!en.contains(s.anchorNode)||!en.contains(s.focusNode)){selection=null;selected.disabled=selected.hidden=true;return;}const text=s.toString().trim();if(text){selection={text,source:en.textContent};selected.disabled=selected.hidden=false;status.textContent='已選 '+text.length+' 字。';}});
 selected.addEventListener('click',()=>{
  if(!selection||selection.source!==en.textContent||!en.textContent.includes(selection.text)){selection=null;selected.disabled=true;status.textContent='分析內容已變更，請重新選取。';return;}
  appendEnglish(selection.text);
 });
 function additionResult(text){
  const style=intent==='style',before=style?adoptedStyle:prompt.value;
  const after=[before.trim(),text].filter(Boolean).join('\n\n');
  const final=desktopRoleText?desktopRoleText(after):after;
  return {after,length:style?composePrompt(prompt.value,'style',after).length:final.length};
 }
 function appendEnglish(text){
  const {after,length}=additionResult(text);
  if(length>limits.prompt){toast('加入後會超過 '+limits.prompt.toLocaleString()+' 字，未變更。');return false}
  const message='已加入所選英文，合計 '+length.toLocaleString()+' / '+limits.prompt.toLocaleString()+' 字。';
  if(intent==='style'){
   const old=adoptedStyle,put=v=>{touchComposer();adoptedStyle=v;controls(true);count();save()};
   put(after);toast(message,()=>put(old));
  }else replacePrompt(after,message);
  status.textContent=message;selection=null;selected.disabled=selected.hidden=true;return true;
 }

 // Keep the two original strings intact for copying and manual selection.
 const parts=make('details','parts155'),summary=make('summary',null,'分段選取英文');
 const list=make('div','parts-list'),foot=make('div','row between'),amount=make('span','quiet');
 const add=make('button','button','加入所選');add.type='button';
 foot.append(amount,add);parts.append(summary,list,foot);reading.after(parts);
 const titles=['主體','動作','背景','光線','可讀文字'];
 const sections=[
  /^(主體|主体|人物|角色|subject[s]?|character[s]?|person|people)$/i,
  /^(動作|动作|姿勢|姿势|action[s]?|pose[s]?)$/i,
  /^(背景|環境|环境|場景|场景|background|scene|setting|environment)$/i,
  /^(光線|光线|打光|光照|燈光|灯光|lighting|light)$/i,
  /^(可讀文字|可读文字|文字|圖中文字|text|readable text|visible text|lettering)$/i
 ];
 function splitAnalysis(text){
  const rows=[];let current=null;
  for(const line of text.split(/\r?\n/)){
   const m=line.match(/^\s*(?:[-#*\d.、]+\s*)?([^:：\n]{1,28}?)\**\s*[:：]\**\s*(.*)$/);
   const key=m?sections.findIndex(re=>re.test(m[1].trim())):-1;
   if(key>=0){current={key,body:m[2]};rows.push(current)}
   else if(!line.trim())current=null;
   else if(current&&!m)current.body+='\n'+line;
   else{current={key:-1,body:line};rows.push(current)}
  }
  return rows.map(x=>({...x,body:x.body.trim()})).filter(x=>x.body);
 }
 let chosen=[],sourceEn='',sourceZh='';
 function refreshChoice(){
  const text=chosen.filter(x=>x.input.checked).map(x=>x.text).join('\n\n');
  const total=additionResult(text).length;
  amount.textContent='選取 '+chosen.filter(x=>x.input.checked).length+' 段 · 合計 '+total.toLocaleString()+' / '+limits.prompt.toLocaleString()+' 字';
  add.disabled=!text||total>limits.prompt;
  return text;
 }
 function renderParts(){
  chosen=[];list.replaceChildren();sourceEn=en.textContent;sourceZh=zh.textContent;
  const english=splitAnalysis(sourceEn),chinese=splitAnalysis(sourceZh);
  const note=make('p','quiet','只配對兩邊都唯一的類別標題。其餘段落分開列出，原文保留在下方。');list.append(note);
  const matched=new Set();
  function row(left,right,title){
   const item=make('label','part-row');
   const input=make('input');input.type='checkbox';input.disabled=!right;input.setAttribute('aria-label',title);
   if(right){chosen.push({input,text:right});input.onchange=refreshChoice}
   item.append(input,make('strong',null,title),make('span',null,left||'—'),make('span',null,right||'—'));list.append(item);
  }
  english.forEach(({key,body},i)=>{
   const cn=chinese.filter(x=>x.key===key);
   const match=key>=0&&cn.length===1&&english.filter(x=>x.key===key).length===1?cn[0]:null;
   if(match)matched.add(match);
   row(match?.body,body,titles[key]||'英文 '+(i+1));
  });
  chinese.forEach((x,i)=>{if(!matched.has(x))row(x.body,'',titles[x.key]||'中文 '+(i+1))});
  refreshChoice();
 }
 parts.ontoggle=()=>{if(parts.open)renderParts()};
 new MutationObserver(()=>{if(parts.open)renderParts()}).observe(en,{childList:true,subtree:true,characterData:true});
 new MutationObserver(()=>{if(parts.open)renderParts()}).observe(zh,{childList:true,subtree:true,characterData:true});
 prompt.addEventListener('input',()=>{if(parts.open)refreshChoice()});
 add.onclick=()=>{
  if(sourceEn!==en.textContent||sourceZh!==zh.textContent){renderParts();return}
  const text=refreshChoice();
  if(text&&!add.disabled&&appendEnglish(text))parts.open=false;
 };

 new MutationObserver(()=>{if(selection&&selection.source!==en.textContent){selection=null;selected.disabled=true;status.textContent='分析已更新，請重新選取。';}}).observe(en,{childList:true,characterData:true,subtree:true});

 const dialog=el('styleDialog'),choice=el('styleChoice'),name=el('recipeName'),source=el('recipeSource'),fields=el('recipeFields');
 const favRow=make('div','v154-favorites'),pin=make('button','button','釘選');pin.type='button';pin.setAttribute('aria-pressed','false');favRow.append(pin);choice.after(favRow);
 const missing=make('p','quiet v154-missing');missing.setAttribute('role','status');fields.after(missing);let drafts=new Map(),lastChoice='',pins=[];
 function readPins(){try{const v=JSON.parse(localStorage.getItem('noctq-style-pins-v154')||'[]');return Array.isArray(v)?v.filter(x=>typeof x==='string').slice(0,50):[];}catch{return [];}}
 function currentName(){return choice.selectedOptions[0]?.textContent||'';}
 function updateMissing(){missing.textContent='';} // the preview below names the empty fields
 function updateFav(){const name=currentName();pin.disabled=!name||choice.value==='new';pin.setAttribute('aria-pressed',String(pins.includes(name)));pin.textContent=pins.includes(name)?'取消釘選':'釘選到最上方';groupPins();updateMissing();}
 function groupPins(){
  const value=choice.value,all=[...choice.options],top=all.filter(o=>pins.includes(o.textContent));
  if(!top.length){choice.replaceChildren(...all);choice.value=value;return;}
  const make=(label,items)=>{const g=document.createElement('optgroup');g.label=label;g.append(...items);return g;};
  choice.replaceChildren(make('釘選',top),make('其他',all.filter(o=>!top.includes(o))));choice.value=value;
 }
 el('styleOpen').addEventListener('click',()=>{queueMicrotask(()=>{drafts=new Map();pins=readPins();lastChoice=choice.value;updateFav();});});
 choice.addEventListener('change',()=>{const old=lastChoice,next=choice.value;if(old)drafts.set(old,{name:name.value,source:source.value,values:[...fields.querySelectorAll('input')].map(x=>[x.dataset.key,x.value])});lastChoice=next;queueMicrotask(()=>{const d=drafts.get(next);if(d){name.value=d.name;source.value=d.source;source.dispatchEvent(new Event('input',{bubbles:true}));for(const [k,v] of d.values){const input=[...fields.querySelectorAll('input')].find(x=>x.dataset.key===k);if(input)input.value=v;}fields.dispatchEvent(new Event('input',{bubbles:true}));}updateFav();});},true);
 pin.addEventListener('click',()=>{const n=currentName();if(!n)return;pins=pins.includes(n)?pins.filter(x=>x!==n):[...pins,n].slice(-50);try{localStorage.setItem('noctq-style-pins-v154',JSON.stringify(pins));}catch{missing.textContent='無法儲存常用清單。';return;}updateFav();});
 let listed='';
 choice.addEventListener('filled',()=>{const now=[...choice.options].map(o=>o.value+'\u0000'+o.textContent).join('\u0001');if(now!==listed)drafts.clear();listed=now;lastChoice=choice.value;pins=readPins();updateFav();});
 fields.addEventListener('input',updateMissing);source.addEventListener('input',()=>queueMicrotask(updateMissing));dialog.addEventListener('close',()=>{drafts.clear();lastChoice='';});
})();

;
// Noct-Q v15.4 interaction additions. Append after board.js initialization.
(()=>{
 'use strict';
 const byId=id=>document.getElementById(id);
 const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
 // Existing drag/drop handlers remain responsible for validation and submission.
 const drops=['drop1','drop2','desktop'].map(byId).filter(Boolean);
 const clearDrops=()=>drops.forEach(node=>node.classList.remove('drag'));
 window.addEventListener('dragend',clearDrops);
 window.addEventListener('drop',clearDrops);
 window.addEventListener('blur',clearDrops);
 // Fade only after the new picture has loaded. Never delay interaction or loading.
 const photo=byId('canvasPhoto');let fade=null;
 photo?.addEventListener('load',()=>{
  fade?.cancel();fade=null;
  if(!reduceMotion.matches&&!document.documentElement.classList.contains('motion-off')&&!photo.hidden&&typeof photo.animate==='function')
   fade=photo.animate([{opacity:.76},{opacity:1}],{duration:150,easing:'ease-out'});
 });
 reduceMotion.addEventListener?.('change',()=>{if(reduceMotion.matches){fade?.cancel();fade=null;}});
 // A separate visual pointer never modifies the actual mask or keyboard cursor.
 const dialog=byId('drawDialog'),view=byId('drawCanvas'),work=view?.parentElement,size=byId('drawSize');
 if(dialog&&view&&work&&size){
  const ring=document.createElement('span');ring.className='v154-brush';ring.hidden=true;ring.setAttribute('aria-hidden','true');work.append(ring);
  let last=null,raf=0;
  const hide=()=>{last=null;ring.hidden=true;if(raf)cancelAnimationFrame(raf);raf=0;};
  const render=()=>{raf=0;if(!last||!dialog.open||!['paint','erase'].includes(dialog.dataset.mode)||!dialog.hasAttribute('data-draws')||!view.width){ring.hidden=true;return;}
   const r=view.getBoundingClientRect(),p=work.getBoundingClientRect();
   if(!r.width||!r.height||last.x<r.left||last.x>r.right||last.y<r.top||last.y>r.bottom){ring.hidden=true;return;}
   const diameter=Math.max(1,Number(size.value)*r.width/view.width);
   ring.style.left=(last.x-p.left)+'px';ring.style.top=(last.y-p.top)+'px';
   ring.style.width=diameter+'px';ring.style.height=diameter+'px';
   ring.classList.toggle('erase',byId('drawErase')?.getAttribute('aria-pressed')==='true');ring.hidden=false;
  };
  const schedule=()=>{if(!raf)raf=requestAnimationFrame(render);};
  view.addEventListener('pointermove',e=>{if(e.pointerType==='touch'){hide();return;}last={x:e.clientX,y:e.clientY};schedule();});
  view.addEventListener('pointerleave',hide);view.addEventListener('keydown',hide);
  size.addEventListener('input',schedule);
  byId('drawPaint')?.addEventListener('click',schedule);byId('drawErase')?.addEventListener('click',schedule);
  dialog.addEventListener('close',hide);window.addEventListener('blur',hide);
 }
 // The existing side-by-side comparison remains available. An optional wipe is
 // shown only when both decoded images have exactly matching pixel dimensions.
 const compare=byId('compareDialog'),before=byId('compareBefore'),after=byId('compareAfter');
 const track=after?.closest('.compare-track'),tools=compare?.querySelector('.compare-tools');
 if(compare&&before&&after&&track&&tools){
  const overlay=document.createElement('div');overlay.className='v154-wipe';overlay.setAttribute('aria-hidden','true');
  const image=document.createElement('img');image.alt='';image.draggable=false;overlay.append(image);track.append(overlay);
  const box=document.createElement('div');box.className='v154-compare-controls';
  const label=document.createElement('label');label.textContent='重疊滑桿';
  const slider=document.createElement('input');slider.type='range';slider.min='0';slider.max='100';slider.value='0';slider.setAttribute('aria-label','重疊比較，向右露出更多左邊的圖');label.append(slider);
  const hold=document.createElement('button');hold.type='button';hold.textContent='按住看左邊的圖';hold.setAttribute('aria-label','按住暫看左邊的圖，放開回到滑桿位置');
  const notice=document.createElement('span');notice.className='quiet v154-compare-note';notice.setAttribute('role','status');
  const diff=document.createElement('button');diff.type='button';diff.textContent='差異圖';diff.setAttribute('aria-pressed','false');
  function difference(on){
   overlay.classList.toggle('diff-mode',on);diff.setAttribute('aria-pressed',String(on));
   slider.disabled=hold.disabled=!active||on;
   paint();
  }
  diff.onclick=()=>{difference(!overlay.classList.contains('diff-mode'));sync()};
  box.append(label,hold,diff,notice);tools.after(box);
  addEventListener('resize',()=>{if(compare.open)sync();}); // a phone that is turned puts them side by side
  let active=false,held=false,pointer=null;
  const side=()=>before.closest('figure').offsetTop===after.closest('figure').offsetTop?'左邊':'上面'; // a phone puts one below the other
  const caption=byId('compareRight'),left=byId('compareLeft');
  function paint(){
   const mix=active&&!overlay.classList.contains('diff-mode'),own=caption.dataset.name??'',text=!active?own:!mix?'差異圖':held||slider.value==='100'?left.textContent:slider.value==='0'?own:left.textContent+'｜'+own;
   if(caption.textContent!==text)caption.textContent=text;
   overlay.style.clipPath=`inset(0 ${100-(held||overlay.classList.contains('diff-mode')?100:Number(slider.value))}% 0 0)`;}
  function release(){held=false;pointer=null;paint();}
  function sync(){
   const ready=compare.open&&!before.hidden&&!after.hidden&&before.complete&&after.complete&&before.naturalWidth>0&&after.naturalWidth>0;
   active=ready&&Math.abs(before.naturalWidth*after.naturalHeight/(before.naturalHeight*after.naturalWidth)-1)<.01;
   box.hidden=!active;hold.textContent='按住看'+side()+'的圖';diff.disabled=!active;difference(active&&overlay.classList.contains('diff-mode'));overlay.hidden=!active;
   const text=!active?'':overlay.classList.contains('diff-mode')?'黑色代表畫面相同，僅供視覺比對':'往右拖會蓋上'+side()+'的圖，按住可以暫看';
   if(notice.textContent!==text)notice.textContent=text;
   if(!active){release();return;}
   const src=before.currentSrc||before.src;if(image.src!==src)image.src=src;
   image.style.transform=after.style.transform;image.style.transformOrigin=after.style.transformOrigin||'center center';paint();
  }
  slider.addEventListener('input',paint);
  hold.addEventListener('pointerdown',e=>{if(!active||e.button!==0||!e.isPrimary)return;e.preventDefault();pointer=e.pointerId;hold.setPointerCapture(pointer);held=true;paint();});
  hold.addEventListener('pointerup',e=>{if(e.pointerId===pointer)release();});
  hold.addEventListener('pointercancel',release);hold.addEventListener('lostpointercapture',release);hold.addEventListener('blur',release);
  hold.addEventListener('keydown',e=>{if(active&&(e.key===' '||e.key==='Enter')){e.preventDefault();held=true;paint();}});
  hold.addEventListener('keyup',e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();release();}});
  window.addEventListener('blur',release);document.addEventListener('visibilitychange',()=>{if(document.hidden)release();});
  compare.addEventListener('close',()=>{release();slider.value='0';sync();});
  for(const img of [before,after]){img.addEventListener('load',sync);img.addEventListener('error',sync);new MutationObserver(all=>{if(all.every(m=>m.attributeName==='style'))image.style.transform=after.style.transform;else sync();}).observe(img,{attributes:true,attributeFilter:['src','hidden','style']});}
  new MutationObserver(sync).observe(compare,{attributes:true,attributeFilter:['open']});sync();
 }
})();

