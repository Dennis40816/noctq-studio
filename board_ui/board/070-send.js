// One line says how the next picture will be drawn, with the real values. Behind it are all the ways to change them.
const SHAPES=['16:9','4:3','3:2','1:1','2:3','3:4','9:16','phone'];
let shapesDrawn='';
function nameSettings(){
 const news=usesText(),own=news&&ownNow(),many=String(countNow()||'?'),style=artNow(),wide=news?own?own.join(' × '):aspect.value==='own'?'自訂尺寸':aspect.value:size.value?'延伸到 '+size.value:'同原圖',usual=wantedPreset==='quality';
 const button=el('setOpen');button.title='怎麼畫：'+[wide,many+' 張',style?.name,!usual&&preset.selectedOptions[0]?.textContent,testSeed?.value?'種子 '+testSeed.value:''].filter(Boolean).join(' · ');button.setAttribute('aria-label',button.title);
 button.classList.toggle('changed',!!style||!usual||many!=='1'||!!testSeed?.value||(news?aspect.value!=='16:9':!!size.value));
 const more=[backdropNow()&&(news?BACKDROPS[backdropNow()]:'去背'),testSeed?.value&&'固定種子'].filter(Boolean).join('、')||'找設定、畫質、種子、背景';if(el('moreLabel').textContent!==more)el('moreLabel').textContent=more;
 // The shapes stand there as shapes. The two lists stay what holds the choice.
 const list=news?aspect:size,offers=[...list.options].map(o=>[o.value,o.disabled]),key=JSON.stringify([news,offers,list.disabled]);
 if(key!==shapesDrawn){
  shapesDrawn=key;const box=el('shapes'),order=x=>(n=>n<0?99:n)(['',...SHAPES].indexOf(x[0]));box.classList.toggle('nine',offers.length>8);
  box.replaceChildren(...offers.sort((a,b)=>order(a)-order(b)).map(([value,off])=>{
   const b=btn('',()=>{list.value=value;list.dispatchEvent(new Event('change'));},'shape'),mark=document.createElement('i'),[w,h]=/^\d+:\d+$/.test(value)?value.split(':').map(Number):value==='phone'?PHONE_SIZE.split('x').map(Number):value?[1,1]:[4,3],k=20/Math.max(w,h);
   mark.style.width=Math.round(w*k)+'px';mark.style.height=Math.round(h*k)+'px';if(value==='own'||!value)mark.style.borderStyle='dashed';
   b.dataset.shape=value;b.disabled=off||list.disabled;b.append(mark,value==='own'?'自訂':value==='phone'?'手機':value||'同原圖');b.setAttribute('aria-label',(news?'':'延伸到 ')+(value==='own'?'自訂尺寸':value==='phone'?'直拿的手機，'+PHONE_SIZE.replace('x',' × '):value?value+' '+(ASPECT_NAMES[value]??''):'和原圖一樣'));return b;
  }));
  el('shapeTitle').textContent=news?'形狀':'範圍';for(const x of [aspect,size])x.tabIndex=-1;
 }
 for(const b of el('shapes').children){const on=String(b.dataset.shape===list.value);if(b.getAttribute('aria-pressed')!==on)b.setAttribute('aria-pressed',on);}
 noctqHow.draw();
}
for(const select of [el('aspect'),size])select.addEventListener('change',()=>nameSettings());
function setButton(){
 renderSeed();
 candidateNotice();
 noctqChain.drawAfter();
 const held=reading||assisting||Date.now()<busyAfter,joins=joinsLine();
 const needStyle=intent==='style'&&!adoptedStyle,said=!!prompt.value.trim(),look=artNow(),unfilled=!!look?.problem,empty=!said&&!wordless()&&!unfilled,over=finalText().length+artLength()>limits.prompt,offline=pollingError;
 submit.disabled=held||sending||restoring||needStyle||empty||unfilled||over||offline;
 submit.title=needStyle?'先分析底圖並採用風格，才能借風格生圖。':over?'文字超過 '+limits.prompt.toLocaleString()+' 字，請先縮短。':offline?'工作台離線，正在重新連線。':unfilled?look.problem:empty?'先描述想要的畫面。':joins?'排在目前的工作後面，輪到時自動開始。Ctrl+Enter 送出':'Ctrl+Enter 送出';
 submit.setAttribute('aria-describedby',needStyle?'intentHint':over?'counter':'draftNote');
 submit.textContent=assisting?'正在整理提示詞':reading?'正在分析圖片':restoring?'正在載入參考圖…':sending?'正在送出…':offline?'工作台離線，正在重連':unfilled?'先填畫風欄位':needStyle?'先採用風格':over?'文字超過上限':joins?'加入排隊':intent==='style'?'借風格生新圖':slots[0]?(regionFile?'開始局部改圖':backdropNow()?'開始去背':extendTo()&&!said&&!artAlone()?'開始延伸':look&&!said&&artAlone()?'開始改畫風':look&&!wearsArt()?'改圖並換畫風':'開始改'):'開始畫';
 if(!submit.disabled&&countNow()>1)submit.textContent+=' · '+countNow()+' 張';
 // At the end of the settings on home. Without words there is nothing to send yet, so it only closes them.
 {const only=empty&&!(held||sending||restoring||needStyle||over||offline);el('setGo').textContent=only?'好':submit.textContent;el('setGo').disabled=submit.disabled&&!only;}
 el('wideGo').textContent=submit.textContent;el('wideGo').disabled=submit.disabled;el('wideGo').title=submit.title;
 for(const b of document.querySelectorAll('.direct')){b.disabled=sending||restoring||offline;b.title=joins?'排在目前的工作後面，輪到時自動開始。':b.id==='canvasAgain'?'設定不變，換一個種子再畫。少了東西時，會特別交代':'';}
 writeLength.disabled=writeFew.disabled=writeMost.disabled=assisting;el('writePreview').disabled=isBusy()||sending||restoring||offline||needStyle||unfilled||over;
 renderPromptHelp(isBusy()||sending||restoring);
}
function controls(keepSize=false){
 const hasReference=!!slots[0],edit=hasReference&&intent==='edit',pair=edit&&!!slots[1];
 el('mode').textContent=intent==='style'?'學畫風':regionFile&&edit?'局部改圖':pair?'雙圖改圖':edit?'參考圖改圖':'文字生圖';
 el('pick2').disabled=!hasReference;el('drop2').hidden=!hasReference||intent==='style'&&!slots[1];
 el('refGrid').hidden=!hasReference&&intent!=='style';foldRefs();
 el('regionPanel').hidden=!edit;el('drawOpen').disabled=el('posePick').disabled=!edit||!!slots[0].waits;
 size.disabled=!plainEdit();
 if(regionFile||edit&&slots[1])size.value='';
 el('sizeRow').hidden=!edit;el('aspectRow').hidden=edit;renderOwn();
 if(!keepSize&&!edit)size.value='';
 showPace();
 el('regionPanel').querySelector('summary').textContent=regionFile?matchMedia(PHONE).matches?'局部 ✓':'局部 · 已選':'局部';
 window.noctqSizeChanged?.();
 el('negativeBox').hidden=!negativePrompt||edit;renderNegative();renderBackdrop();renderArt();prompt.required=!wordless();
 renderIntent();count();studio?.maskState();studio?.renderNext();setButton();visionControls();
}
function setIntent(value){
 touchComposer();intent=value;err();controls(true);count();save();
}
function renderIntent(){
 const style=intent==='style',refs=!!slots[0];
 el('intentEdit').checked=!style;el('intentStyle').checked=style;
 el('intentHint').hidden=!style;
 el('intentHint').textContent=adoptedStyle?'寫你想畫的新主體或場景。':slots[0]?'按上面的「分析圖片」，選「底圖風格」。讀完再按「採用英文風格」。':'先加入一張圖，用它的畫風。';
 el('adoptedStyle').hidden=!(style&&adoptedStyle);
 if(document.activeElement!==el('adoptedText'))el('adoptedText').value=adoptedStyle;
 el('adoptedCount').textContent=adoptedStyle.length.toLocaleString()+' 字';
 el('applyStyle').textContent=style?'採用英文風格':'加入英文提示詞';
 el('promptLabel').textContent=style?'新畫面':refs?'改圖指令':'提示詞';
 const kind=backdropNow();
 prompt.placeholder=kind==='tile'?'描述會重複的花樣，例如 日式海浪紋。':kind==='none'?(usesText()?'描述要畫的主體，背景會是透明的。':'留白就保留主體。也可以寫要留下什麼，例如 左邊的杯子。'):!usesText()&&artAlone()?'留白就只改畫風。也可以同時寫要改什麼，例如 外面改成下雪。':extendTo()?'留白就只補外面，原圖不重畫。也可以同時寫要改什麼。':style?'描述新主體、動作或場景。':refs?'寫要改哪裡、改成什麼；再說哪些部分保留。':'寫一句話就好';
 if(hasKeys.matches&&lastWords())prompt.placeholder+='　按 ↑ 放回上一句';
}
const hasKeys=matchMedia('(hover:hover) and (pointer:fine)');
// BEGIN PURE
function composePrompt(text,mode,style){
 if(mode!=='style')return text;
 return 'New scene / 新場景：'+text+'\n\nVisual style only / 只借用風格（不要沿用參考圖主體、服裝、道具或場景）：'+style;
}
// END PURE
async function makeImageBody({text,mode,style,quality,extend,backdrop,ratio,source,files},encode){
 const finalPrompt=composePrompt(text,mode,style);
 if(finalPrompt.length>limits.prompt)throw Error((mode==='style'?'加上風格後':'送出的文字')+'共 '+finalPrompt.length.toLocaleString()+' 字，請縮短 '+(finalPrompt.length-limits.prompt).toLocaleString()+' 字。');
 const body={prompt:finalPrompt,preset:quality,...(extend?{extend}:{}),...(backdrop?{backdrop}:{})};
 if((mode==='style'||!source&&!files[0])&&ratio&&ratio!=='16:9')body.aspect=ratio;
 if(mode==='style')return body;
 if(source)body.previous=source;else if(files[0])body.upload=await encode(files[0]);
 if(files[1])body.upload2=await encode(files[1]);
 return body;
}
el('intentEdit').onchange=()=>setIntent('edit');
el('intentStyle').onchange=()=>setIntent('style');
el('adoptedText').oninput=()=>{touchComposer();adoptedStyle=el('adoptedText').value;el('adoptedCount').textContent=adoptedStyle.length.toLocaleString()+' 字';count();save();setButton();};
el('removeStyle').onclick=()=>{adoptedStyle='';setIntent(slots[0]?'style':'edit');};
