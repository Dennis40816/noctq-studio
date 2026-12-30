var desktopRoleText;
function effectiveEdit(){
 const text=noctqPlan.words(prompt.value.trim());return desktopRoleText?desktopRoleText(text):text;
}
// Seconds to write the details of a short prompt.
const WRITING={brief:5,usual:6,rich:12},writeLength=el('writeLength'),writeFew=el('writeFew'),writeMost=el('writeMost');
// A length in numbers, such as 800-1000: the characters of the whole text, with the person's own words in it.
const SPAN={least:50,most:4000,first:'800-1000'};
const spanOf=detail=>{const m=/^([1-9]\d{1,3})-([1-9]\d{1,3})$/.exec(detail??'');return m&&+m[1]>=SPAN.least&&+m[1]<=+m[2]&&+m[2]<=SPAN.most?[+m[1],+m[2]]:null;};
const knownLength=detail=>typeof detail==='string'&&(Object.hasOwn(WRITING,detail)||!!spanOf(detail));
// Every round adds about a hundred characters.
// Seconds that a text takes. A large model and the one that draws take turns on the card, and that is most of its time.
const writingTime=(detail,who=helper.value)=>{const span=spanOf(detail);return (isLarge(who)?SWAP:0)+(span?WRITING.usual+Math.max(0,Math.ceil((span[0]-180)/SPAN_ROUND.text))*SPAN_ROUND.seconds:WRITING[detail]??WRITING.usual);};
const SPAN_ROUND={text:100,seconds:3},SWAP=35;
// A new picture, a new look and an edit each keep their own length, as they keep their own switch. typedSpan: the two boxes stay open, also when they say what the list has.
// The owner wants at least 400 characters for a new picture. A page that was saved before that has no `defaults` and gets the new ones once.
const DEFAULTS=2;
let lengths={new:'400-600',look:'usual',edit:'usual'},typedSpan=false;
const lengthNow=()=>lengths[writeKind()];
const withLength=body=>lengthNow()==='usual'?body:{...body,detail:lengthNow()};
const lengthChanged=()=>{touchComposer();count();save();window.noctqSizeChanged?.();setButton();planAhead();};
writeLength.onchange=()=>{typedSpan=writeLength.value==='own';lengths[writeKind()]=!typedSpan?writeLength.value:spanOf(lengthNow())?lengthNow():SPAN.first;lengthChanged();};
for(const box of [writeFew,writeMost])box.onchange=()=>{
 const [few,most]=spanOf(lengthNow())??spanOf(SPAN.first),n=Math.min(SPAN.most,Math.max(SPAN.least,Math.round(box.valueAsNumber)||(box===writeFew?few:most)));
 // The other number follows when they would cross.
 lengths[writeKind()]=box===writeFew?n+'-'+Math.max(n,most):Math.min(few,n)+'-'+n;box.blur();lengthChanged();
};
// The key at the end of a number confirms it. It must not start the picture.
writeFew.onkeydown=writeMost.onkeydown=e=>{if(e.key!=='Enter'||e.isComposing)return;e.preventDefault();if(e.target===writeFew){writeMost.focus();writeMost.select();}else writeMost.blur();};
// On a phone all of this waits behind one tile. The tile says what is chosen.
function showWriting(short,own,writing){
 const now=lengthNow(),span=spanOf(now),told=!short?'先寫幾個字':own?'已補寫':!writing?'不補寫':span?span.join('–'):now==='usual'?'自動補寫':'補寫'+{brief:'精簡',rich:'詳細'}[now];
 if(el('writeLabel').textContent!==told)el('writeLabel').textContent=told;
 noctqHow.picks();noctqPlan.adds();el('writeMenu').classList.toggle('on',short&&(own||writing));el('writeNone').hidden=short;
}
function showLength(){
 const now=lengthNow(),span=spanOf(now),listed=[...writeLength.options].some(o=>o.value===now),own=!!span&&(typedSpan||!listed);
 writeLength.value=own?'own':now;el('writeSpan').hidden=!own;
 if(own)for(const [box,n] of [[writeFew,span[0]],[writeMost,span[1]]])if(document.activeElement!==box)box.value=n;
}
// Words that the writer or a finished picture put into the box. They are drawn as they are, also after small changes.
let written=null;
function reviewed(){
 const text=written?.text??'',size=Math.min(12,text.length);
 return size>0&&[0,.3,.6,.9].some(part=>{const at=Math.min(Math.floor(text.length*part),text.length-size);return prompt.value.includes(text.slice(at,at+size));});
}
// The text says how the things in the picture look in the chosen style. It is no request to change something.
const isLook=()=>!!written?.look&&reviewed()&&!usesText()&&!!artNow()?.text;
// Only the person's own words count: the sentence for the second picture comes from this page.
const ownWeight=()=>!usesText()&&backdropNow()?0:promptWeight(intent==='edit'?prompt.value:finalText());
function canWrite(){
 // A style without words: the writer says what each thing in the picture becomes.
 if(!usesText()&&!finalText().trim()&&artAlone())return !extendTo()&&!backdropNow();
 return ownWeight()>0;
}
const wantsDetails=()=>canWrite()&&!reviewed();
// A new picture and a new look get more words. An edit is sent as it was typed: the model knows the picture, and every sentence more can say something wrong about it.
// Each of the three keeps its own choice. An earlier job that is brought back has its own choice too, as long as its picture stays.
let writes={new:true,look:true,edit:false},wroteAs=null;
const writeKind=()=>usesText()?'new':prompt.value.trim()&&!isLook()?'edit':'look';
const writesNow=()=>wroteAs?.kind===writeKind()&&wroteAs.file===slots[0]?.file?wroteAs.on:writes[writeKind()];
const bringWrites=on=>{if(usesText())writes.new=on;else wroteAs={kind:writeKind(),file:slots[0].file,on};};
const writesDetails=()=>writesNow()&&wantsDetails();
// For the time that is shown before a word is typed: a new picture always gets words.
const willWrite=()=>writesDetails()||writesNow()&&usesText()&&!ownWeight();
el('writeDetails').onchange=()=>{writes[writeKind()]=el('writeDetails').checked;wroteAs=null;touchComposer();count();save();candidateNotice();window.noctqSizeChanged?.();planAhead();};
// Words of one's own that have the chosen length already are drawn as they are.
const longWords=()=>ownWeight()>limits.short*(slots[1]&&!usesText()?2:1),longEnough=()=>!!spanOf(lengthNow())&&longWords()&&finalText().trim().length>=spanOf(lengthNow())[0];
function refreshEdit(){
 const short=canWrite(),own=reviewed(),long=longWords();
 if(el('shortText').hidden===short){el('shortText').hidden=!short;window.noctqSizeChanged?.();}
 el('writeDetails').closest('label').hidden=own;el('writePreview').textContent=own?'再補一輪':'先看補寫';
 const writing=el('writeDetails').checked=writesNow();el('lengthPick').hidden=!own&&!writing;el('writerPick').hidden=el('lengthPick').hidden||writer.options.length<2;showLength();showWriting(short,own,writing);
 el('writeDetails').closest('label').title=long?'你寫的內容不動，會在後面補上還沒寫到的細節再畫':usesText()?'先補上光線、構圖和材質再畫':finalText().trim()?'先看原圖，寫清楚要改什麼、保留什麼':'先看原圖，寫下每樣東西換成這種畫風的樣子';
 el('shortTextNote').textContent=own?'會照現在的文字畫，可以先修改。':!writing?usesText()?'照原句畫':'照原句改':longEnough()?'已經有 '+finalText().trim().length.toLocaleString()+' 字，不用再補':aheadReady()&&!otherHelper()?'已經先寫好了':helper.value==='clip'?'由'+HELPERS.clip+' 寫':(slowHelper()?'由 '+HELPERS[helper.value]+' 寫，':'')+'約多 '+writingTime(lengthNow())+' 秒';taskSteps.changed(); // This page of the settings covers the line of the steps, so it says itself how long it takes.
 el('maskAdvice').hidden=!short||!regionFile||!!regionFile.pose;
}

function finalText(){return intent==='style'&&adoptedStyle?composePrompt(prompt.value,intent,adoptedStyle):effectiveEdit();}
// The details are written while the person still looks at the words, so that drawing starts at once. Nothing is drawn, and nothing changes in the box.
const aheadCheck=el('aheadCheck');let ahead={timer:0,plan:0,sent:'',ready:-1,text:'',going:false,other:false};
try{aheadCheck.checked=localStorage.getItem('noctq.ahead')!=='0'}catch{}
aheadCheck.onchange=()=>{try{localStorage.setItem('noctq.ahead',aheadCheck.checked?'1':'0')}catch{}planAhead();};
const aheadReady=()=>ahead.ready===composerRevision;
const dropAhead=()=>{clearTimeout(ahead.timer);return ++ahead.plan;};
// It waits as long as something else is going on. tries: how often the workbench may say no after that.
function planAhead(wait=1200,tries=6){
 const plan=dropAhead();
 if(!aheadCheck.checked||!usesText()||otherHelper()||!writesDetails()||artNow()?.gaps){ahead.going=false;return;}
 const other=!!ahead.other;ahead.other=false;
 ahead.timer=setTimeout(async()=>{
  const revision=composerRevision;let ready=false;
  if(document.hidden||sending||assisting||isBusy()){ahead.other=other;planAhead(4000,tries);return;}
  try{
   const words=effectiveEdit(),sent=JSON.stringify(withKeepWarm(withLength(withHelper({...await draftBody(words,false),expand:true})),Number(keepWarm.value)));
   if(sent===ahead.sent&&aheadReady()&&!other)return;
   ahead.going=true;noctqPlan.adds();
   const r=await fetch('/api/write-ahead',{method:'POST',signal:AbortSignal.timeout(90000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:other?JSON.stringify({...JSON.parse(sent),other:true}):sent});
   const told=r.ok?await r.json():{};ready=!!told.ready;if(ready){ahead.sent=sent;ahead.text=!told.text?'':told.text.startsWith(words)?told.text.slice(words.length):'\n'+told.text;}
  }catch{return;}finally{if(plan===ahead.plan){ahead.going=false;noctqPlan.adds();}} // It only saves time. The picture writes its own words then.
  if(revision!==composerRevision||plan!==ahead.plan)return;
  if(ready){ahead.ready=revision;refreshEdit();}else if(tries)planAhead(4000,tries-1);
 },wait);
}
function count(){
 window.noctqRefreshRoles?.();
 refreshEdit();
 const n=finalText().length;
 const near=n>=limits.prompt*.8;
 el('counter').textContent=(near?n.toLocaleString()+' / '+limits.prompt.toLocaleString():n.toLocaleString()+' 字')+(n>limits.prompt?' · 超過 '+(n-limits.prompt).toLocaleString()+' 字':'');
 el('counter').classList.toggle('over',n>limits.prompt);el('counter').classList.toggle('near',near);el('counter').hidden=n<60;fitWriting();
 const hint=el('editHint');
 const generic=!!slots[0]&&intent==='edit'&&/生成.+(?:類似|相似|同風格)|(?:similar|same style) (?:image|photo|picture)/i.test(prompt.value);
 hint.hidden=!generic;hint.textContent=generic?'想讓圖明顯改變？加一句「只把【目標】改成【結果】」；要換場景則選「學畫風」。':'';
}
prompt.onkeydown=e=>{
 if(e.key==='ArrowUp'&&!prompt.value&&!e.isComposing&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.shiftKey&&lastWords()){e.preventDefault();sayAgain(lastWords());return;}
 if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.repeat&&!e.isComposing&&!submit.disabled){
  e.preventDefault();el('form').requestSubmit(submit);
 }
};
prompt.oninput=()=>{touchComposer();count();save();setButton();planAhead();noctqApart.draw(!!studio?.making()&&!prompt.value.trim());};
preset.onchange=()=>{touchComposer();wantedPreset=preset.value;renderChoices();controls(true);save();planAhead();};
aspect.onchange=()=>{noctqPlan.tap('shape');touchComposer();const own=aspect.value==='own';wantedAspect=own?(ownNow()??presets[preset.value]?.text[wantedAspect]??[1024,1024]).join('x'):aspect.value==='phone'?PHONE_SIZE:aspect.value;controls(true);save();planAhead();if(own&&caret(el('ownWidth')))el('ownWidth').select();};
for(const id of ['ownWidth','ownHeight'])el(id).oninput=()=>{noctqPlan.tap('shape');touchComposer();wantedAspect=el('ownWidth').value+'x'+el('ownHeight').value;controls(true);save();planAhead();};
// Enter goes on to the next field. It must not send a picture whose height is still the old one.
for(const [id,next] of [['ownWidth',el('ownHeight')],['ownHeight',prompt]])el(id).onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();next.focus();if(next!==prompt)next.select();}};
size.onchange=()=>{touchComposer();if(size.value)backdrop='';controls(true);save();};
// BEGIN PURE
const BACKDROPS={none:'透明背景',tile:'無縫圖樣'};
// END PURE
function renderBackdrop(){
 const words=usesText(),now=backdropNow(),chip=el('backdropChip');
 el('backdropBox').hidden=!words&&!plainEdit();el('backdropTile').hidden=!words;
 el('backdropNone').textContent=words?'透明':'去背';
 for(const x of document.getElementsByName('backdrop'))x.checked=x.value===now;
 setTip('backdropHint',...words?['透明：只畫主體，存成透明 PNG。','無縫圖樣：上下左右接得起來，適合布料、桌布和材質。']:['去背：只留下主體，存成透明 PNG。位置和大小不變。']);
 chip.hidden=!now;chip.textContent=now?(words?BACKDROPS[now]:'去背')+' ×':'';chip.title=now?'改回一般背景':'';
 markExtras();
}
function renderSteps(){
 if(preset.options.length!==offered().length)renderChoices();
 const own=usesText()&&ownNegative();
 el('stepsBox').hidden=!PAGE.turboLora;el('stepsChip').hidden=!PAGE.turboLora||allSteps;
 for(const x of document.getElementsByName('steps')){x.checked=(x.value==='turbo')===turboNow();x.disabled=own;}
 el('stepsHint').textContent=own?'自己寫了不要出現的東西，這張會用完整步數。':'';
}
function setSteps(all){touchComposer();allSteps=all;controls(true);save();}
for(const x of document.getElementsByName('steps'))x.onchange=()=>setSteps(x.value==='all');
el('stepsChip').onclick=()=>{setSteps(true);caret();};
function setBackdrop(value){noctqPlan.tap('backdrop');touchComposer();backdrop=value;if(value&&!usesText())size.value='';controls(true);save();planAhead();}
for(const x of document.getElementsByName('backdrop'))x.onchange=()=>setBackdrop(x.value);
el('backdropChip').onclick=()=>{setBackdrop('');caret();};
