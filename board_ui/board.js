'use strict';
// The words of an i beside a feature are its label, so the bubble and a screen reader say the same.
const TIP='說明：',setTip=(id,...lines)=>el(id).setAttribute('aria-label',TIP+lines.join('\n'));
const el=id=>document.getElementById(id), prompt=el('prompt'), preset=el('preset'), size=el('size'), submit=el('submit');
const PAGE=document.documentElement.dataset;
// The same CSS pixels feed layout and the places calculated from it.
function spacing(name){return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--'+name));}
if(PAGE.label){el('environmentLabel').textContent=[PAGE.label,location.port].filter(Boolean).join(' · ');el('environmentLabel').hidden=false;}
let fitWriting=()=>{};
const storage='noctq-draft-v2';
const slots=[null,null], rows=new Map();
const finger=matchMedia('(pointer:coarse)'); // A field that gets the focus opens the keyboard there.
// Puts the cursor in a field. On a phone the page never does that by itself: the keyboard would cover half of it. It comes when somebody taps the field, and stays while somebody writes.
// instead: what gets the focus there, so that a screen reader does not lose its place.
const isField=n=>!!n?.matches?.('textarea,input:not([type=button],[type=checkbox],[type=color],[type=file],[type=radio],[type=range],[type=submit])');
function caret(field=prompt,instead=null){
 if(finger.matches&&!isField(document.activeElement)){if(field===prompt){studio?.make(true);openSet(false);}instead?.focus({preventScroll:true});return false;}
 field.focus({preventScroll:true});return true;
}
let regionFile=null,composerRevision=0,revisions=0,restoreRequest=0,restoreController=null; // Each of the two sentences keeps its own number while the other one is in the box.
let quietly=false; // The sentence that is not in the box is worked on, see inBox() of createStudio. Nothing of the page may take it for a hand.
function touchComposer(){composerRevision=++revisions;if(quietly)return;if(restoreController)restoreController.abort();noctqShared.touched();}
// What the phone and the computer share, see shared.js and draft.js. draftBox: the two sentences, as they see them.
// awayBase: the base picture that the words belong to while the page does not have it, {id, shut, gone, parts}. regionWaits: the names of an area that is still on its way.
let draftBox=null,awayBase=null,regionWaits=null;
const NOT_HERE='照片還沒傳到。等它出現，或先移除它再送出。';
const isTile=s=>!!(s?.waits||s?.shut),ownPhoto=s=>!!(s?.file||s?.waits); // A sign in place of a photo that is on its way, or of a picture in a folder.
let regionView=null;
function clearRegion(){if(regionFile||regionWaits)touchComposer();regionFile=regionWaits=null;draftBox?.arrived();el('regionFile').value='';el('regionClear').hidden=true;el('regionStatus').textContent='只重畫選起來的地方。';}
el('regionClear').onclick=()=>{clearRegion();controls(true);};
el('regionFile').onchange=()=>{
 const input=el('regionFile'),f=input.files?.[0];
 if(f)touchComposer();
 if(!f||f.type!=='image/png'||!f.size||f.size>4*1024*1024){
  input.value='';const kept=regionFile?'已保留原遮罩「'+regionFile.name+'」。':'';
  err(f?'請選取 4 MiB 以下的灰階 PNG 遮罩。'+kept:'未選取新遮罩。'+kept);return;
 }
 regionFile=f;regionWaits=null;el('regionClear').hidden=false;el('regionStatus').textContent='已選擇 '+f.name+'；白色修改、黑色保留。';err();controls(true);
};
el('regionFile').oncancel=()=>{if(regionFile)err('未選取新遮罩。已保留原遮罩「'+regionFile.name+'」。');};
let intent='edit',adoptedStyle='',promptEnabled=false,assisting=false,promptPair=null,originalPrompt=null;
const modes={done:'已完成',failed:'沒畫成',running:'處理中',queued:'已送出',waiting:'排隊中'};
const PAGE_ROWS=24;
let data={active:null,jobs:[]}, previous=null, sending=false, restoring=false, maxRows=PAGE_ROWS, timer, toastTimer, epoch=0, busyAfter=0;
const quantity=el('candidateCount'),countMenu=el('countMenu'),countChoices=[...countMenu.querySelectorAll('[data-count]')];
// The usual number is the one of the last pictures that were sent from this browser. Before the first ones it is a setting of the workbench, see pictures_at_once.
// What was kept says which one it was then: it was no choice if it is the same, so the usual one of today takes its place.
let lastCount='';try{const v=localStorage.getItem('noctq.count');if(/^\d+$/.test(v)&&+v>=+quantity.min&&+v<=+quantity.max)lastCount=quantity.value=v;}catch{}
const keepCount=n=>{lastCount=String(n);try{localStorage.setItem('noctq.count',lastCount)}catch{}};
const usualCount=()=>lastCount||quantity.defaultValue,countOf=s=>!s?.count||s.count===(s.usual??'1')?usualCount():s.count;
// Words of its own for every picture. An edit has none: all of its pictures show the same change.
// An edit is sent as it was typed. Of several pictures only the first one is: each of the others gets the same change in other words.
const VARY_TIP=el('varyRow').querySelector('.tip').getAttribute('aria-label');
const rewords=()=>!usesText()&&intent==='edit'&&writeKind()==='edit'&&!backdropNow()&&canWrite();
// The card counts like the switch: a version that he chose is there because he wants words. The sentence alone, when he chose that, is the same for all.
const varyWords=el('varyWords'),varies=()=>!noctqPaper.picked()?.plain&&(rewords()||(usesText()||writeKind()==='look')&&(writesNow()||noctqPaper.brings())&&canWrite());
// The box holds words that are drawn as they are. They belong to the first picture, and each of the others gets its own.
const writtenFirst=()=>varies()&&reviewed()&&!rewords();
// Several pictures from the same words, although each could have its own. The line below the box says so, see oddParts() in howto.js.
const sameWords=()=>countNow()>1&&!(varies()&&varyWords.checked)&&(usesText()||writeKind()==='look'&&!extendTo()&&!backdropNow()||rewords())&&canWrite();
const ownWordsEach=()=>{varyWords.checked=true;noctqPaper.anew();if(!varies()){const box=el('writeDetails');box.checked=true;box.onchange();}varyWords.dispatchEvent(new Event('change'));};
varyWords.onchange=()=>{touchDrawing();save();setButton();planAhead();};
let candidates=null;
// How many are drawn: what the sentence says, or what was chosen. NaN while the field holds no number.
const countNow=()=>noctqPlan.now('count')??(quantity.validity.valid?quantity.valueAsNumber:NaN);
// The server runs the batch. candidates is its view: id, total, done, left, current. The island tells how far it is.
function candidateNotice(){
 const b=candidates,planned=countNow()>1;
 quantity.disabled=sending;
 nameSettings();
 for(const x of countChoices){x.disabled=quantity.disabled;x.setAttribute('aria-pressed',String(x.dataset.count===quantity.value));}
 const job=b&&data.jobs.find(j=>j.id===b.current),pace=b&&job&&paceOf(job),each=pace?.total,whole=planned&&taskSteps.expected();
 // The picture of the moment has its own countdown. The whole batch follows it, so both numbers go down together.
 if(b)batchCountdown=each?steadyLeft(batchCountdown,'batch',restSeconds(pace,b,isLarge(job.options?.helper??'builtin'),!!job.options?.expand||furtherWords(job),plainWriting(job.options?.detail),countdown?.id===b.current&&!!job.way)+(countdown?.id===b.current?countdown.left:job.options?.expand?each:pace.draw.new),Date.now()):batchCountdown;
 else batchCountdown=null;
 const ownWords=planned&&varies();el('varyRow').hidden=!ownWords;{const edits=rewords(),said=edits?'每張換個說法':'每張補寫不同內容',name=varyWords.labels[0];if(name.textContent!==said){name.textContent=said;el('varyRow').querySelector('.tip').setAttribute('aria-label',edits?'說明：第 1 張照你寫的字改。其他每張請模型換個說法，要改的事都一樣，一種說法改不動時，另一種可能有用。\n取消：每張都用你寫的字，只換種子。':VARY_TIP);}}
 el('candidateNote').hidden=!planned;queue.draw();
 const p=noctqPaper.version(),anew=!!p?.kept&&p.texts.slice(0,countNow()).some((t,n)=>!t&&p.v.texts[n]); // Because of what must not appear or other settings, words that a model wrote are written again, see goes() in paper.js.
 const value=planned?(whole?'整批'+taskSteps.about(whole)+'。':'')+(ownWords&&varyWords.checked?(anew?'你改過的張照你的字畫，其他張重寫。':noctqPaper.brings()?'已經寫好的張照寫好的字畫，其他輪到時另外寫。':rewords()?(writesDetails()?'每張換個說法再寫，要改的事一樣。':'第 1 張照你寫的字，其他每張換個說法，要改的事一樣。'):writtenFirst()?'第 1 張用框裡的字，其他每張另外寫一份。':'每張補寫不同內容，畫面比較不像。'):sameWords()?reviewed()?'每張都用框裡這一份字，只有種子不同。':'每張都用同一份字，只有種子不同。':'依序生成，每張種子不同。')+'送出後可以關閉分頁。':'';
 if(el('candidateState').textContent!==value)el('candidateState').textContent=value;
}
quantity.oninput=()=>{noctqPlan.tap('count');touchDrawing();setButton();taskSteps.changed();planAhead();}; // More pictures take longer.
for(const x of countChoices)x.onclick=()=>{quantity.value=x.dataset.count;quantity.oninput();};
quantity.onkeydown=e=>{if(e.key==='Enter'&&!e.ctrlKey&&!e.metaKey){e.preventDefault();if(quantity.reportValidity())el('setOpen').focus();}};
let studio=null,talk=null,island=null;
// BEGIN PURE
// No page access in here. tests/ui-logic.test.cjs runs these blocks on their own.
const PHONE='(max-width:820px),(max-width:960px) and (max-height:500px)'; // upright, or turned on its side. board.css asks the same.
// Closed, the list has room for the numbers alone on a phone. Open, board.css adds the name.
const ratioOption=k=>{const short=matchMedia(PHONE).matches&&CSS.supports('appearance','base-select'),name=ASPECT_NAMES[k],o=new Option(short?k:k+' '+name,k);if(short){o.dataset.name=name;o.setAttribute('aria-label',k+' '+name);}return o;};
const ASPECT_NAMES={'16:9':'橫向寬幅','9:16':'直向長幅','1:1':'方形','4:3':'橫向','3:4':'直向','3:2':'橫向相片','2:3':'直向相片'};
const TASK_NAMES={image:'生圖',film:'做影片',vision:'讀圖',prompt:'整理提示詞',recover:'接回先前的工作',look:'看圖核對',ahead:'先補寫',warm:'保留模型',train:'訓練畫風',chat:'其他程式的對話',talk:'對話'};
const DEFAULT_LIMITS={megapixels:100,upload_mib:20,prompt:4000,count:100,region_side:4096,short:60,refine:4227072};
// A size that the person typed stands in the place of a shape, as 820x1200. The model draws about as many pixels as the square of the
// quality has, in nearly the same shape, and the picture is brought to the typed size. The server has the same rule.
const isOwn=aspect=>/^[^:x]*x[^:x]*$/.test(aspect??''); // Also while somebody is still typing.
function ownSize(aspect,own){
 const size=/^\d{1,6}x\d{1,6}$/.test(aspect??'')&&own?aspect.split('x').map(Number):null;
 return size&&Math.min(...size)>=own.least&&Math.max(...size)<=Math.min(own.most,own.shape*Math.min(...size))?size:null;
}
function ownRender(p,size){
 const side=p?.render?.['1:1']?.[0];if(!side)return size;
 const ratio=size[0]/size[1],middle=side*Math.sqrt(ratio)/32,near=[],off=s=>Math.max(.01,Number(Math.abs(s[0]/s[1]/ratio-1).toFixed(6))),far=s=>Math.abs(s[0]*s[1]-side*side);
 for(let w=Math.ceil(middle*.95);w<=Math.floor(middle*1.05);w++)near.push([32*w,32*Math.floor(w/ratio+.5)]);
 return near.find(s=>s.join()===size.join())??near.reduce((a,b)=>off(b)<off(a)||off(b)===off(a)&&far(b)<far(a)?b:a);
}
function readLimits(reply){
 const out={...DEFAULT_LIMITS};
 for(const key of Object.keys(out)){const v=reply?.limits?.[key];if(Number.isInteger(v)&&v>0)out[key]=v;}
 return out;
}
// Warm runs measured on one card. Shown only until this workbench has times of its own.
const MEASURED={text:{draft:25,quality:37,ultra:82},edit:{draft:[[768,17],[1024,21]],quality:[[1024,17],[1440,33]],ultra:[[1536,38],[2056,91]]},
 // like: a new picture that comes with the pictures of its style. pair: an edit with a picture that helps, by its side as in edit.
 like:{draft:19,quality:30,ultra:47},pair:{draft:[[896,19]],quality:[[1152,30],[1440,47]],ultra:[[1152,30],[1440,47]]},
 // The same rows with the eight step model.
 turbo:{text:{draft:12,quality:12,ultra:28},edit:{draft:[[768,10],[1024,13]],quality:[[1024,13],[1440,26]],ultra:[[1536,32],[2056,62]]},
  like:{draft:14,quality:24,ultra:38},pair:{draft:[[896,14],[1152,24]],quality:[[896,14],[1152,24],[1440,38]],ultra:[[896,14],[1152,24],[1440,38]]}}};
const POSED=1.9; // How much longer the same picture takes with a pose, on the same card.
function measuredEdit(points,side){
 const [[a,x],[b,y]]=[points[0],points[points.length-1]];
 return a===b||!(side>a)?x:x+(y-x)*Math.min(1,(side-a)/(b-a));
}
// With a picture that helps. Above the largest measured size nothing is known. Below the smallest one it takes no longer than there.
function measuredPair(points,side){
 const at=points.findIndex(p=>p[0]>=side);
 return at<0?null:Math.round(measuredEdit(points.slice(Math.max(0,at-1),at+1),side));
}
// The side follows the base picture between the two limits of the quality, as on the server.
// helped: 'original' or 'small' when a picture helps, see edit_side() in noctq_sizes.py.
function editSide(p,w,h,helped){
 if(!p?.edit_side)return 0;
 const least=p.edit_least||p.edit_side,pair=p.edit_pair_side||p.edit_side,side=Math.min(p.edit_side,Math.max(helped?Math.min(least,pair):least,Math.round(Math.sqrt(w*h))||0));
 return helped==='small'?Math.min(side,pair):side;
}
// What the server found when it looked at a finished picture. Nothing to say means null.
function checkView(checks,followed){
 const missed=followPoints(followed).filter(p=>p.verdict==='no').map(p=>({title:'沒有照做：'+p.want,detail:'看到的是：'+p.seen}));
 if(checks?.level!=='warn'&&!missed.length)return null;
 const own=checks?.level==='warn'&&Array.isArray(checks.items)?checks.items:[];
 const items=own.filter(x=>typeof x?.title==='string'&&x.title).map(x=>({title:x.title,detail:typeof x.detail==='string'?x.detail:''})).concat(missed);
 const share=checks?.level==='warn'?checks.changed_share:null;
 return {items,share:Number.isFinite(share)&&share>=0&&share<=1?'畫面約有'+(share>0&&share<.01?'不到 1':' '+Math.round(share*100))+'% 不同':''};
}
// What the local model saw when it compared the picture with the words of the user.
const VERDICTS={yes:['✓','有'],no:['✗','沒有'],unsure:['？','看不準']};
function followPoints(followed){
 const list=Array.isArray(followed?.points)?followed.points:[];
 return list.filter(p=>typeof p?.want==='string'&&typeof p.seen==='string'&&Object.hasOwn(VERDICTS,p.verdict));
}
const DEFAULT_PRESETS={quality:{label:'品質優先',note:'',text:{'16:9':[1920,1080]},edit_side:0},draft:{label:'較快',note:'',text:{'16:9':[1920,1080]},edit_side:0}};
// Sizes belong to the server. Entries it describes badly are skipped, never guessed.
function readPresets(reply){
 const list=reply?.presets;
 if(!list||typeof list!=='object'||Array.isArray(list))return null;
 const side=v=>Number.isInteger(v)&&v>0?v:0;
 const known=['ultra','quality','draft'],rank=k=>known.includes(k)?known.indexOf(k):known.length,out={};
 for(const key of Object.keys(list).sort((a,b)=>rank(a)-rank(b))){
  const p=list[key];if(!/^[a-z]{1,20}$/.test(key)||typeof p?.label!=='string'||!p.label.trim())continue;
  const text={};
  for(const ratio of Object.keys(ASPECT_NAMES)){
   const v=p.text?.[ratio];
   if(Array.isArray(v)&&v.length===2&&v.every(n=>Number.isInteger(n)&&n>0))text[ratio]=v;
  }
  if(!text['16:9'])continue;
  const k2=Math.max(...text['16:9'])>=2048&&!/2K/i.test(p.label)?'（2K）':'';
  const render={};
  for(const ratio of Object.keys(text)){const v=p.render?.[ratio];render[ratio]=Array.isArray(v)&&v.length===2&&v.every(n=>Number.isInteger(n)&&n>0)?v:text[ratio];}
  out[key]={label:p.label+k2,note:typeof p.note==='string'?p.note:'',text,render,edit_least:side(p.edit_least),edit_side:side(p.edit_side),edit_pair_side:side(p.edit_pair_side)};
 }
 return Object.keys(out).length?out:null;
}
function seedNote(options){
 const asked=options?.asked_seed;
 return Number.isInteger(asked)?'種子 '+asked+' 和底圖生成時相同，會讓畫面過曝。已改用 '+options.seed+'。':'';
}
// Always sent, because the server keeps the models for its own default time when it hears nothing.
function withKeepWarm(body,seconds){return {...body,keep_warm:seconds};}
// Undo composePrompt, so a restored job shows the scene and the style in their own fields.
function splitStyle(text){
 const m=/^New scene \/ 新場景：([\s\S]*?)\n\nVisual style only \/ 只借用風格（[^）]*）：([\s\S]+)$/.exec(text||'');
 return m?{text:m[1],style:m[2]}:null;
}
// The size the model gives a picture, which is also the size of the edited one.
function promptWeight(text){
 const wide=/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/g;
 return (text.match(wide)??[]).length+2*(text.replace(wide,' ').match(/\p{L}+|\p{N}+/gu)??[]).length;
}
// Python rounds a half to the even number.
const even=v=>{const r=Math.round(v);return r-v===.5&&r%2?r-1:r;};
function encodedSize(w,h,side){
 const fit=v=>Math.max(32,even(v/32)*32);
 return [fit(Math.sqrt(side*side*w/h)),fit(Math.sqrt(side*side*h/w))];
}
// The canvas a picture grows to, as on the server. Null when it has that shape already.
function extendSize(p,w,h,ratio){
 const [a,b]=ratio.split(':').map(Number),want=a/b;
 if(!p?.edit_side||!(w>0&&h>0)||Math.abs(w/h/want-1)<=.03)return null;
 const natural=Math.sqrt(Math.max(w,h*want)*Math.max(h,w/want)),side=Math.min(p.edit_side,Math.max(p.edit_least||p.edit_side,natural));
 return [Math.sqrt(want),1/Math.sqrt(want)].map(share=>even(side*share/32)*32);
}
// The size after refining. Null when the picture is that large already, or too long.
function refineSize(pixels,w,h){
 const ratio=w/h;
 return ratio>=1/3&&ratio<=3&&w*h<=pixels*.8?[ratio,1/ratio].map(r=>even(Math.sqrt(pixels*r)/16)*16):null;
}
function splitStage(stage){
 const m=/^(等待顯卡)：([\s\S]+)$/.exec(stage||'');
 return m?{title:m[1],detail:m[2]}:{title:stage||'',detail:''};
}
// later: whole seconds since the server said it.
function leaseView(lease,later=0){
 if(!lease||!['free','busy','warm'].includes(lease.state))return null;
 const time=s=>Number.isFinite(s)&&s>=0?'已 '+formatDuration(s+later):'';
 const who=lease.mine?'本工作台':'「'+(lease.environment||'其他')+'」環境';
 const waiting=Array.isArray(lease.waiting)?lease.waiting:[];
 const line=waiting.slice(0,2).map(w=>'「'+(w.environment||'其他')+'」'+(TASK_NAMES[w.task]||'工作')+(Number.isFinite(w.seconds)?'（已等 '+formatDuration(w.seconds+later)+'）':''));
 if(waiting.length>2)line.push('另外 '+(waiting.length-2)+' 項');
 const queue=line.length?'等候中：'+line.join('、'):'';
 const now=lease.state==='free'?(queue?'顯卡剛釋出':'顯卡空閒'):
  lease.state==='warm'?(lease.mine?'模型仍留在顯存':'顯卡由'+who+'保留模型，需要時會讓出'):
  '顯卡由'+who+'使用中';
 const detail=lease.state==='free'?'':[lease.state==='busy'?lease.label:'',time(lease.seconds)].filter(Boolean).join('，');
 const model=lease.state==='free'?'':lease.model?'模型：'+lease.model+(lease.use?'（'+lease.use+'）':''):lease.mine?'':'那邊沒有寫是哪個模型，不影響畫圖';
 return {text:[now+(detail?'（'+detail+'）':''),queue].filter(Boolean).join(' · '),model,idle:lease.state==='free'&&!queue,
  canRelease:lease.state==='warm'&&lease.mine===true,queue};
}
const weight=n=>n>=1e9?(n/1e9).toFixed(1)+' GB':n>=1e6?Math.round(n/1e6)+' MB':Math.ceil(n/1e3)+' KB';
// Whether the card has this model now, as far as anybody says: ComfyUI names the files of the picture that it draws, the engines name what they have loaded, and the lease names the model that it is for.
function cardUse(row,status){
 const last=name=>String(name).split('/').pop().toLowerCase().replace(/:latest$/,''),file=last(row.name),lease=status?.lease;
 const named=!!lease?.mine&&lease.state!=='free'&&!!lease.model&&(lease.model===row.called||lease.model.startsWith(row.called+' + '));
 if(named&&lease.state==='busy'||status?.queue?.models?.some(n=>last(n)===file))return 'busy';
 return named||status?.loaded?.some(n=>last(n)===file)?'kept':'';
}
// A program on the card that does not stand in the line. both: a model of ours is there as well.
function outsideText(outside,both){
 if(!outside)return '';
 return (outside.model?'另一個 Ollama（'+outside.model+'）':'別的程式')+(Number.isFinite(outside.mib)?'佔用 '+(outside.mib/1024).toFixed(1)+' GB 顯存。':'佔用顯存。')+(both?'和工作台的模型擠在一起，畫面會卡。':'這時再載入模型，畫面可能會卡。');
}
// The numbers of the card and of the memory, as the page shows them. What nobody reported says so, and its share is null. soon: the first answer is still on its way.
function cardNumbers(sample,soon=false){
 const gpu=sample?.gpu,memory=sample?.memory,none={text:soon?'讀取中':'未回報',share:null},ok=(part,all)=>Number.isFinite(part)&&Number.isFinite(all)&&all>0&&part>=0&&part<=all,gb=mib=>(mib/1024).toFixed(1);
 return {name:gpu?.name?gpu.name.replace(/^NVIDIA (GeForce )?/,'')+(gpu.temp_c!=null?' · '+gpu.temp_c+'°C':''):'顯卡',
  use:ok(gpu?.util,100)?{text:gpu.util+'%',share:gpu.util/100}:none,vram:ok(gpu?.used_mib,gpu?.total_mib)?{text:gb(gpu.used_mib)+' / '+gb(gpu.total_mib)+' GB',share:gpu.used_mib/gpu.total_mib}:none,
  ram:ok(memory?.free_mib,memory?.total_mib)?{text:gb(memory.total_mib-memory.free_mib)+' / '+gb(memory.total_mib)+' GB',share:1-memory.free_mib/memory.total_mib}:none};
}
function sizeText(result){
 const a=result.render_size,b=result.size,out=b.join(' × ');
 // A few cropped rows are not worth a remark, an enlarged picture is.
 return Array.isArray(a)&&Math.abs(a[0]*a[1]/(b[0]*b[1])-1)>.05?out+'（模型原生 '+a.join(' × ')+'）':out;
}
function timingText(result){
 const notes=[]; // Where the seconds went stands in the list of the steps, see steps.js.
 const a=result?.render_size,b=result?.size;
 if(Array.isArray(a)&&Array.isArray(b)&&a.join()!==b.join())notes.push('以 '+a.join(' × ')+' 生成，再調整為 '+b.join(' × '));
 const refs=Array.isArray(result?.reference_sizes)?result.reference_sizes.filter(v=>Array.isArray(v)&&v.length===2):[];
 if(Number.isInteger(result?.encode_side))refs.forEach((v,n)=>notes.push((n?'參考圖 ':'底圖 ')+v.join(' × ')+'，模型以約 '+encodedSize(...v,result.encode_side).join(' × ')+' 讀取'));
 if(Array.isArray(result?.style_sizes)&&result.style_sizes.length)notes.push('附上 '+result.style_sizes.length+' 張畫風的參考圖');
 if(result?.warm_start===true&&!result.way)notes.push('沿用已載入的模型');
 if(result?.recovered===true)notes.push('工作台重新啟動後接回，沒有耗時記錄');
 if(result?.retried===true)notes.push('ComfyUI 途中當掉，已自動重跑一次');
 if(Array.isArray(result?.region_colour)&&result.region_colour.some(Boolean))notes.push('選區已扣掉模型帶來的色偏');
 if(result?.region_grown>0)notes.push('已自動補齊漏選的地方，比選區多 '+Math.max(1,Math.round(result.region_grown*100))+'%');
 return notes.join('；');
}
// END PURE
// The server owns the list of qualities and their pixel sizes. Older servers have no list.
const aspect=el('aspect');
let ownLimits=null,limits=DEFAULT_LIMITS,wantedNegative=null,wantedAvoid='',negativePrompt='',presets=DEFAULT_PRESETS,optionsState='todo',wantedPreset='quality',wantedAspect='16:9',backdrop='',allSteps=true,fineSteps=false,editSteps='turbo'; // Every step is the usual way: with eight, 3 of 12 pictures of a difficult pose had a hand too many or a person missing, with all of them none.
const usesText=()=>!slots[0]||intent==='style';
// The words to avoid that came with the sentence in the box, see withGuests() in howto.js. wantedNegative and wantedAvoid are his own lists, for every sentence.
let guests=NO_GUESTS;
const negativeNow=()=>{const own=wantedNegative??negativePrompt,all=wantedNegative===null&&optionsState!=='done'&&guests.as||withGuests(own,guests,'，');return all===own?wantedNegative:all;},avoidNow=()=>withGuests(wantedAvoid,guests,'、');
const ownList=()=>usesText()?wantedNegative??negativePrompt:wantedAvoid,wholeList=()=>usesText()?negativeNow()??negativePrompt:avoidNow(),guestsNow=()=>guestsIn(ownList(),guests);
// Those that came with a job, for whoever takes its words again.
const cameWith=j=>guestsFrom({came:j?.options?.negative_guests,as:j?.options?.negative});
// These come with the sentence, in place of the ones before or beside them (more). What the list has already is not there twice. less: what he wrote himself and rests meanwhile.
function bringGuests(words,more=false,less=[]){
 if(!more)guests=guestsFrom({less});const list=wholeList(),here=guestsNow(),fresh=[];for(const w of words)if(!onList([list,...fresh].join('\n'),w))fresh.push(w);
 guests=guestsFrom({came:[...here,...fresh],as:[list.trim().replace(/[\s,，、;；]+$/,''),...fresh].filter(Boolean).join(usesText()?'，':'、'),less:guests.less});
}
// One base picture and nothing else. Only then can it grow or lose its background.
const plainEdit=()=>!usesText()&&!slots[1]&&!regionFile;
const extendTo=()=>plainEdit()?size.value:'';
// What an edit is to leave out. No way of editing reads it, so the writer turns it into what is seen there instead.
const avoidInEdit=()=>!usesText()&&writeKind()==='edit'&&!backdropNow()&&canWrite()?avoidNow().trim():'';
const avoidWaits=()=>{const words=avoidInEdit();return !!words&&!(reviewed()&&written.avoid===words)&&!(noctqPaper.version()&&(noctqPaper.version().v.avoid===words||noctqPaper.version().kept&&writes.avoid));},avoidsByWriting=()=>avoidWaits()&&writes.avoid; // Whoever turns the writing off keeps the words, and they rest.
const ownNegative=()=>{const list=negativeNow();return list!==null&&list!==negativePrompt&&!!list.trim();};
// A change has a choice of its own (editSteps). Measured on two people: 25 steps left them standing in 6 of 6 large movements and missed plain changes too, eight steps moved them.
const pickedSteps=(edit=!usesText())=>{const kind=edit?editSteps:fineSteps?'fine':allSteps?'all':'turbo';return kind==='turbo'&&(!PAGE.turboLora||noctqWays.bold(edit?'edit':'new'))?'all':kind;};
const usualSteps=(edit=!usesText())=>edit&&PAGE.turboLora?'turbo':'all';
const turboNow=()=>pickedSteps()==='turbo';
const fineNow=()=>pickedSteps()==='fine';
const withSteps=(body,kind)=>kind==='turbo'?{...body,turbo:true}:kind==='fine'?{...body,fine:true}:body;
const STEP_KINDS=['turbo','all','fine'];
const STEP_NAMES={turbo:'加速 8 步',all:'完整 25 步',fine:'40 步'};
const FINE=1.3; // 40 steps took 54 s where 25 took 41 s.
// These took 58 and 63 s where the usual one took 39 s, all steps of a new picture: the cache finds no step to leave out.
const SLOW={er_sde:1.5,euler_ancestral:1.6},longer=(o,edit)=>(o.fine?FINE:1)*(edit||o.turbo?1:SLOW[o.sampler]??1);
const backdropNow=()=>usesText()?noctqPlan.now('backdrop')??backdrop:plainEdit()&&backdrop==='none'&&!size.value?'none':'';
const wordless=()=>!!extendTo()||!usesText()&&backdropNow()==='none'||artAlone();
const aspectNow=()=>noctqPlan.now('shape')??(isOwn(wantedAspect)&&ownLimits?wantedAspect:aspect.value),ownNow=()=>ownSize(aspectNow(),ownLimits);
// One press for a phone that is held upright. For the server it is a typed size like any other.
const PHONE_SIZE='820x1200';
const textSize=()=>ownNow()??presets[preset.value]?.text[aspectNow()]??[1920,1080];
const ownRange=()=>'自訂尺寸的寬和高要在 '+ownLimits.least+' 到 '+ownLimits.most+' 之間，長邊不超過短邊的 '+ownLimits.shape+' 倍。';
// With the fast model a new picture is as quick in the larger size, so the small one is offered where it saves time, or while it is chosen.
const offered=()=>Object.entries(presets).filter(([k])=>k!=='draft'||wantedPreset===k||!turboNow()||!usesText());
function renderChoices(){
 const key=Object.hasOwn(presets,wantedPreset)?wantedPreset:Object.hasOwn(presets,'quality')?'quality':Object.keys(presets)[0];
 const list=offered();
 preset.replaceChildren(...list.map(([k,p])=>new Option(p.label,k)));preset.value=key;
 setTip('presetTip',...list.map(([,p])=>p.label+(p.note?'：'+p.note+'。':'')));
 const sizes=presets[key].text;
 aspect.replaceChildren(...Object.keys(sizes).map(ratioOption));
 if(ownLimits){aspect.add(new Option('手機 '+PHONE_SIZE.replace('x',' × '),'phone'));aspect.add(new Option('自訂尺寸','own'));}
 aspect.value=isOwn(wantedAspect)&&ownLimits?wantedAspect===PHONE_SIZE?'phone':'own':Object.hasOwn(sizes,wantedAspect)?wantedAspect:'16:9';renderOwn();
 aspect.disabled=aspect.options.length<2;
}
function renderOwn(){
 const on=!!ownLimits&&isOwn(wantedAspect),bad=on&&!ownNow(),typed=wantedAspect.split('x');
 // A field that nobody sees must not keep the form from being sent.
 el('ownRow').hidden=el('ownWidth').disabled=el('ownHeight').disabled=!on||!usesText()||aspect.value==='phone';
 // The browser shows this beside the field when the form is sent.
 el('ownWidth').setCustomValidity(bad&&usesText()?ownRange():'');if(!on)return;
 for(const [n,id] of ['ownWidth','ownHeight'].entries()){const x=el(id);x.setAttribute('aria-invalid',bad);if(document.activeElement!==x)x.value=typed[n];}
}
async function loadOptions(){
 if(optionsState!=='todo')return;
 optionsState='busy';
 try{
  const r=await fetch('/api/options',{cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(r.status===404){optionsState='done';return;}
  if(!r.ok)throw Error();
  const reply=await r.json();presets=readPresets(reply)??DEFAULT_PRESETS;negativePrompt=typeof reply?.negative_prompt==='string'?reply.negative_prompt.trim():'';optionsState='done';
  looks=Array.isArray(reply?.styles)?reply.styles.filter(x=>x&&['id','name','text'].every(k=>typeof x[k]==='string'&&x[k])):[];
  const own=reply?.own_size;ownLimits=own&&['least','most','shape'].every(k=>Number.isInteger(own[k])&&own[k]>0)?own:null;
  limits=readLimits(reply);quantity.max=limits.count;
  renderChoices();controls(true);count();
 }catch{optionsState='todo';}
}
// null keeps the server's own words, an empty text switches them off. avoidNote: what the heading says about them, the first is the most important one. See around() in paper.js.
let avoidNote=[];
// Nobody touches the field while he writes in it, unless what came with a sentence has gone with it.
let fieldHas=NO_GUESTS;const writeList=list=>{const field=el('negativeText');if(document.activeElement!==field||fieldHas!==guests)field.value=list;fieldHas=guests;};
function renderNegative(){
 const edit=!usesText(),came=guestsNow();
 setTip('negativeHint',...edit?['寫不想看到的東西，例如「杯子、文字」。','補寫會看著底圖，改寫成那裡應該是什麼樣子。']:['請模型避開這些內容。清空就不使用。'],...came.length?['「'+came.join('、')+'」只用這次，送出或清空後就會自己拿掉。']:[],...guests.less.length?['你寫的「'+guests.less.join('、')+'」這次先不用，之後會自己回來。']:[]);
 el('negativeReset').textContent=edit?'清空':'恢復預設';el('negativeText').placeholder=edit?'例如：杯子、文字':'';
 const once=[came.length&&came.length+' 個只用這次',guests.less.length&&guests.less.length+' 個先不用'].filter(Boolean);
 if(edit){
  const list=avoidNow();writeList(list);
  avoidNote=!list.trim()?once:!avoidInEdit()?['先寫要改什麼',...once]:avoidWaits()&&!writesDetails()?['補寫關著','這次用不到']:['由補寫避開',...once];el('negativeReset').hidden=!list;renderSteps();markExtras();return;
 }
 const changed=wantedNegative!==null&&wantedNegative!==negativePrompt;
 writeList(negativeNow()??negativePrompt);
 avoidNote=once.length?once:!changed?[]:wantedNegative.trim()?['已修改']:['不使用'];
 el('negativeReset').hidden=!changed&&!once.length;renderSteps();markExtras();
}
// What came with the sentence stays apart from what he types beside it.
el('negativeText').oninput=()=>{
 touchComposer();const list=el('negativeText').value,before=ownList(),typed=offList(list,guests.came.filter(w=>!onList(before,w))),less=guests.less.filter(w=>!onList(typed,w)),own=less.length?[typed.trim().replace(/[\s,，、;；]+$/,''),...less].filter(Boolean).join(usesText()?'，':'、'):typed;
 guests=fieldHas=guestsFrom({came:guests.came.some(w=>onList(list,w))?guests.came:[],as:list,less});
 if(usesText())wantedNegative=own===negativePrompt?null:own;else{wantedAvoid=own;writes.avoid=true;}renderNegative();count();save();planAhead();noctqPaper.draw();
};
el('negativeReset').onclick=()=>{touchComposer();guests=NO_GUESTS;if(usesText())wantedNegative=null;else{wantedAvoid='';el('negativeText').value='';}renderNegative();count();save();planAhead();noctqPaper.draw();};
const keepWarm=el('keepWarm');
try{const v=localStorage.getItem('noctq.keepWarm');if([...keepWarm.options].some(o=>o.value===v))keepWarm.value=v;}catch{}
keepWarm.onchange=()=>{try{localStorage.setItem('noctq.keepWarm',keepWarm.value)}catch{}};
// The large writer compares a new description with the request before anything is drawn, see app/noctq_proof.py. The server knows which writers do that. Pictures that lend their style are only known here.
const proofCheck=el('proofCheck'),proofs=()=>proofCheck.checked&&usesText()&&!sentPictures().length,withProof=body=>proofs()?{...body,proof:true}:body;
try{proofCheck.checked=localStorage.getItem('noctq.proof')!=='0';}catch{}
proofCheck.onchange=()=>{try{localStorage.setItem('noctq.proof',proofCheck.checked?'1':'0')}catch{}planAhead();taskSteps.changed();};
const followCheck=el('followCheck');
try{followCheck.checked=localStorage.getItem('noctq.follow')!=='0';}catch{}
const redrawCheck=el('redrawCheck');
try{redrawCheck.checked=localStorage.getItem('noctq.redraw')!=='0';}catch{}
redrawCheck.disabled=!followCheck.checked;
followCheck.onchange=()=>{redrawCheck.disabled=!followCheck.checked;try{localStorage.setItem('noctq.follow',followCheck.checked?'1':'0')}catch{}};
redrawCheck.onchange=()=>{try{localStorage.setItem('noctq.redraw',redrawCheck.checked?'1':'0')}catch{}};
// Another language model is offered only when the settings file names one.
// The model · the program that runs it, such as Qwen4 · Basalt. The same rules as in app/noctq_names.py.
const HELPERS={builtin:'Qwen3-VL 8B · ComfyUI'},uncensored=name=>/abliterat|uncensor|heretic/i.test(name);
if(PAGE.helperClip)HELPERS.clip=(uncensored(PAGE.helperClip)?'Qwen3-VL 8B Uncensored':PAGE.helperClip.replace(/\.safetensors$/,''))+' · ComfyUI';
const plainName=s=>s.replace(/^\s*去審查\s*/,'').replace(/\s*[（(]?\b(?:basalt|ollama|comfyui)\b[）)]?\s*$/i,'').trim()||s;
const LARGE=JSON.parse(PAGE.largeModels||'[]');
for(const [id,tag,called] of LARGE){ // The full name can be as long as the menu: owner/Qwen3.6-35B-A3B-Uncensored-…:Q4_K_M is shown as Qwen3.6-35B · Ollama.
 const name=tag.split('/').pop(),size=name.match(/^.*?\d+B\b/i)?.[0];const engine=' · '+(id.startsWith('basalt')?'Basalt':'Ollama');let label=(plainName(called??'').split('/').pop()||size||name)+engine;
 if(Object.values(HELPERS).includes(label))label=name+engine; // Two of the same size are told apart by their full names.
 HELPERS[id]=label;
}
// BEGIN PURE
// How much a large model thinks before it answers. Every model has levels of its own, the least first. An empty list: it has none to choose from. null: its engine has not told them yet.
const THOUGHTS={off:'不思考',on:'思考',minimal:'思考：最低',low:'思考：低',medium:'思考：中',high:'思考：高',xhigh:'思考：很高',max:'思考：最高'};
const levelName=level=>THOUGHTS[level]??'思考：'+level;
// The level that counts now. Without a choice, or when the model has lost the one that was chosen, it thinks as little as it can.
const levelNow=(levels,chosen)=>levels?.includes(chosen)?chosen:levels?.[0]??'';
// The level to send, or undefined. Without a choice nothing is sent, and the workbench does what it did before there was one.
const levelSent=(levels,chosen)=>chosen!=='off'&&levels?.includes(chosen)?chosen:undefined;
// END PURE
const LEVELS=Object.fromEntries(LARGE.map(([id,,,levels])=>[id,levels??null])),tagOf=id=>LARGE.find(row=>row[0]===id)?.[1],levelsOf=id=>Object.hasOwn(LEVELS,id)?LEVELS[id]:[];
const quickest=LARGE.find(([id])=>id.startsWith('basalt'))?.[0]; // Where nobody chose a model: it writes better than the built-in one, and Basalt answers more than twice as fast as Ollama.
const effortDraws=[],drawEfforts=()=>{for(const draw of effortDraws)draw();};
function learnLevels(rows){let news=false;for(const {id,levels} of rows)if(levels&&Object.hasOwn(LEVELS,id)&&JSON.stringify(levels)!==JSON.stringify(LEVELS[id])){LEVELS[id]=levels;news=true;}if(news)drawEfforts();}
// What was chosen for one use, in this browser: {name of the model: level}. The other tabs follow.
function levelsKept(key){
 const read=()=>{try{const kept=JSON.parse(localStorage.getItem(key));return kept&&typeof kept==='object'?kept:{}}catch{return {}}};
 const own={all:read(),of:id=>own.all[tagOf(id)],sent:id=>levelSent(levelsOf(id),own.of(id)),
  only(id,level){own.all={...own.all,[tagOf(id)]:level};drawEfforts();}, // For this draft.
  choose(id,level){try{localStorage.setItem(key,JSON.stringify({...read(),[tagOf(id)]:level}))}catch{}own.only(id,level);}};
 addEventListener('storage',e=>{if(e.key===key){own.all=read();drawEfforts();}});
 return own;
}
const helperLevels=levelsKept('noctq.helperThink'),talkLevels=levelsKept('noctq.talkThink');
// The select for it, beside the one of the model. What a model cannot do is said in its place, so nobody chooses what changes nothing.
// model(): the id of the model. chosen(id): what was chosen for it. say(text): where a failure is told.
function effortChoice(select,{model,chosen,choose,say=toastError}){
 const box=select.parentElement,none=document.createElement('small'),ask=btn('查思考強度',async()=>{
  const id=model();ask.disabled=true;ask.textContent='正在查…';say('');
  try{
   const r=await fetch('/api/models',{method:'POST',signal:AbortSignal.timeout(180000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({ask:tagOf(id)})}),out=await r.json();
   if(!r.ok)throw Error(out.error);
   learnLevels(out.models);if(levelsOf(id)===null)throw Error('請再試一次。');
   if(model()===id&&!select.hidden)select.focus({preventScroll:true});
  }catch(e){say('查不到思考強度。'+reason(e,'請再試一次。'));}
  ask.disabled=false;ask.textContent='查思考強度';
 },'text-action button');
 none.textContent='這個模型沒有思考強度';box.append(none,ask);
 let saving=false; // What was just chosen stays on the select until it is known whether it was kept.
 const draw=()=>{
  const id=model(),levels=levelsOf(id);box.hidden=!LARGE.length;
  select.hidden=!levels?.length;none.hidden=!levels||!!levels.length;ask.hidden=!!levels;if(select.hidden)return;
  if([...select.options].map(o=>o.value).join()!==levels.join())select.replaceChildren(...levels.map(level=>new Option(levelName(level),level)));
  const now=levelNow(levels,chosen(id));if(select.value!==now&&!saving)select.value=now;
 };
 select.onchange=async()=>{saving=true;try{await choose(model(),select.value);}finally{saving=false;draw();}};effortDraws.push(draw);draw();
}
const helperOptions=()=>Object.entries(HELPERS).map(([id,name])=>nameOption(name+(engineOf(id)==='ollama'?'（較慢）':''),id,34));
// The main large model has a short name. What was kept while it was one of the others still finds it. One of Ollama that is gone gives its place to the first on Basalt, or else to the first that is left, as on the server.
const helperNamed=v=>Object.hasOwn(HELPERS,v)?v:LARGE.find(([id,tag])=>id==='ollama'&&'ollama:'+tag===v)?.[0]??(engineOf(String(v??''))==='ollama'?quickest??LARGE[0]?.[0]:undefined);
const HELPER_NOTES={builtin:'和生圖一起放得下，不用換模型。',clip:'多載入一個約 9 GB 的模型，約 10 秒。生圖仍用 Qwen3-VL 8B，所以同一個種子會得到同樣的圖。',
 ollama:'要和生圖輪流，每次約 40 秒。',basalt:'要和生圖輪流，每次約 40 秒。'},engineOf=v=>v.split(':')[0],isLarge=v=>['ollama','basalt'].includes(engineOf(v));
const helper=el('helper'),otherHelper=()=>helper.value!=='builtin',slowHelper=()=>isLarge(helper.value),helperThinks=()=>helperLevels.sent(helper.value),withHelper=body=>otherHelper()?{...body,helper:helper.value,...(helperThinks()?{think:helperThinks()}:{})}:body;
// The large model would push the image model out after every picture, so the built-in one looks at the pictures then.
const lookHelper=()=>helper.value==='clip'?'clip':'builtin',withFollow=body=>followCheck.checked?{...body,follow:lookHelper(),...(redrawCheck.checked?{redraw:noctqRepair.wish()}:{})}:body;
const writer=el('writer'); // the same choice, where the length is chosen
const explainHelper=()=>{writer.value=helper.value;setTip('helperNote',slowHelper()?'補寫和分析圖片用它。看圖核對仍用 '+HELPERS.builtin+'，才不用每張都重新載入。':'補寫、分析圖片和看圖核對都用它。',HELPER_NOTES[engineOf(helper.value)]);};
// The time in which an answer of the conversation has the card does not count, here as on the server.
const patience=ms=>{
 const late=new AbortController();let left=ms+(slowHelper()?260000:0)+(helperThinks()?900000:0),at=Date.now();
 const clock=setInterval(()=>{
  const now=Date.now(),lease=hardware?.lease;if(!(lease?.mine&&lease.state==='busy'&&lease.task==='talk'))left-=now-at;at=now;
  if(left<=0){clearInterval(clock);late.abort(new DOMException('','TimeoutError'));}
 },1000);
 return late.signal;
};
if(Object.keys(HELPERS).length>1){
 for(const menu of [helper,writer])menu.replaceChildren(...Object.entries(HELPERS).map(([value,text])=>nameOption(text,value,34)));
 writer.onchange=()=>{helper.value=writer.value;helper.dispatchEvent(new Event('change'));};
 el('helperRow').hidden=false;
 try{const v=helperNamed(localStorage.getItem('noctq.helper'))??quickest;if(v)helper.value=v;}catch{}
 explainHelper();
 helper.onchange=()=>{try{localStorage.setItem('noctq.helper',helper.value)}catch{}explainHelper();drawEfforts();refreshEdit();visionControls();setButton();planAhead();};
 effortChoice(el('helperThink'),{model:()=>helper.value,chosen:id=>helperLevels.of(id),choose(id,level){helperLevels.choose(id,level);visionControls();setButton();},say:text=>models.say(text)});
 addEventListener('storage',e=>{const v=e.key==='noctq.helper'&&helperNamed(e.newValue);if(v){helper.value=v;helper.dispatchEvent(new Event('change'));}});
}
// Only this draft: the choice in the menu stays as the person left it for the next visit.
function setHelper(name,level='off'){helper.value=helperNamed(name)??'builtin';if(tagOf(helper.value))helperLevels.only(helper.value,level);else drawEfforts();explainHelper();}
// unsure: nobody knows whether it was sent. The library tells, so the message leads there.
function err(t='',unsure=false){el('error').textContent=t;if(unsure)el('error').append(btn('打開圖庫',()=>{err();studio.browse();},'text-action'));el('error').hidden=!t;}
let undoAction=null,placeMessage=()=>{}; // placeMessage: where a message goes now, see the composer.
let toastSince=0;
// A window lies over the whole page, so a message stands in the one on top.
const TOPMOST=['#info','#folderDialog','#picDialog,#imagePreview','#diagnoseDialog','#trialDialog,#compareDialog,#readDialog,#curveDialog,#askedDialog,#queueDialog,#importDialog,#packDialog','.batch-dialog,#trainDialog,#styleDialog,#draftsDialog,#placesDialog','#settingsDialog'];
function hostToast(){const host=TOPMOST.map(list=>document.querySelector(':is('+list+')[open]')).find(Boolean)??document.body;if(el('toast').parentElement!==host)host.append(el('toast'));}
document.addEventListener('close',e=>{if(e.target.contains(el('toast')))hostToast();},true); // It goes on without the window.
function hideToast(){
 hostToast();
 clearTimeout(toastTimer);el('toast').hidden=true;el('undoArchive').hidden=true;undoAction=null;}
// undo: true restores the last archived rows, a function undoes something else, or does what label says. again: it has been said, and only stays longer.
function toast(t,undo=false,label='復原',again=false){
 hideToast();undoAction=typeof undo==='function'?undo:null;
 el('toast').classList.remove('failed');el('toastText').setAttribute('role','status');el('toastClose').hidden=true;
 if(!again||el('toastText').textContent!==t)el('toastText').textContent=t;el('undoArchive').hidden=!undo;el('undoLabel').textContent=label;el('undoKey').hidden=!!undoAction;el('toast').hidden=false;placeMessage();
 // It lies on the picture of a phone, so it is short there: as long as it takes to read, or to change one's mind.
 toastSince=performance.now();toastTimer=setTimeout(hideToast,undo?finger.matches?5000:8000:finger.matches?Math.min(3600,1300+t.length*45):2600);
}
// Whoever goes on with something else has read it.
document.addEventListener('pointerdown',e=>{if(e.pointerType!=='mouse'&&!el('toast').hidden&&!el('toast').contains(e.target)&&performance.now()-toastSince>700)hideToast();},true);
// Failures stay until somebody closes them.
function toastError(t){
 hideToast();el('toast').classList.add('failed');el('toastText').setAttribute('role','alert');
 el('toastText').textContent=t;el('toastClose').hidden=false;el('toast').hidden=false;placeMessage();toastSince=performance.now()+800;
}
// Whether a failure stands there that came after this moment. What only went well does not take its place.
const failedSince=t=>!el('toast').hidden&&el('toast').classList.contains('failed')&&toastSince-800>=t;
el('toastClose').onclick=hideToast;
// A description without one of its phrases. The others keep their commas, and the end its full stop.
// Another phrase may hold the same words, so only a whole one is changed.
const swapped=(text,said,now)=>{let done=false;const out=text.replace(/[^，。；,;\n]+/g,p=>done||p.trim()!==said?p:(done=true,now));return done?out:text.replace(said,()=>now);};
const latin=text=>!/[\u4e00-\u9fff，。]/.test(text);
const without=(text,said)=>(text.match(/[^，。；,;\n]+[，。；,;\n]*/g)??[]).reduce((left,p)=>p.replace(/[，。；,;\n]+$/,'').trim()!==said?left+p:p.includes('\n')&&left&&!left.endsWith('\n')?left.replace(/[，；,; ]+$/,'')+'\n':left,'').trim().replace(/[，；,;]$/,latin(text)?'':'。');
// What is being read stays where it is, however much appears above it: the part that is typed in or pointed at, or the first one in view.
function holdPlace(box,parts,change){
 const {top,bottom}=box.getBoundingClientRect(),at=e=>e.getBoundingClientRect(),shown=e=>at(e).bottom>top&&at(e).top<bottom;
 const used=[':has(:is(input,textarea):focus)',':hover',':focus-within'].flatMap(s=>parts.filter(e=>e.matches(s))),all=box.scrollTop?parts:[];
 const held=used.find(shown)??all.find(e=>shown(e)&&at(e).top>=top)??all.find(shown),was=held&&at(held).top;
 change();if(held?.isConnected)box.scrollTop+=at(held).top-was;
}
function reason(e,offline){
 if(e?.name==='TimeoutError')return '等候工作台回應逾時。'+offline;
 if(e instanceof TypeError)return '連不上工作台。'+offline;
 return e?.message||offline;
}
let noticeEnds=0;
function hideNotice(){clearTimeout(noticeEnds);el('notice').hidden=true;el('noticeText').textContent='';el('noticeAction').onclick=null;}
function showNotice(text,label='',action=null,failed=false){
 el('notice').classList.toggle('failed',failed);el('noticeText').textContent=text;
 el('noticeAction').hidden=!action;el('noticeAction').textContent=label;
 el('noticeAction').onclick=action?()=>{hideNotice();action();}:null;
 el('notice').hidden=false;
 // On a phone it lies on the picture. What only tells something goes by itself.
 clearTimeout(noticeEnds);if(!failed&&matchMedia(PHONE).matches)noticeEnds=setTimeout(hideNotice,8000);
}
el('noticeClose').onclick=hideNotice;
// aside: the other sentence, see createStudio.
function save(){
 if(quietly||!studio)return;keepOnce();const kind=studio.kind(),mine=studio.box(kind),other=studio.box();
 const one=d=>{const own=draftBox?.of(d.kind);return {written:d.written,...(d.guests&&d.guests!==NO_GUESTS?{guests:d.guests}:{}),previous:(d.slots[0]?d.previous?.id:d.wants?.id)??null,shut:!!(d.slots[0]??d.wants)?.shut,pin:d.pin,size:d.size,backdrop:d.backdrop,intent:d.intent,adoptedStyle:d.adoptedStyle,rest:own?.rest()??null,mine:own?.mine()??null,foreign:d.foreign};};
 const now=noctqShared.keep({aside:{kind:other.kind,text:other.text,...one(other),keeps:other.keeps,commons:other.keeps?other.commons:null},...one(mine),prompt:prompt.value,preset:wantedPreset,aspect:wantedAspect,allSteps,fineSteps,editSteps,sampling:noctqWays.now(),art,artPicked,artBefore,
  images:[...slots,...other.slots].filter(ownPhoto).length+(regionFile||regionWaits||other.region||other.regionWaits?1:0),negative:wantedNegative,avoid:wantedAvoid,places:noctqPlaces.now(),promptEnabled,lengths,writes,vary:varyWords.checked,defaults:DEFAULTS});
 try{localStorage.setItem(storage,JSON.stringify(now));}catch{}
 noctqShared.touched();
}
function load(){try{return JSON.parse(localStorage.getItem(storage))??{}}catch{return {}}}
const baseSize=()=>{const img=el('thumb1');return (slots[0]?.result??slots[0]?.hid)?.size??[img.naturalWidth,img.naturalHeight];};
function valid(f){return f&&f.size>0&&f.size<=limits.upload_mib*1024*1024&&['image/png','image/jpeg','image/webp'].includes(f.type);}
// result: a finished picture that was taken, with its true size. back: a picture that comes back with its sentence, as it was laid aside.
function setSlot(i,f,label,url,keepView=false,result=null,back=null){
 touchComposer();
 if(i===reportSlot||i===0&&reportSlot<0){el('styleAnswer').hidden=true;styleText='';}
 if(i===0){if(regionFile||regionWaits)clearRegion();backdrop='';awayBase=null;}
 const old=slots[i];
 if(old?.blob&&!studio?.box().slots.includes(old)&&!noctqApart.holds(old))URL.revokeObjectURL(old.url);
 slots[i]=back??(f||url?{file:f,url:url??URL.createObjectURL(f),label:label??f.name,blob:!url,result:result?.size?result:null}:null);
 draftBox?.arrived();const s=slots[i],n=i+1,box=el('drop'+n),img=el('thumb'+n),pick=el('pick'+n),role=['底圖','參考圖'][i];
 box.classList.toggle('has-file',!!s);img.hidden=!s;
 if(i===1)el('refGrid').toggleAttribute('data-two',!!s); // For the styles, as data-fit is.
 if(s)img.src=s.result?.thumb_url?s.result.thumb_url+'?w=640':s.url;else img.removeAttribute('src');
 el('name'+n).textContent=s?.label??'';
 el('rm'+n).hidden=!s;if(i===0&&(!s||f))takeOffLook();
 studio?.refreshReport();if(i===0&&!keepView)studio?.source();
 window.noctqSlotChanged?.(i);
 pick.title=(s?'更換':'加入')+role;pick.setAttribute('aria-label',pick.title+(s?'：'+s.label:''));
}
for(const i of [0,1])el('thumb'+(i+1)).addEventListener('load',()=>{
 const img=el('thumb'+(i+1)),w=img.naturalWidth,h=img.naturalHeight;
 if(!slots[i]?.file||w*h<=limits.megapixels*1e6)return;
 el('rm'+(i+1)).click();err('這張圖是 '+w+' × '+h+'，超過 '+(limits.megapixels*100).toLocaleString()+' 萬像素。請先縮小再加入。');
});
// A picture that is drawn again by itself makes way, so it does not count as busy.
const occupied=()=>!!data.active&&data.active!==data.redrawing;
const isBusy=()=>!!candidates||occupied()||!!data.analyzing||reading||assisting||Date.now()<busyAfter;
// Jobs that wait for their turn. The server starts them in this order.
const lineNow=()=>data.line??[];
const joinsLine=()=>!!candidates||occupied()||!!data.analyzing||lineNow().length>0;
// Words that are cut short: a tap or Enter shows all of them, and the next one puts them back. What somebody has marked stays marked.
function unfolds(words){
 const turn=()=>{if(!words.classList.toggle('open'))words.scrollTop=0;};
 words.classList.add('unfolds');words.tabIndex=0;words.onclick=()=>{if(getSelection().isCollapsed)turn();};
 words.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();turn();}};return words;
}
// What a mouse that rests on something is shown: its name. Never a sentence, and never all the words of somebody, which stand on the page or one press away. tests/page/titles.mjs looks after that.
const brief=(text,most=14)=>{let n=0;const all=[...String(text??'').replace(/\s+/g,' ').trim().replace(/[。；]+$/,'').replace(/[。；]/g,'，')],end=all.findIndex(c=>(n+=c>'\u2e80'?1:.5)>most);return end<0?all.join(''):all.slice(0,end-1).join('')+'…';};
// How large 放大精修 makes a picture, and how long that takes.
const refineTells=to=>to.join(' × ')+'，約 '+(PAGE.turboLora?'20 秒':'1 分鐘');
const shorten=(text,size)=>{const t=String(text??'').replace(/\s+/g,' ').trim();return t.length>size?t.slice(0,size)+'…':t;};
const linedUp=()=>{const ahead=lineNow().length-1+(occupied()?1:0);toast(ahead>0?'已加入排隊，前面還有 '+ahead+' 件。':'已加入排隊。');};
async function leaveLine(ids){
 const gone=data.jobs.filter(j=>ids.includes(j.id));
 try{
  const r=await fetch('/api/unqueue',{method:'POST',signal:AbortSignal.timeout(7000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({ids})});
  const answer=await r.json();if(!r.ok)throw Error(answer.error||'沒有取消。');
  const last=gone[0],sent=last&&sentWords.get(last.id),box=last&&studio.box(sent?.kind??purpose(last)),here=sent&&sent.slots.every((s,i)=>s===box.slots[i])&&sent.region===box.region;
  if(here&&!box.text.trim()&&giveBack(last.id,undefined,last)){toast(ids.length>1?'已取消 '+ids.length+' 件，最後一件的提示詞已放回。':'已取消，提示詞已放回輸入框。');}
  else if(last)showNotice('已取消 '+ids.length+' 件排隊。',redoLabel(last,'帶回最後一件的設定'),()=>redo(last));
 }catch(e){toastError('沒有取消排隊。'+reason(e,'請再試一次。'));}
 finally{listingTag=null;listingBody=null;void poll();}
}
// Everything that is made or waits, from the canvas and from the training page. Each one can be taken out by itself.
const queue=(()=>{
 const dialog=el('queueDialog'),list=el('queueList'),note=el('queueNote'),all=el('queueAll'),STEPS={describe:'寫描述',check:'檢查描述',cut:'去背',train:'訓練',try:'試畫'};
 let run=null,timer=0,turn=0,drawn='',said='',failed=false;
 const more=[]; // Functions of other parts of the page. Each gives rows as below: {id, title, sub, doing, src, word, act}. act takes it out.
 const post=async(path,body)=>{
  const r=await fetch(path,{method:'POST',signal:AbortSignal.timeout(7000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(body)});
  const out=await r.json().catch(()=>({}));if(!r.ok)throw Error(out.error||'沒有取消。');return out;
 };
 const training=what=>'/api/training/'+encodeURIComponent(run.name)+'/'+what;
 function rows(){
  const found=[],job=data.jobs.find(j=>j.id===data.active);
  if(job)found.push({id:'a'+job.id,doing:true,title:saysOf(job),sub:/^等待顯卡/.test(job.stage??'')?'畫圖，等顯示卡空下來':'畫圖，'+(doing(job).pen<0?'正在做':doing(job).says),word:data.stop?'停止':'',act:async()=>el('emergencyStop').click()});
  if(run)found.push({id:'r'+run.key,doing:true,src:run.file&&picture(run.file),title:run.file||run.name,sub:(run.stopping?'正在停止':STEPS[run.step]+'，正在做')+(run.total>1?'，'+run.done+' / '+run.total:'')+(run.file?'，畫風「'+run.name+'」':''),
   word:run.stopping?'':'停止',act:()=>post(training('stop'),{})});
  for(const x of run?.waits??[])found.push({id:'t'+run.key+x.place,src:picture(x.file),title:x.file,sub:(STEPS[x.step]??'工作')+'，畫風「'+run.name+'」',word:'取消',place:x.place,act:()=>post(training('unqueue'),{key:run.key,places:[x.place]})});
  for(const x of lineNow())found.push({id:'c'+x.id,title:waitsAs(x),sub:'畫圖'+(x.count>1?'，'+x.count+' 張':''),word:'取消',job:x.id,act:()=>post('/api/unqueue',{ids:[x.id]})});
  for(const w of hardware?.lease?.waiting??[])if(!w.mine||w.task==='chat')found.push({id:'w'+w.environment+w.task+w.seconds,title:w.task==='chat'?TASK_NAMES.chat:'「'+(w.environment||'其他')+'」環境的'+(TASK_NAMES[w.task]||'工作'),sub:'在別的地方排隊，請到那裡取消'});
  for(const extra of more)found.push(...extra());
  return found.sort((a,b)=>!!b.doing-!!a.doing);
 }
 const picture=file=>'/api/training/'+encodeURIComponent(run.name)+'/picture/'+encodeURIComponent(file);
 function draw(){
  if(!dialog.open)return;
  const found=rows(),waits=found.filter(x=>!x.doing),mine=waits.filter(x=>x.act);
  note.textContent=said||(waits.length?'排隊 '+waits.length+' 件。':'');note.className=failed?'error':'quiet';note.hidden=!note.textContent;el('queueNone').hidden=!note.hidden||!!found.length;
  all.hidden=mine.length<2;
  const next=JSON.stringify(found);if(next===drawn)return;drawn=next;
  const at=document.activeElement?.dataset?.row,open=new Set([...list.querySelectorAll('.unfolds.open')].map(x=>x.dataset.of));let n=0;
  list.replaceChildren(...found.map(x=>{
   const row=document.createElement('li'),words=document.createElement('div'),title=document.createElement('b'),sub=document.createElement('small');
   const mark=x.src?Object.assign(document.createElement('img'),{src:x.src,alt:''}):document.createElement('span');
   if(!x.doing)n++;if(!x.src)if(x.doing){const spin=document.createElement('i');spin.className='spin';mark.append(spin);}else mark.textContent=n;
   title.textContent=x.title;unfolds(title).dataset.of=x.id;title.classList.toggle('open',open.has(x.id));sub.textContent=x.sub;words.append(title,sub);row.append(mark,words);
   if(x.word){const b=document.createElement('button'),label=document.createElement('span');b.type='button';b.className='icon';b.dataset.row=x.id;
    label.className='visually-hidden';label.textContent=x.word;setIcon(b,x.word,x.word==='停止'?stopPath:'M6 6l12 12M18 6 6 18').append(label);
    b.setAttribute('aria-label',x.word+'：'+shorten(x.title,60));b.onclick=()=>void take(b,x.act);row.append(b);}
   return row;
  }));
  if(at!==undefined&&!list.contains(document.activeElement))([...list.querySelectorAll('button')].find(b=>b.dataset.row===at)??list.querySelector('button')??dialog.querySelector('.image-preview-close')).focus();
 }
 async function look(){
  clearTimeout(timer);const mine=++turn;
  try{const r=await fetch('/api/training',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(r.ok&&mine===turn){run=(await r.json()).run??null;}}catch{/* The next look may do better. */}
  if(mine!==turn)return;draw();if(dialog.open)timer=setTimeout(()=>void look(),2000);
 }
 async function take(button,act){
  button.disabled=true;said='';failed=false;
  try{await act();}catch(e){said='沒有取消。'+reason(e,'請再試一次。');failed=true;button.disabled=false;}
  listingTag=null;listingBody=null;await Promise.all([poll(),look()]);trainingLook();
 }
 all.onclick=()=>void take(all,async()=>{
  const waits=rows().filter(x=>!x.doing&&x.act),jobs=waits.filter(x=>x.job).map(x=>x.job),places=waits.filter(x=>x.place!==undefined).map(x=>x.place);
  const done=await Promise.allSettled([places.length&&post(training('unqueue'),{key:run.key,places}),jobs.length&&post('/api/unqueue',{ids:jobs}),...waits.filter(x=>!x.job&&x.place===undefined).map(x=>x.act())]);
  const bad=done.find(x=>x.status==='rejected');if(bad)throw bad.reason;
 }).then(()=>{all.disabled=false;});
 const open=()=>{said='';failed=false;drawn='';if(!dialog.open)dialog.showModal();draw();void look();};
 dialog.addEventListener('close',()=>{clearTimeout(timer);turn++;});
 el('lineOpen').onclick=open;el('trainLine').onclick=open;
 return {draw,join:rowsOf=>{more.push(rowsOf);}};
})();
// One line says how the next picture will be drawn, with the real values. Behind it are all the ways to change them.
const SHAPES=['16:9','4:3','3:2','1:1','2:3','3:4','9:16','phone'];
let shapesDrawn='';
// What stands at the end of a line. What is as usual is quiet.
function sayRow(node,said,usual){if(node.textContent!==said)node.textContent=said;node.classList.toggle('usual',usual);}
function nameSettings(){
 const news=usesText(),own=news&&ownNow(),many=String(countNow()||'?'),style=artNow(),wide=news?own?own.join(' × '):aspect.value==='own'?'自訂尺寸':aspect.value:size.value?'延伸到 '+size.value:'同原圖',usual=wantedPreset==='quality';
 const button=el('setOpen');button.title='怎麼畫';button.setAttribute('aria-label','怎麼畫：'+[wide,many+' 張',style?.name,!usual&&preset.selectedOptions[0]?.textContent,testSeed?.value?'種子 '+testSeed.value:''].filter(Boolean).join(' · '));
 button.classList.toggle('changed',!!style||!usual||many!=='1'||!!testSeed?.value||(news?aspect.value!=='16:9':!!size.value));
 const more=[backdropNow()&&(news?BACKDROPS[backdropNow()]:'去背'),testSeed?.value&&'固定種子'].filter(Boolean).join('、');sayRow(el('moreLabel'),more||'照平常',!more);
 // The shapes stand there as shapes. The two lists stay what holds the choice.
 const list=news?aspect:size,offers=[...list.options].map(o=>[o.value,o.disabled]),key=JSON.stringify([news,offers,list.disabled]);
 if(key!==shapesDrawn){
  shapesDrawn=key;const box=el('shapes'),order=x=>(n=>n<0?99:n)(['',...SHAPES].indexOf(x[0]));box.classList.toggle('nine',offers.length>8);
  box.replaceChildren(...offers.sort((a,b)=>order(a)-order(b)).map(([value,off])=>{
   const b=btn('',()=>{list.value=value;list.dispatchEvent(new Event('change'));},'shape'),mark=document.createElement('i'),[w,h]=/^\d+:\d+$/.test(value)?value.split(':').map(Number):value==='phone'?PHONE_SIZE.split('x').map(Number):value?[1,1]:[4,3],k=20/Math.max(w,h);
   mark.style.width=Math.round(w*k)+'px';mark.style.height=Math.round(h*k)+'px';if(value==='own'||!value)mark.style.borderStyle='dashed';
   b.dataset.shape=value;b.disabled=off||list.disabled;b.append(mark,value==='own'?'自訂':value==='phone'?'手機':value||'同原圖');b.setAttribute('aria-label',(news?'':'延伸到 ')+(value==='own'?'自訂尺寸':value==='phone'?'直拿的手機，'+PHONE_SIZE.replace('x',' × '):value?value+' '+(ASPECT_NAMES[value]??''):'和原圖一樣'));return b;
  }));
  box.hidden=!news&&list.disabled;el('shapeFixed').hidden=!box.hidden; // Eight grey buttons would not say why.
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
 const needStyle=intent==='style'&&!adoptedStyle,said=!!prompt.value.trim(),look=artNow(),unfilled=!!look?.problem,empty=!said&&!wordless()&&!unfilled,over=(noctqPaper.longest()??finalText().length)+artLength()>limits.prompt,offline=pollingError;
 submit.disabled=held||sending||restoring||needStyle||empty||unfilled||over||offline;
 submit.title=needStyle?'先分析底圖並採用風格':over?'文字超過 '+limits.prompt.toLocaleString()+' 字，請先縮短':offline?'工作台離線，正在重新連線':unfilled?look.problem:empty?'先描述想要的畫面':noctqPaper.picked()?.run?'寫完就畫（Ctrl+Enter）':joins?'加入排隊（Ctrl+Enter）':'Ctrl+Enter 送出';
 submit.setAttribute('aria-describedby',needStyle?'intentHint':over?'counter':'draftNote');
 const busy=assisting||reading||restoring||sending,why=!busy&&!offline&&(unfilled||needStyle||over);let does=assisting?'正在整理提示詞':reading?'正在分析圖片':restoring?'正在載入參考圖…':sending?'正在送出…':offline?'工作台離線，正在重連':unfilled?'先填畫風欄位':needStyle?'先採用風格':over?'文字超過上限':joins?'加入排隊':intent==='style'?'借風格生新圖':slots[0]?(regionFile?'開始局部改圖':backdropNow()?'開始去背':extendTo()&&!said&&!artAlone()?'開始延伸':look&&!said&&artAlone()?'開始改畫風':look&&!wearsArt()?'改圖並換畫風':'開始改'):'開始畫';
 if(!submit.disabled&&countNow()>1)does+=' · '+countNow()+' 張';
 // A sign says that it starts. Only a reason why it does not is written out, for no sign tells that.
 for(const b of [submit,el('wideGo')]){b.lastElementChild.textContent=does;b.classList.toggle('says',why);b.classList.toggle('busy',busy);b.setAttribute('aria-label',does);}
 // At the end of the settings on home. Without words there is nothing to send yet, so it only closes them.
 {const only=empty&&!(held||sending||restoring||needStyle||over||offline);el('setGo').textContent=only?'好':does;el('setOk').hidden=only;el('setGo').disabled=submit.disabled&&!only;}
 el('wideGo').disabled=submit.disabled;el('wideGo').title=submit.title;
 for(const b of document.querySelectorAll('button.direct')){b.disabled=sending||restoring||offline;const name=b.getAttribute('aria-label')||b.querySelector('strong')?.textContent||b.textContent;b.title=joins?name.replace(/（.*）$/,'')+'（排隊）':name;}
 writeLength.disabled=writeFew.disabled=writeMost.disabled=assisting;
 renderPromptHelp(isBusy()||sending||restoring);showPace();noctqPaper.draw();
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
 {const s=el('regionPanel').querySelector('summary');s.lastChild.textContent=regionFile?matchMedia(PHONE).matches?'局部 ✓':'局部 · 已選':'局部';s.classList.toggle('on',!!regionFile);}
 window.noctqSizeChanged?.();
 el('negativeBox').toggleAttribute('data-off',edit?!!backdropNow():!negativePrompt);renderNegative();noctqPlaces.draw();renderBackdrop();renderArt();prompt.required=!wordless();
 renderIntent();count();studio?.maskState();studio?.renderNext();setButton();visionControls();
}
function setIntent(value){
 touchComposer();intent=value;err();controls(true);count();save();
}
function renderIntent(){
 const style=intent==='style',refs=!!slots[0];
 el('intentEdit').checked=!style;el('intentStyle').checked=style;
 el('intentHint').hidden=!style;
 el('intentHint').textContent=adoptedStyle?'寫你想畫的新主體或場景。':slots[0]?'按上面的放大鏡（分析圖片），選「底圖風格」。讀完再按「採用英文風格」。':'先加入一張圖，用它的畫風。';
 el('adoptedStyle').hidden=!(style&&adoptedStyle);
 if(document.activeElement!==el('adoptedText'))el('adoptedText').value=adoptedStyle;
 el('adoptedCount').textContent=adoptedStyle.length.toLocaleString()+' 字';
 el('applyStyle').textContent=style?'採用英文風格':'加入英文提示詞';
 el('promptLabel').textContent=style?'新畫面':refs?'改圖指令':'提示詞';
 const kind=backdropNow();
 prompt.placeholder=kind==='tile'?'描述會重複的花樣，例如 日式海浪紋。':kind==='none'?(usesText()?'描述要畫的主體，背景會是透明的。':'留白就保留主體。也可以寫要留下什麼，例如 左邊的杯子。'):!usesText()&&artAlone()?'留白就只改畫風。也可以同時寫要改什麼，例如 外面改成下雪。':extendTo()?'留白就只補外面，原圖不重畫。也可以同時寫要改什麼。':style?'描述新主體、動作或場景。':refs?'寫要改哪裡、改成什麼；再說哪些部分保留。':'寫一句話就好';
 if(hasKeys.matches&&lastWords())prompt.placeholder+='　按鍵盤的 ↑ 放回上一句';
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
function clearRefs(keepView=false){
 previous=pin=null;setSlot(0,null,null,null,keepView);setSlot(1);
 el('file1').value=el('file2').value='';controls();
}
function addFile(i,f){
 if(!valid(f)){err('請選每張 20 MiB 以下的 PNG、JPG 或 WebP。');return}
 if(i===1&&!slots[0]){err('先放入底圖，再加參考圖。');return}
 err();epoch++;
 const fromHome=i===0&&studio.carry();
 if(i===0){previous=pin=null;if(regionFile){clearRegion();toast('已更換底圖，並移除舊選區。');}}
 setSlot(i,f);const aside=i===0?layAside():'';controls();save();
 if(fromHome)caret();
 if(aside)ownWay('改圖時維持這張圖原本的樣子，',aside);
}
// The base picture is in the switch above the words. What else belongs to it (a second picture, a part of it, its style) unfolds behind the plus, and stays in sight once it is used.
let refsOpen=false;
const refsUsed=()=>intent==='style'||ownPhoto(slots[0])||!!slots[1]||!!regionFile||!!regionWaits||pin===true||reading||!!slots[0]&&!!tied()&&!!studio?.current()&&previous?.id!==studio.current(); // the last: work that belongs to another picture than the one on the screen
function foldRefs(){
 const plus=el('addImage'),atHome=!!studio?.home(),off=atHome||!slots[0]&&intent!=='style';
 el('refGrid').classList.toggle('folded',!refsOpen&&!refsUsed());plus.hidden=!off&&refsUsed();plus.setAttribute('aria-pressed',String(!off&&refsOpen));
 plus.title=atHome?finger.matches?'加一張圖':'加一張圖，可貼上或拖進來':off?'加入底圖':'參考圖、只改一部分、分析';plus.setAttribute('aria-label',plus.title);
}
el('addImage').onclick=()=>{if(studio.home()||!slots[0]&&intent!=='style')return el('pick1').click();refsOpen=!refsOpen;foldRefs();};
for(let i=0;i<2;i++){
 const n=i+1,input=el('file'+n),box=el('drop'+n);
 el('pick'+n).onclick=()=>input.click();
 input.onchange=()=>{const f=input.files?.[0];if(f)addFile(i,f);input.value=''};
 el('rm'+n).onclick=()=>{epoch++;if(i===0)return studio.toNew(true);setSlot(1);controls();save();};
 for(const ev of ['dragenter','dragover'])box.addEventListener(ev,e=>{e.preventDefault();box.classList.add('drag')});
 box.addEventListener('dragleave',e=>{if(!box.contains(e.relatedTarget))box.classList.remove('drag')});
 box.addEventListener('drop',e=>{e.preventDefault();box.classList.remove('drag');const fs=e.dataTransfer.files;
   if(i===0&&fs.length===2){if(!valid(fs[0])||!valid(fs[1])){err('請選每張 20 MiB 以下的 PNG、JPG 或 WebP。');return}addFile(0,fs[0]);addFile(1,fs[1]);}
   else if(fs.length===1)addFile(i,fs[0]);else if(fs.length)err('一次最多兩張；參考圖欄只收一張。');
 });
}
window.addEventListener('dragover',e=>{if(e.dataTransfer?.types?.includes('Files'))e.preventDefault();});
window.addEventListener('drop',e=>{if(e.dataTransfer?.types?.includes('Files'))e.preventDefault();});
// What can be done with the picture in a slot. A press on it takes another one, as before.
for(let i=0;i<2;i++){const n=i+1,box=el('drop'+n),title=['底圖','參考圖'][i];noctqMenu.of(box,()=>slots[i]&&!el('thumb'+n).hidden?{label:title,at:el('pick'+n),groups:[[
 ['看大圖','M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5',()=>openImagePreview(data.jobs.find(j=>j.result?.url===slots[i].url)??{title,result:{url:slots[i].url}},el('pick'+n))],
 ['換一張','M4 8h13l-3-3M20 16H7l3 3',()=>el('pick'+n).click()],
],[['移除','M6 6l12 12M18 6 6 18',()=>el('rm'+n).click()]]]}:null);}
var desktopRoleText;
function effectiveEdit(){
 const text=noctqPlaces.sent(noctqPlan.words(prompt.value.trim()));return desktopRoleText?desktopRoleText(text):text;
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
const SPAN_ROUND={text:100,seconds:3},SWAP=35,PROOF_TIME=6;
// A new picture, a new look and an edit each keep their own length, as they keep their own switch. typedSpan: the two boxes stay open, also when they say what the list has.
// The owner wants at least 400 characters for a new picture. A page that was saved before that has no `defaults` and gets the new ones once.
const DEFAULTS=2;
let lengths={new:'400-600',look:'usual',edit:'usual'},typedSpan=false;
const lengthNow=()=>lengths[writeKind()];
const keepWords=el('keepWords'); // Off: the writer says the whole text anew, and only that is drawn.
try{keepWords.checked=localStorage.getItem('noctq.keepWords')==='1';}catch{}
keepWords.onchange=()=>{try{localStorage.setItem('noctq.keepWords',keepWords.checked?'1':'0')}catch{}setButton();planAhead();};
const withLength=body=>{const sent=keepWords.checked?{...body,own_words:true}:body;return lengthNow()==='usual'?sent:{...sent,detail:lengthNow()};};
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
 noctqHow.picks();el('writeMenu').classList.toggle('on',short&&(own||writing));el('writeNone').hidden=short;
}
function showLength(){
 const now=lengthNow(),span=spanOf(now),listed=[...writeLength.options].some(o=>o.value===now),own=!!span&&(typedSpan||!listed);
 writeLength.value=own?'own':now;el('writeSpan').hidden=!own;
 if(own)for(const [box,n] of [[writeFew,span[0]],[writeMost,span[1]]])if(document.activeElement!==box)box.value=n;
}
// Words that the writer or a finished picture put into the box. They are drawn as they are, also after small changes.
let written=null;
// wish: what counts as his own by now, when it is more than `from`. The other pictures of a batch are written from it, see request() in plan.js.
const wishNow=()=>noctqPlan.request(written.look?written.from:written.wish??written.from,written.text,prompt.value.trim()),lookWishes=()=>noctqPlan.wishes(written.look?written.wish:'',written.text,prompt.value.trim());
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
const wantsDetails=()=>canWrite()&&!reviewed()&&!noctqPaper.settled();
// A new picture and a new look get more words. An edit is sent as it was typed: the model knows the picture, and every sentence more can say something wrong about it.
// Each of the three keeps its own choice. An earlier job that is brought back has its own choice too, as long as its picture stays.
let writes={new:true,look:true,edit:false,avoid:true}, // avoid: the writer also deals with what an edit is to leave out.
 wroteAs=null;
const writeKind=()=>usesText()?'new':prompt.value.trim()&&!isLook()?'edit':'look';
const writesSet=()=>wroteAs?.kind===writeKind()&&wroteAs.file===slots[0]?.file?wroteAs.on:writes[writeKind()],writesNow=()=>noctqPaper.renews()||writesSet(); // renews: words in the card that are out of date are written anew, see paper.js. writesSet: what he chose, and that is what is kept.
const bringWrites=on=>{if(usesText())writes.new=on;else wroteAs={kind:writeKind(),file:slots[0].file,on};};
const writesDetails=()=>avoidsByWriting()||writesNow()&&wantsDetails();
// For the time that is shown before a word is typed: a new picture always gets words.
const willWrite=()=>writesDetails()||writesNow()&&usesText()&&!ownWeight();
el('writeDetails').onchange=()=>{const on=el('writeDetails').checked;if(avoidWaits()){writes.avoid=on;if(!on)writes.edit=false;}else writes[writeKind()]=on;if(on)noctqPaper.anew();else noctqPaper.alone();wroteAs=null;touchComposer();renderNegative();count();save();candidateNotice();window.noctqSizeChanged?.();planAhead();noctqPaper.draw();};
// Words of one's own that have the chosen length already are drawn as they are.
const WRITE_TIP=el('shortText').querySelector('.tip'),WRITE_TELLS=WRITE_TIP.getAttribute('aria-label').slice(TIP.length);
const longWords=()=>ownWeight()>limits.short*(slots[1]&&!usesText()?2:1),longEnough=()=>!!spanOf(lengthNow())&&longWords()&&finalText().trim().length>=spanOf(lengthNow())[0];
function refreshEdit(){
 const short=canWrite(),own=reviewed()||noctqPaper.settled(),long=longWords();
 if(el('shortText').hidden===short){el('shortText').hidden=!short;window.noctqSizeChanged?.();}
 el('writeDetails').closest('label').hidden=own&&!avoidWaits();
 const writing=avoidsByWriting()||writesNow();el('writeDetails').checked=own&&avoidWaits()?writes.avoid:writing; // What an edit is to leave out has nobody else who reads it.
 el('lengthPick').hidden=!own&&!writing;el('writerPick').hidden=el('lengthPick').hidden||writer.options.length<2;showLength();showWriting(short,own,writing);
 WRITE_TIP.setAttribute('aria-label',TIP+'這次勾起來：'+(long?(keepWords.checked?'你寫的內容不動，會在後面補上還沒寫到的細節再畫':'會整段重寫得更完整再畫'):usesText()?'先補上光線、構圖和材質再畫':finalText().trim()?'先看原圖，寫清楚要改什麼、保留什麼':'先看原圖，寫下每樣東西換成這種畫風的樣子')+'。\n'+WRITE_TELLS);
 el('shortTextNote').textContent=noctqPaper.settled()?'已經有寫好的字，在句子下面。':own?'會照現在的文字畫，可以先修改。':!writing?usesText()?'照原句畫':'照原句改':longEnough()?'已經有 '+finalText().trim().length.toLocaleString()+' 字，不用再補':aheadReady()&&aheadWrites()?'已經先寫好了':helper.value==='clip'?'由'+HELPERS.clip+' 寫':(slowHelper()?'由 '+HELPERS[helper.value]+' 寫，':'')+'約多 '+writingTime(lengthNow())+' 秒';taskSteps.changed(); // This page of the settings covers the line of the steps, so it says itself how long it takes.
 el('maskAdvice').hidden=!short||!regionFile||!!regionFile.pose;
}

function finalText(){return intent==='style'&&adoptedStyle?composePrompt(prompt.value,intent,adoptedStyle):effectiveEdit();}
// The details are written while the person still looks at the words, so that drawing starts at once. Nothing is drawn, and nothing changes in the box.
const aheadCheck=el('aheadCheck');let ahead={timer:0,plan:0,sent:'',ready:-1,count:0,text:'',texts:[],live:'',state:'',going:false}; // live: what is there of it while it is written. state: what the writer does until then
try{aheadCheck.checked=localStorage.getItem('noctq.ahead')!=='0'}catch{}
aheadCheck.onchange=()=>{try{localStorage.setItem('noctq.ahead',aheadCheck.checked?'1':'0')}catch{}planAhead();};
// A large model writes the words of all the pictures while it is there. Otherwise it would have to come back for the second one. The other one that ComfyUI has does not write ahead.
const aheadWrites=()=>helper.value!=='clip',aheadCount=()=>slowHelper()&&varyWords.checked&&varies()?countNow()||1:1;
const aheadReady=()=>ahead.ready===composerRevision&&ahead.count>=aheadCount();
// How the picture is drawn says nothing to the one who writes, so words that are ready stay.
const touchDrawing=()=>{const ready=ahead.ready===composerRevision;touchComposer();if(ready)ahead.ready=composerRevision;};
const dropAhead=()=>{clearTimeout(ahead.timer);return ++ahead.plan;};
// It waits as long as something else is going on. tries: how often the workbench may say no after that.
function planAhead(wait=1200,tries=6){
 const plan=dropAhead();
 if(!aheadCheck.checked||!usesText()||!aheadWrites()||!writesDetails()||artNow()?.gaps){ahead.going=false;ahead.live=ahead.state='';return;}
 ahead.timer=setTimeout(async()=>{
  const revision=composerRevision;let ready=false;
  if(document.hidden||sending||assisting||isBusy()||data.writing){planAhead(4000,tries);return;}
  try{
   const words=effectiveEdit(),count=aheadCount(),sent=JSON.stringify(withKeepWarm(withLength(withProof(withHelper({...await draftBody(words,false),expand:true,...(count>1?{count,vary:true}:{})}))),Number(keepWarm.value)));
   if(sent===ahead.sent&&aheadReady())return;
   ahead.going=true;ahead.live=ahead.state='';noctqPaper.draw();
   const r=await fetch('/api/write-ahead',{method:'POST',signal:patience(90000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({...JSON.parse(sent),live:true})});
   const told=r.ok?await noctqPaper.ahead(r,()=>plan===ahead.plan):{};ready=!!told.ready;if(ready){ahead.sent=sent;ahead.count=count;ahead.text=told.text??'';ahead.texts=told.texts??[];}
  }catch{return;}finally{if(plan===ahead.plan){ahead.going=false;ahead.live=ahead.state='';noctqPaper.draw();}} // It only saves time. The picture writes its own words then.
  if(revision!==composerRevision||plan!==ahead.plan)return;
  if(ready){ahead.ready=revision;refreshEdit();noctqPaper.draw();}else if(tries)planAhead(4000,tries-1);
 },wait);
}
function count(){
 window.noctqRefreshRoles?.();
 refreshEdit();
 if(artDrawn!==artUse().key)renderArt(); // The sentence names another style, or none any more.
 const n=finalText().length;
 const near=n>=limits.prompt*.8;
 const own=prompt.value.trim().length; // A style adds its own words. They only count where they fill the room.
 el('counter').textContent=(near?n.toLocaleString()+' / '+limits.prompt.toLocaleString():own.toLocaleString()+' 字')+(n>limits.prompt?' · 超過 '+(n-limits.prompt).toLocaleString()+' 字':'');
 el('counter').classList.toggle('over',n>limits.prompt);el('counter').classList.toggle('near',near);el('counter').hidden=!near&&own<60;fitWriting();
 const hint=el('editHint');
 const generic=!!slots[0]&&intent==='edit'&&/生成.+(?:類似|相似|同風格)|(?:similar|same style) (?:image|photo|picture)/i.test(prompt.value);
 hint.hidden=!generic;hint.textContent=generic?'想讓圖明顯改變？加一句「只把【目標】改成【結果】」；要換場景則選「學畫風」。':'';
}
prompt.onkeydown=e=>{
 if(e.key==='ArrowUp'&&!prompt.value&&!e.isComposing&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.shiftKey&&lastWords()){e.preventDefault();sayAgain(lastWords());return;}
};
// From the words and from every setting around them. What a field does with Enter alone stays as it is.
el('form').addEventListener('keydown',e=>{
 if(!(e.ctrlKey||e.metaKey)||e.key!=='Enter'||e.repeat||e.isComposing||submit.disabled)return;
 e.preventDefault();e.stopPropagation();openSet(false);el('form').requestSubmit(submit);
},true);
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
 setTip('stepsTip',...usesText()?['完整：姿勢、手和人數比較不會畫錯，一張約 40 秒。','加速：一張約 18 秒，適合先試構圖。','40 步：比完整慢約三成，細節處的雜訊可能較少。','放大精修固定用加速，成品一樣清楚。']:
  ['加速：改圖平常用它，最快，改動作也準。','完整：改顏色這類小地方時，比較不會動到別處。','40 步：和完整一樣，再慢約三成。']);
 if(preset.options.length!==offered().length)renderChoices();
 const chip=el('stepsChip'),kind=pickedSteps();chip.hidden=kind===usualSteps();chip.textContent=STEP_NAMES[kind]+' ×';
 for(const x of document.getElementsByName('steps')){x.checked=x.value===(turboNow()?'turbo':fineNow()?'fine':'all');if(x.value==='turbo')x.parentElement.hidden=!PAGE.turboLora;}
 // The fast model cannot avoid anything itself, only the writer can.
 el('stepsHint').textContent=!turboNow()||!usesText()||!ownNegative()?'':writesNow()?'用加速時，「不要出現」的東西由補寫避開。':'用加速時要打開補寫，才會避開「不要出現」的東西。';
 noctqWays.draw();
}
// The hint of it depends on the steps, so both are drawn together.
function setSteps(kind){touchDrawing();if(kind==='turbo'&&noctqWays.bold())noctqWays.usually(); // Whoever asks for the fast steps gets them.
 if(usesText()){allSteps=kind!=='turbo';fineSteps=kind==='fine';}else editSteps=kind;controls(true);save();planAhead();}
for(const x of document.getElementsByName('steps'))x.onchange=()=>setSteps(x.value);
el('stepsChip').onclick=()=>{setSteps(usualSteps());caret();};
function setBackdrop(value){noctqPlan.tap('backdrop');touchComposer();backdrop=value;if(value&&!usesText())size.value='';controls(true);save();planAhead();}
for(const x of document.getElementsByName('backdrop'))x.onchange=()=>setBackdrop(x.value);
el('backdropChip').onclick=()=>{setBackdrop('');caret();};
// BEGIN NOCTQ STYLE TEMPLATES
const styleTemplates=(()=>{
  'use strict';
  const pattern=()=>/\[([\p{Script=Han}A-Za-z_][\p{Script=Han}A-Za-z0-9_ ]{0,63})\]/gu;
  function textCheck(text){if(typeof text!=='string') throw new TypeError('範本內容必須是文字。');}
  function fields(text){
    textCheck(text);
    const seen=new Set(), result=[];
    for(const m of text.matchAll(pattern())){const name=m[1].trim();if(!seen.has(name)){seen.add(name);result.push(name);}}
    return result;
  }
  function render(text,values){
    textCheck(text);
    if(values===undefined||values===null) values={};
    if(typeof values!=='object'||Array.isArray(values)) throw new TypeError('欄位值格式錯誤。');
    const missing=fields(text).filter(k=>!Object.prototype.hasOwnProperty.call(values,k)||typeof values[k]!=='string'||!values[k].trim());
    if(missing.length) throw new Error('請填寫欄位：'+missing.join('、'));
    const output=text.replace(pattern(),(_match,name)=>values[name.trim()]);
    if(output.length>limits.prompt) throw new Error('套用後的文字不可超過 4000 字。');
    return output;
  }
  // A look as this page works with it, from its folder, from a file, or from what this browser kept before.
  function clean(item){
    if(typeof item?.name!=='string'||!item.name.trim()||typeof item.text!=='string'||!item.text.trim()) throw new Error('範本名稱與內容都必須填寫。');
    const loras=files(item);
    return {name:item.name.trim(),text:item.text,...(item.soft===true?{soft:true}:{}),...(loras.length?{loras,...(loras.some(x=>x.file===item.lora)?{lora:item.lora}:{})}:{})};
  }
  // The LoRA files of a look: {file,strength}, maybe the place it came from, and maybe words of its own together with their soft colouring.
  // A look from before there could be several holds the one itself.
  function files(item){
    const rows=Array.isArray(item.loras)?item.loras:typeof item.lora==='string'&&item.lora?[{file:item.lora,strength:item.strength,source:item.source}]:[],seen=new Set();
    return rows.flatMap(x=>{
      if(typeof x?.file!=='string'||!x.file||seen.has(x.file)) return [];
      seen.add(x.file);
      const strength=Number(x.strength??1),own=typeof x.text==='string'&&x.text.trim()&&x.text!==item.text;
      return [{file:x.file,strength:Number.isFinite(strength)?strength:1,...(own?{text:x.text,...(x.soft===true?{soft:true}:{})}:{}),...(typeof x.source==='string'&&x.source?{source:x.source}:{})}];
    });
  }
  // A look with one of its files, or with none for '': {text} and its ways. Without a file that is known it is the one in use.
  function drawn(item,file){
    const rows=item.loras??(item.lora?[{file:item.lora,strength:item.strength}]:[]),find=f=>rows.find(x=>x.file===f);
    const row=file===''?undefined:find(file)??find(item.lora),own=row?.text?row:item;
    return {text:own.text,...ways({soft:own.soft,lora:row?.file,strength:row?.strength})};
  }
  // What a look says besides its name and its words: soft colouring, and the LoRA file with its strength.
  function ways(item){
    const lora=typeof item?.lora==='string'&&item.lora,strength=Number(item?.strength??1);
    return {...(item?.soft===true?{soft:true}:{}),...(lora?{lora,strength:Number.isFinite(strength)?strength:1}:{})};
  }
  return Object.freeze({fields,render,clean,ways,drawn});
})();
// END NOCTQ STYLE TEMPLATES

// ---------- art style ----------
const lookWays=styleTemplates.ways,sameWays=(a,b)=>JSON.stringify(lookWays(a))===JSON.stringify(lookWays(b));
// The pictures of a look for one time stay in this browser. They are too large for the local storage.
const lookPictures=(()=>{
 let opened=null;
 const open=()=>opened??=new Promise((ok,bad)=>{
  const r=indexedDB.open('noctq.looks',1);
  r.onupgradeneeded=()=>r.result.createObjectStore('pictures');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);
 }).catch(e=>{opened=null;throw e;});
 const work=async(mode,job)=>{
  const t=(await open()).transaction('pictures',mode),request=job(t.objectStore('pictures'));
  return new Promise((ok,bad)=>{t.oncomplete=()=>ok(request.result);t.onabort=t.onerror=()=>bad(t.error);});
 };
 return {keys:()=>work('readonly',s=>s.getAllKeys()),read:async key=>await work('readonly',s=>s.get(key))??[],put:(key,files)=>work('readwrite',s=>files.length?s.put(files,key):s.delete(key))};
})();
// A picture is a file of this browser, or the address of one that is in the folder of a look.
const pictureURL=x=>typeof x==='string'?x:x?URL.createObjectURL(x):'';
async function pictureFile(x){
 if(typeof x!=='string')return x;
 const r=await fetch(x);if(!r.ok)throw Error('讀不到畫風的圖片。請打開「畫風」選單，再試一次。');
 return r.blob();
}
const LOOK_PICTURES=2; // the image model gets them as pic1 and pic2
// What stands for a look in the list: the preview that the person chose, else the first of its style pictures.
let onceFile,onceURL='';
function onceCover(){
 const file=art.once?.pictures?.[0];
 if(file!==onceFile){URL.revokeObjectURL(onceURL);onceFile=file;onceURL=pictureURL(file);}
 return onceURL||undefined;
}
const lookCover=key=>{const x=artEntry(key);return key==='once'?onceCover():x?.cover??x?.pictures?.[0]??(x===GAME_LOOK?'/static/style-game-3d.jpg':undefined);};
// A small JPEG of a loaded image or a bitmap, enough for a card.
function smallPicture(source){
 const w=source.naturalWidth??source.width,h=source.naturalHeight??source.height,k=Math.min(1,360/Math.min(w,h)),cv=document.createElement('canvas');
 cv.width=Math.round(w*k);cv.height=Math.round(h*k);cv.getContext('2d').drawImage(source,0,0,cv.width,cv.height);
 return new Promise((ok,bad)=>cv.toBlob(b=>b?ok(b):bad(Error('無法讀取這張圖。')),'image/jpeg',.86));
}
// A look of one's own that has no picture yet takes its first result as the preview.
async function firstCover(name,img){
 if(!ownNamed(name)||lookCover('m:'+name))return;
 try{
  const cover=await bytes(await smallPicture(img));
  await inTurn(async()=>{if(ownNamed(name)&&!lookCover('m:'+name))await keepLook('/save',{name,version:ownNamed(name).version,cover});});
 }catch{/* The next picture that is made with it is another chance. */}
}
let keptOnce;
// A look for one time lives in the draft. Its pictures wait beside it, so they are still there after a reload.
// It takes copies of those that belong to a look of one's own, because that one may change.
// An edit lays the look aside. It is still the one that they belong to.
const onceNow=()=>art.once?.pictures||art.once?.waits?art.once:artBefore?.art.once;
function keepOnce(){
 const once=onceNow(),now=once?.pictures;if(once?.waits||now===keptOnce)return;
 keptOnce=now;
 Promise.all((now??[]).map(pictureFile)).then(async files=>{
  if(keptOnce!==now)return;
  if(now)keptOnce=once.pictures=files;
  await lookPictures.put('once',files);renderArt();noctqShared.touched();
 }).catch(()=>{});
}
const artPictures=()=>(artUse().key==='once'?art.once:artEntry())?.pictures??[];
// One list: the looks that come with the workbench, and those that the person made.
const GAME_LOOK={name:'日系 3D 遊戲動畫',text:"A still frame from a stylized 3D animated game cinematic, clearly a fully modeled and path-traced 3D character, not a drawing. An original character: [角色身分]. Face: Japanese anime proportions built as a smooth 3D model: very large [眼睛顏色] eyes set wide with big irises and bright catchlights, very tiny pointed nose with almost no nostrils, small mouth with barely any lip definition, small pointed chin, youthful soft doll-like face, clean poreless skin, no freckles. Hair: [髮型與髮色], built from large solid tapered clumps like a sculpted game model, matte, very few fine strands. Skin: warm, smooth, subsurface scattering, visible light and shadow modeling. [表情]. [服裝與動作]. Soft overcast daylight, rim light, shallow depth of field, blurred [背景]. 16:9, medium close-up. Japanese game CG style, not Western cartoon style. No ink outlines, no drawn eyeliner strokes, no cel shading, no 2D illustration look, no photorealism, no text, no logos."};
const artMenu=el('artMenu'),artFields=el('artFields'),NO_ART=Object.freeze({key:'',values:{}});
let looks=[],ownLooks=[],art=NO_ART;
// The looks of one's own are folders on this computer. They come with the page, and it asks for them again when the menu opens.
const otherTabs='BroadcastChannel' in window?new BroadcastChannel('noctq.looks'):null;
const ownNamed=name=>ownLooks.find(x=>x.name===name),asOwn=x=>({...styleTemplates.clean(x),cover:x.cover??undefined,pictures:x.pictures,version:x.version});
// One that has not changed stays the same object, so an open window can tell what it began with.
// One that cannot be read is left out and named in the menu. Its folder stays as it is, and the others do not suffer from it.
let brokenLooks=[];
function takeLooks({styles,broken}){
 const read=[],lost=[...broken];
 for(const x of styles)try{read.push(ownLooks.find(y=>y.name===x.name&&y.version===x.version)??asOwn(x));}catch{lost.push(x.folder);}
 ownLooks=read;brokenLooks=lost;
}
async function askLooks(path='',body){
 const r=await fetch('/api/styles'+path,{cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(body)}:{})});
 const out=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(Error(out.error||'請再試一次。'),{changed:r.status===409});
 return out;
}
let looksWritten=0,looksLine=Promise.resolve();
async function readOwnLooks(){
 let written,list;do{written=looksWritten;list=await askLooks();}while(written!==looksWritten); // An answer from before the last write is an old one.
 takeLooks(list);renderArt();
}
if(otherTabs)otherTabs.onmessage=()=>void readOwnLooks().catch(()=>{});
try{takeLooks(JSON.parse(PAGE.looks));}catch{/* The menu asks for them again. */}
// One write after the other, so each of them knows the version that the one before it left.
const inTurn=work=>looksLine=looksLine.catch(()=>{}).then(work);
function lookWritten(){looksWritten++;otherTabs?.postMessage('');renderArt();}
// A look that this page wrote stays the same object too: a window that is open does not take the change for one of somebody else.
async function keepLook(path,body){
 const now=asOwn(await askLooks(path,body)),was=ownNamed(now.name);
 if(was){for(const key in was)delete was[key];Object.assign(was,now);}else ownLooks.push(now);
 lookWritten();return was??now;
}
// The folder that gets it may have another name, when a different one with this name is there. taken: names that it must not get.
const addLook=({cover,pictures,taken,...look})=>inTurn(()=>keepLook('/add',{...styleTemplates.clean(look),cover,pictures,taken}));
// was: the look that it replaces, as this page read it. Without one the name must be new.
const saveLook=(look,was)=>inTurn(()=>keepLook('/save',{...look,version:was?.version}));
// It gives the place in the trash folder, from where bringLook() takes it back.
const deleteLook=look=>inTurn(async()=>{const {trash}=await askLooks('/delete',{name:look.name,version:look.version});ownLooks=ownLooks.filter(x=>x.name!==look.name);lookWritten();return trash;});
const bringLook=trash=>inTurn(()=>keepLook('/back',{trash}));
// Whatever remembers a look by its name goes along with a new one.
const renameLook=(look,to)=>inTurn(async()=>{
 const old=look.name,now=asOwn(await askLooks('/save',{was:old,name:to,version:look.version})),key='m:'+old,next='m:'+now.name;
 for(const name in look)delete look[name];Object.assign(look,now);if(!ownLooks.includes(look))ownLooks=[...ownLooks.filter(x=>x.name!==old&&x.name!==now.name),look];
 for(const [place,from,into] of [[ART_USED,key,next],['noctq-style-pins-v154',old,now.name]])try{const kept=JSON.parse(localStorage.getItem(place));if(Array.isArray(kept))localStorage.setItem(place,JSON.stringify(kept.map(x=>x===from?into:x)));}catch{}
 artOrder=artOrder.map(x=>x===key?next:x);if(artBefore?.art.key===key)artBefore={art:{...artBefore.art,key:next}};if(art.key===key){art={...art,key:next};save();}
 lookWritten();return look;
});
// A change that fits every version of the look, such as another file in use. When somebody else wrote it meanwhile, theirs gets the change.
const changeLook=(name,change)=>inTurn(async()=>{
 for(let again=false;;again=true){
  const look=ownNamed(name);if(!look)throw Error('找不到畫風「'+name+'」，可能已經刪除。');
  try{return await keepLook('/save',{...styleTemplates.clean(change(look)),version:look.version});}
  catch(e){if(again||!e.changed)throw e;await readOwnLooks();}
 }
});
// Before the looks had folders, this browser kept them. They go there once, one after the other, and stay here as they were. Nothing reads them after that.
// What has arrived is noted word for word, with its name there: a move that broke off goes on, and a look that is deleted later does not come back.
const moveLooks=(()=>{
 const MOVED='noctq.styleTemplates.moved',PINS='noctq-style-pins-v154',id=JSON.stringify,left=[],bare=new Set();let why='';
 const read=key=>{try{return JSON.parse(localStorage.getItem(key));}catch{return null;}},list=key=>{const v=read(key);return Array.isArray(v)?v:[];};
 const all=list('noctq.styleTemplates.v1'),moved=()=>Object(read(MOVED)),waiting=()=>{const names=moved();return all.filter(x=>!(id(x) in names));},mine=waiting(); // Before the draft is read, which another tab may be changing right now.
 // Another browser may have brought a different one with this name. The draft and the pins of this one mean its own.
 const follow=(old,name)=>{if(name&&name!==old.name&&art.key==='m:'+old.name)setArt({...art,key:'m:'+name});};
 return async()=>{
  if(!mine.length)return;
  await navigator.locks.request('noctq.looks',async()=>{ // Two tabs may open at once.
   for(const old of waiting())try{
    const look=styleTemplates.clean(old),sent=file=>bytes(file).catch(()=>{bare.add(look.name);});
    const [covers,pictures]=await Promise.all(['c:m:','m:'].map(key=>lookPictures.read(key+look.name)));
    const cover=covers[0]&&await sent(covers[0]),shown=(await Promise.all(pictures.map(sent))).filter(Boolean);
    const {name}=await addLook({...look,cover,pictures:shown,taken:all.filter(x=>x!==old).map(x=>x?.name)});
    follow(old,name);
    localStorage.setItem(PINS,id(list(PINS).map(x=>x===look.name?name:x)));localStorage.setItem(MOVED,id({...moved(),[id(old)]:name}));
   }catch(e){left.push(old?.name);why=reason(e,'');}
  });
  await readOwnLooks().catch(()=>{});
  for(const old of mine)follow(old,moved()[id(old)]);
  controls(true);
  if(left.length)toastError('自訂畫風「'+left.join('」、「')+'」還沒有搬到這台電腦的資料夾。它們還在這個瀏覽器裡，重新整理頁面會再搬一次。'+why);
  else if(bare.size)toastError('自訂畫風「'+[...bare].join('」、「')+'」有圖片讀不出來，沒有搬到資料夾。請打開它，再加一次圖片。');
 };
})();
const looksReady=lookPictures.read('once').catch(()=>[]).then(files=>{
 const once=onceNow();if(once?.waits&&!once.names){once.pictures=keptOnce=files;delete once.waits;}
 renderArt();noctqShared.touched();return moveLooks();
}).catch(()=>{});
// The LoRA files that the workbench can draw with: {file,name,text,bytes}. A training names its files <its name>-v<number>-<steps>.
let trainedFiles=[],trainedRead=false;
const trials=new Map();
async function readTrained(){
 try{const r=await fetch('/api/trained-styles',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(r.ok){trainedFiles=await r.json();trainedRead=true;trials.clear();return true;}}
 catch{/* The list stays as it is. */}
}
void readTrained();
const wordsOf=file=>trainedFiles.find(x=>x.file===file)?.text??'';
const madeBy=file=>{const m=/^(.+)-v(\d+)-(\d+)\.safetensors$/.exec(file);return m&&{name:m[1],version:Number(m[2]),steps:Number(m[3])};};
const loraName=(file,look='')=>{const m=madeBy(file);return m?(m.name===look?'':m.name+' ')+'第 '+m.version+' 版 · '+m.steps+' 步':file.replace(/\.safetensors$/,'');};
const loraLost=file=>trainedRead&&!trainedFiles.some(x=>x.file===file);
const loraLabel=(file,look)=>loraName(file,look)+(loraLost(file)?'（找不到檔案）':'');
// The newest training first, and in each the fewest steps first.
const inOrder=files=>files.map(file=>[file,madeBy(file)]).sort(([,a],[,b])=>!a-!b||a&&(b.version-a.version||a.name.localeCompare(b.name)||a.steps-b.steps)||0).map(x=>x[0]);
// What a file draws, to see before it is chosen: the first scenes that every result of its training drew, or else the last pictures that were made with it.
async function samplesOf(file){
 const made=madeBy(file);
 if(made&&!trials.has(made.name))trials.set(made.name,fetch('/api/training/'+encodeURIComponent(made.name),{cache:'no-store',signal:AbortSignal.timeout(8000)}).then(r=>r.ok?r.json():null).catch(()=>null));
 const drawn=(made&&(await trials.get(made.name))?.results.find(r=>r.file===file)?.pictures.filter(Boolean)||[]).map(f=>'/api/training/'+encodeURIComponent(made.name)+'/picture/'+encodeURIComponent(f)+'?of=trial');
 return (drawn.length?drawn:data.jobs.filter(j=>j.status==='done'&&j.options?.style?.lora===file).map(j=>'/api/thumb/'+j.id)).slice(0,2);
}
// Pointing at a file shows that, and the words it is drawn with.
const samples=new WeakMap();
function sample(label,file,look){
 label.classList.add('sample');
 samples.set(label,{pictures:()=>samplesOf(file),words:()=>{
  if(loraLost(file))return '找不到這個檔案。請再匯入一次，或從路徑讀入。';
  const row=look.loras?.find(x=>x.file===file),said=row?.text??(row?look.text:wordsOf(file)||look.text)??'';
  return [said.length>90?said.slice(0,90)+'…':said,row&&row.strength!==1?'強度 '+row.strength:''].filter(Boolean).join('\n');
 }});
 return label;
}
// What a look can be drawn with: its own files, and the other results of the same training.
function loraOffers(look){
 const own=(look.loras??[]).map(x=>x.file),names=new Set([look.name,...own.map(f=>madeBy(f)?.name).filter(Boolean)]);
 return inOrder([...new Set([...own,...trainedFiles.map(x=>x.file).filter(f=>names.has(madeBy(f)?.name??''))])]);
}
// The look with this file in use. A file that was trained here brings its own words. They stay beside the words of the look, which the person may have written.
function withLora(look,file,{words='',source='',strength=1}={}){
 const rows=look.loras??[],had=rows.find(x=>x.file===file),first=!!words&&!look.text?.trim();
 const row={file,strength,...(words&&!first&&words!==look.text?{text:words,soft:true}:{}),...(source?{source}:{})};
 return {...look,...(first?{text:words,soft:true}:{}),loras:had?rows.map(x=>x===had&&source?{...x,source}:x):[...rows,row],lora:file};
}
// A result becomes a look of one's own: in the look that has others of the same training, in the one with this name, or as a new one.
async function addTrained(title,words,file){
 await readOwnLooks();
 const name=[GAME_LOOK,...looks].some(x=>x.name===title)?title+'（訓練）':title;
 const had=ownLooks.find(x=>x.loras?.some(l=>madeBy(l.file)?.name===title))??ownNamed(name),join=look=>withLora(look,file,{words});
 return (await (had?changeLook(had.name,join):addLook(join({name,text:''})))).name;
}
// A borrowed style is a style already.
const artAllowed=()=>intent!=='style';
// The style that a word of the sentence names, or the chosen one.
const artUse=()=>{const key=noctqPlan.now('style');return key&&key!==art.key?{key,values:{}}:art;};
function artEntry(key=artUse().key){
 if(key==='once')return art.once??null;
 return looks.find(x=>'s:'+x.id===key)??[GAME_LOOK,...ownLooks].find(x=>'m:'+x.name===key)??null;
}
const artAs=(entry=artEntry())=>{const as=entry&&styleTemplates.drawn(entry,artUse().lora),own=artUse().strength;return as?.lora&&own!==undefined?{...as,strength:own}:as;}; // art.strength: for this draft only, as a diagnosis proposes it.
const artKeys=()=>artUse().key==='once'?[]:styleTemplates.fields(artAs()?.text??'');
// {name,text} and its ways, or {name,problem} while it cannot be sent.
function artNow(){
 const entry=artAllowed()?artEntry():null;if(!entry)return null;
 const as=artAs(entry);
 if(artUse().key==='once')return {name:entry.name,...as};
 // A gap that nobody filled is filled when the picture is drawn, so it holds nothing up.
 const values=artUse().values,gaps=styleTemplates.fields(as.text).filter(k=>!values[k]?.trim());
 try{return {name:entry.name,...as,text:styleTemplates.render(as.text,{...values,...Object.fromEntries(gaps.map(k=>[k,'['+k+']']))}),...(gaps.length?{gaps}:{})};}
 catch(e){return {name:entry.name,problem:e.message};}
}
// The style that a picture was drawn in. Edits without one of their own keep the style of the picture they began with.
const lookOf=j=>j?.options?.style??j?.options?.wears??null;
// The base picture is in the chosen style already, so an edit keeps it and does not redraw the rest. art.anew: chosen once more, to have it redrawn.
function wearsArt(){
 const now=usesText()?null:artNow(),own=slots[0]?.look;
 return !!now?.text&&!!own&&!art.anew&&(now.text===own.text||now.name===own.name&&!artKeys().length);
}
const sameFile=()=>(artNow()?.lora??'')===(slots[0]?.look?.lora??'');
// What a style without words was sent for last. A second click must not repeat it.
let restyled=null;
// An edit needs only the style, when that is a new one for the picture. A new picture needs words, unless the person's own template holds them.
const artAlone=()=>!!artNow()?.text&&(usesText()?!artUse().key.startsWith('s:'):!(wearsArt()&&sameFile())&&!(restyled?.slot===slots[0]&&restyled.art===art));
const artLength=()=>artNow()?.text?.length??0;
// artPicked: the person chose it and it was not used yet, so no picture changes it. artBefore: what new pictures go on with when the base picture leaves.
let artPicked=false,artBefore=null;
// The looks that were chosen last, in this browser. The menu puts them first, and it changes the order only while it is closed.
const ART_USED='noctq.artUsed',artUsed=()=>{try{const kept=JSON.parse(localStorage.getItem(ART_USED));return Array.isArray(kept)?kept:[];}catch{return [];}};
let artOrder=artUsed();
const byUse=(list,key)=>{const at=x=>(n=>n<0?Infinity:n)(artOrder.indexOf(key(x)));return list.map((x,i)=>[x,at(x),i]).sort((a,b)=>a[1]===b[1]?a[2]-b[2]:a[1]-b[1]).map(x=>x[0]);};
function setArt(next){
 if(next.key&&next.key!=='once')try{localStorage.setItem(ART_USED,JSON.stringify([next.key,...artUsed().filter(k=>k!==next.key)].slice(0,40)));}catch{}
 noctqPlan.tap('style');touchComposer();art=next;artPicked=true;draftBox?.chose();controls(true);save();planAhead();}
// A base picture that has no style keeps the look it has. What was chosen for new pictures waits until it leaves. Gives the name of what waits.
function layAside(){
 if(artPicked||!art.key)return '';
 const name=artBefore?'':artEntry()?.name??'';artBefore??={art};art={...NO_ART};return name;
}
const ownWay=(text,name)=>toast(text+'畫風「'+name+'」先收起來。',()=>{if(artBefore)setArt({...artBefore.art});},'套用畫風');
// The style of this base picture.
function wearLook(j){
 if(artPicked)return '';
 const look=lookOf(j);
 if(!look)return layAside();
 const own=artFrom(look),entry=own.key==='once'&&[GAME_LOOK,...ownLooks].find(x=>x.name===look.name&&!styleTemplates.fields(x.text).length);
 artBefore??={art};art=entry?{key:'m:'+entry.name,values:{}}:own;return '';
}
function takeOffLook(){if(artBefore&&!artPicked)art=artBefore.art;artBefore=null;}
// Which file of the look the next pictures are drawn with. The look keeps the choice.
function chooseLora(file){
 const {key,values}=art,name=key.slice(2),i=ownLooks.findIndex(x=>'m:'+x.name===key);if(i<0)return;
 const change=look=>file?withLora(look,file,{words:wordsOf(file)}):{...look,lora:''};
 ownLooks[i]=change(ownLooks[i]);setArt({key,values}); // It counts at once. The folder follows.
 changeLook(name,change).catch(e=>toastError('這個選擇沒有存下來。'+reason(e,'請再選一次。')));
}
el('artLora').onchange=e=>chooseLora(e.target.value);
// Escape closes the list first, and the menu around it stays.
el('artLora').onkeydown=e=>{if(e.key==='Escape'&&e.target.localName==='option')e.stopPropagation();};
// art.lora: a file other than the one in use, for this draft only, as when the settings of a picture come back.
// pictures: what the job sent along with the style, or null when it could not send any.
function artFrom(style,pictures=null){
 if(!style?.name||!style.text)return NO_ART;
 const drawnBy=x=>[x.lora??'','',...(x.loras??[]).map(l=>l.file)].find(file=>{const as=styleTemplates.drawn(x,file);return as.text===style.text&&sameWays(as,style);});
 for(const [key,x] of [...looks.map(x=>['s:'+x.id,x]),...ownLooks.map(x=>['m:'+x.name,x])]){
  const file=x.name===style.name&&(!pictures||(x.pictures?.length??0)===pictures.length)?drawnBy(x):undefined;
  if(file!==undefined)return {key,values:{},...(file!==(x.lora??'')?{lora:file}:{})};
 }
 return {key:'once',values:{},once:{name:style.name,text:style.text,...lookWays(style),...(pictures?.length?{pictures}:{})}};
}
function savedArt(v){
 if(!v||typeof v.key!=='string'||!v.key)return NO_ART;
 const values=Object.fromEntries(Object.entries(v.values??{}).filter(x=>typeof x[1]==='string'));
 const once=typeof v.once?.name==='string'&&typeof v.once?.text==='string'?{name:v.once.name,text:v.once.text,...lookWays(v.once),...(v.once.pictures?.length||v.once.waits?{waits:true}:{})}:null;
 return v.key==='once'&&!once?NO_ART:{key:v.key,values,...(v.anew===true?{anew:true}:{}),...(once?{once}:{}),...(typeof v.lora==='string'?{lora:v.lora}:{}),...(Number.isFinite(v.strength)?{strength:v.strength}:{})};
}
function lookItem(key,name,picture){
 const label=document.createElement('label'),radio=document.createElement('input'),shown=document.createElement('span'),said=document.createElement('span');
 label.className='look';radio.type='radio';radio.name='art-look';radio.value=key;shown.className='look-picture';said.textContent=name;shown.setAttribute('aria-hidden','true');
 shown.textContent=key?[...name][0]:'';
 if(picture){const img=document.createElement('img');img.alt='';img.loading='lazy';img.onerror=()=>img.remove();img.src=picture;shown.append(img);}
 radio.onchange=()=>setArt(key==='once'?art:key?{key,values:art.values}:{...NO_ART});
 // A mouse click is a decision, unless the look still has fields to fill or files to choose from. The arrow keys only walk through the list.
 label.onclick=e=>{if(e.detail&&e.target===radio&&key&&key===art.key&&!usesText())setArt({...art,anew:true});if(e.detail&&e.target===radio&&key!==artUse().key)radio.onchange(); // The browser tells of the change only after this, and what follows asks for the new one.
  if(e.detail&&e.target===radio)queueMicrotask(()=>{const entry=artEntry(),atHome=studio.home();if(!artKeys().length&&!(ownLooks.includes(entry)&&(atHome||loraOffers(entry).length>1))){artMenu.open=false;if(!atHome)caret();}});};
 radio.onclick=e=>{if(!e.detail)e.stopPropagation();};
 label.append(radio,shown,said);return noctqMenu.of(label,()=>lookMenu(key));
}
let editLook=()=>{}; // see the window of styles
// ---- what can be done with a look, on its tile and at the dots of the one that is chosen. See menu.js.
const LOOK_SIGNS={use:'M5 12.500l4.500 4.500L19 7.500',none:'M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 1 0 0-17M6 6l12 12',edit:'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',name:'M4 7V5h16v2M12 5v14M9 19h6',copy:'M9 9h11v11H9zM15 9V4H4v11h5',out:'M12 15V3m-5 5 5-5 5 5M5 16v4h14v-4',drop:'M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5',own:'M12 5v14M5 12h14'};
function wearNow(key){
 if(key===art.key){if(!usesText())setArt({...art,anew:true});}else setArt({key,values:art.values});
 const atHome=studio.home();if(!artKeys().length){artMenu.open=false;if(!atHome)caret();}
}
const lookTry=(work,failed)=>work().catch(e=>{if(e.changed)void readOwnLooks().catch(()=>{});toastError(failed+reason(e,'請再試一次。'));});
const nameLook=look=>noctqMenu.name({title:'改畫風的名稱',name:look.name,save:async to=>{
 if([GAME_LOOK,...looks,...ownLooks].some(x=>x!==look&&x.name===to))return '已經有同名的畫風，請換一個名稱。';
 try{const was=look.name;await renameLook(look,to);toast('已改名為「'+to+'」',()=>lookTry(()=>renameLook(look,was),'沒有改回來。'));}
 catch(e){if(e.changed)void readOwnLooks().catch(()=>{});return '沒有改名。'+reason(e,'請再試一次。');}
}});
const copyLook=look=>lookTry(async()=>{
 const [cover,...pictures]=await Promise.all([look.cover,...look.pictures??[]].map(x=>x&&bytes(x)));
 const made=await addLook({...look,cover,pictures,taken:[GAME_LOOK,...looks,...ownLooks].map(x=>x.name)});
 toast('已複製成「'+made.name+'」',()=>nameLook(made),'改名');
},'沒有複製。');
const dropLook=look=>lookTry(async()=>{
 const worn=art,{name}=look,trash=await deleteLook(look),off=worn.key==='m:'+name;if(off)setArt(NO_ART);const left=art;
 toast('已移除畫風「'+name+'」',()=>lookTry(async()=>{const back=await bringLook(trash);if(off&&art===left)setArt({...worn,key:'m:'+back.name});toast('已復原「'+back.name+'」。');},'沒有復原。'));
},'沒有移除。');
// A window takes the place of the menu of styles, and the focus comes back to that menu.
const fromArts=open=>()=>{if(artMenu.open){artMenu.open=false;artMenu.back=true;}open();};
function lookMenu(key){
 // The chosen one is not offered once more, unless the picture that is changed is in it already: then it is redrawn.
 const look=artEntry(key),mine=ownLooks.includes(look),use=(key!==art.key||wearsArt())&&['用這個畫風',LOOK_SIGNS.use,()=>wearNow(key)];
 if(!look||key==='once')return null;
 return {label:'畫風「'+look.name+'」',groups:mine?[[use],[
  ['編輯',LOOK_SIGNS.edit,fromArts(()=>editLook(key))],['改名',LOOK_SIGNS.name,()=>nameLook(look)],
  ['複製一份',LOOK_SIGNS.copy,()=>void copyLook(look)],['匯出',LOOK_SIGNS.out,fromArts(()=>void openPack(look))],
 ],[['移除',LOOK_SIGNS.drop,()=>void dropLook(look)]]]:[[use,['用它做一個自己的',LOOK_SIGNS.own,fromArts(()=>editLook(key))]]]};
}
noctqMenu.dots(el('artMore'),()=>lookMenu(artUse().key));
// The style in use, where the box and its settings show it: first the way to use none, and then what its tile offers. While none is in use there is no menu, and a press opens the list.
function wornMenu(){
 const worn=artNow();if(!worn)return null;
 const {label,groups:[[use,...more],...rest]}=lookMenu(artUse().key)??{label:'畫風「'+worn.name+'」',groups:[[]]};
 return {label,groups:[[['不套用畫風',LOOK_SIGNS.none,()=>setArt({...NO_ART})],wearsArt()&&use,...more],...rest]};
}
for(const sign of [el('homeArt'),artMenu.querySelector('summary')])noctqMenu.of(sign,wornMenu);
let artListed='',artShownFields='',artShownLoras='',artDrawn='';
function renderArt(){
 artDrawn=artUse().key;
 const entry=artEntry(),now=artNow(),own=[GAME_LOOK,...ownLooks],shown=artPictures().length,listed=JSON.stringify([artOrder,looks.map(x=>x.id),own.map(x=>[x.name,lookCover('m:'+x.name)]),art.once&&[art.once.name,lookCover('once')]]);
 artMenu.hidden=!artAllowed()||!looks.length&&optionsState==='done'&&!own.length;artMenu.classList.toggle('on',!!now);
 nameEnds(el('artLabel'),now?.name??'不套用');el('artLabel').classList.toggle('usual',!now);artMenu.querySelector('summary').title=now?'畫風：'+brief(now.name,11):'畫風';
 if(artListed!==listed){
  artListed=listed;
  el('artLooks').replaceChildren(...byUse(looks,x=>'s:'+x.id).map(x=>lookItem('s:'+x.id,x.name,'/static/style-'+x.id+'.jpg')));
  el('artOwn').replaceChildren(lookItem('','不套用'),...(art.once?[lookItem('once',art.once.name,lookCover('once'))]:[]),...byUse(own,x=>'m:'+x.name).map(x=>lookItem('m:'+x.name,x.name,lookCover('m:'+x.name))));
  el('artNames').replaceChildren(...looks.map(x=>new Option(x.name,x.name)));
 }
 el('artBroken').hidden=!brokenLooks.length;
 el('artBroken').textContent=brokenLooks.length?'讀不出來的畫風：「'+brokenLooks.join('」、「')+'」。資料夾還在資料目錄的 styles 裡，沒有動過。請修好裡面的 畫風.json，或把資料夾移走，再打開一次選單。':'';
 for(const x of document.getElementsByName('art-look'))x.checked=x.value===(entry?artUse().key:'');
 // A look of one's own can be changed right here, and drawn with another of its files or with none.
 const mine=!!entry&&ownLooks.includes(entry),files=mine?loraOffers(entry):[],loras=JSON.stringify([files.length&&entry,files.map(f=>loraLabel(f,entry.name))]),list=el('artLora');
 el('artOwnRow').hidden=!mine;el('artLoraPick').hidden=!files.length;
 if(mine){nameEnds(el('artOwnName'),entry.name);el('artMore').setAttribute('aria-label','「'+entry.name+'」的選單');}
 if(artShownLoras!==loras){artShownLoras=loras;list.replaceChildren(...(files.length?[...files,'']:[]).map(file=>{
  const o=new Option(file?loraLabel(file,entry.name):'不使用',file);return file?sample(o,file,entry):o;
 }));}
 if(files.length){const file=artAs(entry).lora??'';list.value=file;if(file)samples.set(list,samples.get(list.selectedOptions[0]));else samples.delete(list);}
 const keys=entry?artKeys():[],shape=JSON.stringify([artUse().key,keys]);
 if(artShownFields!==shape){
  artShownFields=shape;
  artFields.replaceChildren(...keys.map(key=>{const label=document.createElement('label'),input=styleField(key,artUse().values[key]);label.textContent=key;input.oninput=()=>setArt({...artUse(),values:{...artUse().values,[key]:input.value}});label.append(input);return label;}));
 }else for(const input of artFields.querySelectorAll('input'))if(document.activeElement!==input)input.value=artUse().values[input.dataset.key]??'';
 artFields.hidden=!keys.length;
 noctqHome.dress();
 el('artNote').textContent=now?.problem??(!now?usesText()?'選一種畫風，提示詞照平常寫就好。':'改圖時維持這張圖原本的樣子。選一種畫風，整張圖就會重新畫成它。':(artUse().key==='once'?'這個畫風沒有儲存，只用這一次。':'')+(now.gaps?'空格會照你的句子自己補：'+now.gaps.join('、')+'。也可以先填。':'')+(usesText()?(shown?backdropNow()?'透明背景和無縫圖樣只用畫風的文字。':'會附上 '+shown+' 張參考圖。':'')+(artAlone()?'可以不寫提示詞。':''):(regionFile?'只重畫選區，選區外不變。':wearsArt()?'這張圖已經是這個畫風，改圖時會維持。要整張重畫，再點一次它。':'整張圖會重新畫成這個畫風。')+(artAlone()?'可以不寫提示詞。':'')+(shown?'改圖只用畫風的文字，不附參考圖。':'')));
}
// One input of a template. The field 畫風 offers the names of the list.
function styleField(key,value=''){
 const input=document.createElement('input');input.type='text';input.autocomplete='off';input.dataset.key=key;input.value=value;
 if(key==='畫風'||key==='風格')input.setAttribute('list','artNames');
 return input;
}
// ComfyUI may still be starting, so the open menu asks until there is an answer.
let menuTurn=0;
artMenu.addEventListener('toggle',async()=>{
 const turn=++menuTurn;if(!artMenu.open)return;
 artOrder=artUsed();renderArt();artMenu.querySelector('.sheet').scrollTop=el('artFields').scrollTop=0;void readOwnLooks().catch(()=>{});
 while(artMenu.open&&turn===menuTurn){const read=await readTrained();renderArt();if(read)return;await new Promise(ok=>setTimeout(ok,2000));}
});
// A picture that has this shape already cannot grow to it.
el('thumb1').addEventListener('load',()=>{
 if(slots[0]?.waits)return;
 for(const o of size.options)o.disabled=!!o.value&&!!presets[preset.value]?.edit_side&&!extendSize(presets[preset.value],...baseSize(),o.value);
 if(size.selectedOptions[0]?.disabled){size.value='';controls(true);}
});
const examples=el('exampleMenu');
const pops=[...document.querySelectorAll('details.pop')];
document.addEventListener('close',()=>{for(const p of pops)if(p.back){p.back=false;if(document.activeElement===document.body||!document.activeElement?.checkVisibility())p.querySelector('summary').focus({preventScroll:true});}},true);
document.addEventListener('pointerdown',e=>{if(!document.querySelector('dialog[open]'))for(const p of pops)if(p.open&&!p.contains(e.target))p.open=false;});
for(const p of pops){
 p.addEventListener('toggle',()=>{if(p.open)for(const other of pops)if(other!==p&&!other.contains(p))other.open=false;});
 // A menu gives way to the dialog it opened, and gets the focus back afterwards.
 p.addEventListener('click',e=>{if(e.target.closest('[aria-haspopup=dialog]')){p.open=false;p.back=true;}});
 p.addEventListener('keydown',e=>{if(e.key==='Escape'&&p.open&&!e.defaultPrevented){e.preventDefault();p.open=false;p.querySelector('summary').focus();}});
}
// The bubble of an i, and of a file that can be seen before it is chosen. It opens under the mouse, with the keyboard and on a tap, and it lies above menus and dialogs.
{
 const bubble=document.createElement('div');bubble.id='tipBubble';bubble.popover='manual';bubble.setAttribute('aria-hidden','true');
 let shown=null,leaving;
 const at=e=>e.target.closest?.('.tip,.sample');
 const hide=()=>{clearTimeout(leaving);if(shown){shown=null;bubble.remove();}};
 const show=icon=>{
  clearTimeout(leaving);if(shown===icon)return;
  const seen=samples.get(icon),place=()=>{if(shown!==icon)return;
  const a=icon.getBoundingClientRect(),b=bubble.getBoundingClientRect(),gap=spacing('s1'),edge=spacing('side');
  // Beside a list, so the other choices stay in view.
  const right=a.right+12,side=icon.localName!=='option'?-1:right+b.width+edge<=innerWidth?right:a.left-12-b.width;
  bubble.style.left=(side>=edge?side:Math.max(edge,Math.min(a.left+a.width/2-b.width/2,innerWidth-b.width-edge)))+'px';
  bubble.style.top=(side>=edge?Math.max(edge,Math.min(a.top+a.height/2-b.height/2,innerHeight-b.height-edge)):a.top-gap-b.height>=edge?a.top-gap-b.height:a.bottom+gap)+'px';};
  hide();shown=icon;bubble.classList.toggle('seen',!!seen);bubble.textContent=seen?seen.words():icon.getAttribute('aria-label').slice(TIP.length);
  const lay=()=>{(icon.closest('dialog')??document.body).append(bubble);bubble.showPopover();place();};
  if(bubble.textContent)lay();
  void seen?.pictures().then(async urls=>{
   const row=document.createElement('div');row.append(...urls.map(src=>{const img=new Image();img.alt='';img.src=src;return img;}));
   await Promise.allSettled([...row.children].map(x=>x.decode()));for(const x of [...row.children])if(!x.naturalWidth)x.remove();
   if(shown!==icon||!row.childElementCount)return;
   bubble.prepend(row);if(bubble.isConnected)place();else lay();
  });
 };
 // After a press the page may move an i under a mouse that rests. It opens once the mouse moves, or the next Escape would only close a bubble that nobody asked for.
 let pressed=null;const rests=e=>!!pressed&&pressed[0]===e.clientX&&pressed[1]===e.clientY;
 document.addEventListener('pointerdown',e=>{pressed=e.pointerType==='mouse'?[e.clientX,e.clientY]:null;},true);
 document.addEventListener('pointermove',e=>{if(!pressed||rests(e))return;pressed=null;if(e.pointerType==='mouse'&&at(e))show(at(e));},{capture:true,passive:true});
 document.addEventListener('pointerover',e=>{if(e.pointerType==='mouse'){if(at(e)){if(!rests(e))show(at(e));}else if(bubble.contains(e.target))clearTimeout(leaving);}});
 document.addEventListener('pointerout',e=>{if(e.pointerType==='mouse'&&shown&&(at(e)===shown||bubble.contains(e.target))){clearTimeout(leaving);leaving=setTimeout(hide,150);}});
 document.addEventListener('focusin',e=>{const icon=at(e);if(icon&&e.target.matches(':focus-visible'))show(icon);else if(shown&&!icon)hide();});
 document.addEventListener('click',e=>{const icon=at(e);if(icon&&samples.has(icon)){hide();if(e.pointerType==='touch')show(icon.closest('select')??icon);}else if(icon){e.preventDefault();if(shown===icon&&e.pointerType!=='mouse')hide();else show(icon);}});
 document.addEventListener('pointerdown',e=>{if(shown&&at(e)!==shown&&!bubble.contains(e.target))hide();},true);
 document.addEventListener('change',()=>{if(shown?.localName==='option')hide();},true);
 // The first Escape only closes the bubble. The menu or dialog around it stays.
 document.addEventListener('keydown',e=>{if(shown&&e.key==='Escape'){e.preventDefault();e.stopPropagation();hide();}},true);
 document.addEventListener('scroll',e=>{if(shown&&e.target!==bubble)hide();},true);
 addEventListener('resize',hide);
}
// What was there comes back with one touch.
function takeExample(text){if(prompt.value.trim())replacePrompt(text,'已帶入範例。',null,NO_GUESTS);else{prompt.value=text;prompt.dispatchEvent(new Event('input'));}if(studio.home())openSet(false);caret();}
el('realExample').onclick=()=>{
 examples.open=false;
 takeExample('A photorealistic full-body photograph of a woman in her twenties with long wavy blonde hair, blonde eyelashes and large blue eyes. She has very large fennec fox ears and a big fluffy fox tail. She wears a pink sweater, an oversized black winter coat with gold trim, a long blue maxi skirt and a red scarf. She sits beside a campfire in the wilderness at night, playing an acoustic guitar. Warm firelight falls on her face, and the Milky Way fills the sky above her.');
};
const testSeed=el('testSeed');
// A dot on 進階 when something in there differs from the defaults.
const deepChanged=()=>testSeed.value!==''||guestsNow().length+guests.less.length>0||wantedNegative!==null&&wantedNegative!==negativePrompt||!usesText()&&!!wantedAvoid.trim()||pickedSteps()!==usualSteps();
function markExtras(){examples.classList.toggle('changed',!!backdropNow()||deepChanged());}
// A field that has to be looked at may be behind several doors.
el('form').addEventListener('invalid',e=>reveal(e.target),true); // The browser says nothing about a field that is put away.
function reveal(node){studio.make(true);if(el('setBox').contains(node))openSet(true);for(let d=node.closest('details');d;d=d.parentElement.closest('details'))d.open=true;}
function renderSeed(){
 const fixed=testSeed.value!=='',summary=el('seedSummary');
 summary.textContent=fixed?'種子 · 固定 '+testSeed.value:'種子 · 每張隨機';
 el('draftNote').textContent=fixed?'種子固定 '+testSeed.value:'';markExtras();noctqHow.draw();
}
testSeed.oninput=()=>{touchComposer();noctqChain.borrow(false);renderSeed();};
el('seed42').onclick=()=>{touchComposer();testSeed.value='42';noctqChain.borrow(false);renderSeed();};
el('seedClear').onclick=()=>{touchComposer();testSeed.value='';noctqChain.borrow(false);renderSeed();};
el('example').onclick=()=>{
 examples.open=false;
 takeExample(intent==='style'?'一艘黃色獨木舟停在平靜湖面，遠處是山脈，畫面不出現人物。':slots[1]?'以 pic1 為底，保留構圖和背景。只套用 pic2 的毛色，保留光線與紋理。':slots[0]?'只把狐狸改成趴著休息，保留倒木、秋林構圖和原本光線。':'寫實野生動物攝影。紅狐站在畫面右側、左側留霧林；清晨側逆光，毛髮清晰，遠景柔焦。');
};
function scrollCompose(){studio?.library(false);caret();prompt.scrollIntoView({block:'nearest',behavior:'instant'});}
// While a picture is edited, the base picture is the finished one on the canvas, unless the person keeps it.
// pin: true or false is the person's own choice. null leaves it to the page: a file they brought stays until the picture made from it is there, a finished picture does not.
let pin=null;
const pinned=()=>pin??ownPhoto(slots[0]);

function setBase(j,keepView){previous={id:j.id,url:j.result.url};setSlot(0,null,'沿用歷史成品',j.result.url,keepView,j.result);slots[0].look=lookOf(j);return wearLook(j);}
const undoBase=before=>()=>{putDraft(before);toast('已復原原本的底圖。');};
function asPrevious(j,keepView=false){
 studio.goFor('change');
 const hadDraft=!!prompt.value.trim(),before=regionFile||slots[0]?.file?snapshotDraft():null,area=!!regionFile;
 if(!slots[0]||intent!=='edit')pin=null;
 epoch++;intent='edit';
 const aside=setBase(j,keepView);controls();
 const now=artNow(),worn=now?.text?wearsArt()?'，會維持它的畫風「'+now.name+'」':'，會改成「'+now.name+'」畫風':'',off=!before&&worn&&!wearsArt();
 err();count();save();scrollCompose();
 // The base stands above the words, so there is only something to say when more has changed.
 if(aside&&!before)ownWay('改圖時維持這張圖原本的樣子，'+(hadDraft?'草稿也還在。':''),aside);
 else if(worn||area||before)toast((area?'成品已設為底圖，舊選區已移除':'成品已設為底圖')+worn+(hadDraft?'，已保留目前草稿。':'。'),before?undoBase(before):off&&(()=>{setArt({...NO_ART});toast('改圖時維持這張圖原本的樣子。');}),off?'不換畫風':undefined);
}
// The wider format and the cut-out of this base picture that were already sent. A job that failed did not use them up.
const shapeSent=()=>!!reuse&&reuse.slots[0]===slots[0]&&reuse.size===size.value&&reuse.backdrop===backdrop&&data.jobs.find(j=>j.id===reuse.id)?.status!=='failed';
// Work that belongs to this base picture alone and would be lost with it.
const tied=()=>regionFile||regionWaits||window.noctqUnapplied?.()?'area':size.value&&!shapeSent()?'size':'';
// Words, reference picture, style and number of pictures stay as they are.
let followed=null;
function swapBase(j){
 const was=previous,revision=composerRevision,sent=shapeSent(),cut=sent?'':backdrop,read=reportSlot;
 reportSlot=null;setBase(j,true);reportSlot=read===0?-1:read; // An analysis took a while, so looking at another picture does not throw it away.
 if(read===0&&styleText)el('styleHeading').textContent='之前的'+el('styleHeading').textContent;
 if(sent)size.value='';backdrop=cut;composerRevision=revision; // Nobody changed the draft.
 followed={id:j.id,was};controls(true);count();save();
}
// A sentence keeps what it was written for, whatever the person looks at or lands meanwhile. Only a new version of that same picture goes on with it.
// It also lets go of the part that was circled for it: that change is done, and the next sentence is about the whole picture. See chain.js.
function followBase(j,lands=false){
 const grew=noctqChain.grew(j),used=grew&&!!regionFile&&reuse?.region===regionFile&&!window.noctqUnapplied?.();
 if(prompt.value.trim()&&!(lands&&grew))return;
 if(!j?.result||j.archived_at||j.missing||!slots[0]||intent!=='edit'||previous?.id===j.id||restoring||assisting||reading)return;
 if(pin===true||pinned()&&!grew)return; // Only a pin that was set by hand holds against a new version.
 const holds=tied();if(holds&&!(holds==='area'&&used))return;
 const own=!!slots[0].file,before=own?snapshotDraft():null;
 swapBase(j);
 if(used)toast('圈的地方改好了，下一句改整張。',noctqChain.fits()?noctqChain.sameSpot:undefined,'同一塊再改');
 else if(before)toast(grew?'接著改新的這張。':'底圖已換成正在看的圖。',undoBase(before),grew?'改回原照片':undefined);
}
// A picture that was only looked at and then thrown away gives the base back to the one before it.
function leaveBase(){
 const j=followed&&previous?.id===followed.id&&!pinned()&&!tied()&&data.jobs.find(j=>j.id===followed.was?.id&&j.result&&!j.missing);if(j)swapBase(j);
}
async function priorFile(url,label,signal){
 if(!/^\/(reference|style_ref)2?\/[a-f0-9]{32}$/.test(url))throw Error('找不到原參考圖。');
 const res=await fetch(url,{signal});if(!res.ok)throw Error('原參考圖無法讀取。');
 return new File([await res.blob()],label,{type:'image/png'});
}
// The server still has these pictures from an earlier job, so they need no second upload.
let reuse=null;
const reusable=()=>intent==='edit'&&slots[0]&&reuse&&reuse.slots[0]===slots[0]&&reuse.slots[1]===slots[1]&&reuse.region===regionFile?reuse.id:null;
function snapshotDraft(){
 return {kind:studio.kind(),text:prompt.value,intent,adoptedStyle,previous,pin,region:regionFile,reach:el('regionReach').checked,slots:slots.map(s=>s&&{file:s.file,url:s.blob?null:s.shut??s.url,label:s.label,look:s.look,of:s.of,result:s.result??s.hid,waits:s.waits,shut:!!s.shut,sent:noctqChain.keep(s)}),
  negative:wantedNegative,avoid:wantedAvoid,guests,places:noctqPlaces.now(),preset:wantedPreset,aspect:wantedAspect,size:size.value,backdrop,allSteps,fineSteps,editSteps,sampling:noctqWays.now(),seed:testSeed.value,lent:noctqChain.lentNow(),quantity:quantity.value,written,vary:varyWords.checked,
  writes:{...writes},wroteAs,lengths:{...lengths},helper:helper.value,think:helperLevels.of(helper.value),art,artPicked,artBefore};
}
function putDraft(d){
 epoch++;studio.goFor(d.kind);clearRefs();intent=d.intent;adoptedStyle=d.adoptedStyle;
 d.slots.forEach((s,i)=>{if(s?.waits)draftBox.photo(i,s);else if(s){setSlot(i,s.file,s.label,s.url,false,s.result);slots[i].look=s.look;slots[i].of=s.of;noctqChain.back(slots[i],s.sent);if(s.shut)draftBox.close();}});previous=d.previous;pin=d.pin;
 if(d.region){regionFile=d.region;el('regionClear').hidden=false;el('regionStatus').textContent='已還原選區。';}
 el('regionReach').checked=d.reach;
 prompt.value=d.text;written=d.written;wantedNegative=d.negative;wantedAvoid=d.avoid??'';guests=guestsFrom(d.guests);noctqPlaces.put(d.places);wantedPreset=d.preset;wantedAspect=d.aspect;renderChoices();size.value=d.size;backdrop=d.backdrop;allSteps=d.allSteps;fineSteps=!!d.fineSteps;editSteps=d.editSteps??editSteps;noctqWays.put(d.sampling);testSeed.value=d.seed;noctqChain.borrow(!!d.lent);quantity.value=d.quantity;varyWords.checked=d.vary!==false;
 writes={...d.writes};wroteAs=d.wroteAs;lengths={...d.lengths};setHelper(d.helper,d.think);art=d.art;artPicked=d.artPicked;artBefore=d.artBefore;
 controls(true);count();save();setButton();if(!slots[0])studio.make(false);
}
async function restore(j,images=0){
 const ticket=++restoreRequest;restoreController?.abort();
 const controller=new AbortController();restoreController=controller;
 const key=++epoch,revision=composerRevision,changed=()=>key!==epoch||revision!==composerRevision;
 const cancelled=()=>{
  const message='草稿或設定已變更，未套用歷史設定。';if(el('error').hidden)err(message);toast(message);
  const dialog=el('drawDialog');if(dialog?.open){let note=el('restoreCancelNotice');if(!note){note=document.createElement('p');note.id='restoreCancelNotice';note.className='error';note.setAttribute('role','alert');el('drawMessage').before(note);}note.textContent=message;}
 };
 restoring=true;setButton();err();
 try{
  const [a,b,m,...examples]=await Promise.all([j.reference_url?priorFile(j.reference_url,'原 pic1.png',controller.signal):null,j.reference2_url?priorFile(j.reference2_url,'原 pic2.png',controller.signal):null,j.options?.region_mask?fetch('/api/jobs/'+j.id+'/mask',{signal:controller.signal}).then(async r=>{if(!r.ok)throw Error('原遮罩無法讀取。');const file=new File([await r.blob()],'歷史遮罩.png',{type:'image/png'});if(j.options.pose){const p=await fetch('/api/jobs/'+j.id+'/pose',{signal:controller.signal});if(!p.ok)throw Error('原本的姿勢無法讀取。');file.pose=new File([await p.blob()],'pose.png',{type:'image/png'});}return file;}):null,...(j.style_urls??[]).map((url,i)=>priorFile(url,'畫風 '+(i+1)+'.png',controller.signal))]);
  if(ticket!==restoreRequest)return;
  if(changed()){cancelled();return;}
  studio.goFor(a?'change':'new'); // Into the box of its own kind.
  const before=snapshotDraft(),styled=!a&&(splitStyle(j.options?.composed)||splitStyle(j.prompt));
  restoreController=null;epoch++;
  intent='edit';adoptedStyle='';clearRefs();if(a){setSlot(0,a);slots[0].look=j.options?.kept?j.options.style:j.options?.wears??null;slots[0].of=j.options?.previous??j.options?.copy_of;}if(b)setSlot(1,b);if(m){regionFile=m;el('regionReach').checked=!j.options.region_exact;el('regionClear').hidden=false;el('regionStatus').textContent='已帶回歷史遮罩，尚未送出。';}
  const look=j.options?.style_only&&!j.options.expanded&&j.options.style_details||'';
  const given=j.options?.style_only&&j.options.version?'':j.options?.given; // These words of his were the first of several pictures. Those of a look come back in the card when they are a version.
  prompt.value=given?given:look?look:j.options?.extend_only||j.options?.cutout_only||j.options?.style_only?'':styled?styled.text:j.options?.typed||j.prompt;
  if(styled){intent='style';adoptedStyle=styled.style;}
  const seed=j.result?.seed??j.options?.seed;testSeed.value=Number.isInteger(seed)&&!images&&(!a||j.options?.refine)?String(seed):''; // A change with its old seed would draw the same picture again.
 noctqChain.borrow(!!testSeed.value);if(images)quantity.value=String(images);
  wantedPreset=Object.hasOwn(presets,j.options?.preset??'')?j.options.preset:'quality';
  guests=cameWith(j);{const list=typeof j.options?.negative==='string'?offList(j.options.negative,guests.came):null;if(!a){wantedNegative=guests.came.length&&list===negativePrompt?null:list;noctqPlaces.put(j.options?.places);}else{wantedAvoid=list??'';writes.avoid=true;}}
  if(a)reuse={id:j.id,slots:[...slots],region:regionFile};
  if(!a)wantedAspect=Object.hasOwn(ASPECT_NAMES,j.options?.aspect??'')||ownSize(j.options?.aspect,ownLimits)?j.options.aspect:'16:9';
  renderChoices();
  size.value=j.options?.extend??'';backdrop=j.options?.backdrop??'';art=artFrom(j.options?.style,a?null:examples);artPicked=true;artBefore=null;
  if(!j.options?.refine){noctqWays.take(j.options);if(usesText()){allSteps=!j.options?.turbo;fineSteps=!!j.options?.fine;}else editSteps=j.options?.turbo?'turbo':j.options?.fine?'fine':'all';} // A picture is always made larger the fast way, so that says nothing about the choice.
  // Words that were drawn as they are give the same picture again only without new details. The switch keeps the user's choice.
  written=null;
  if(given){written={...(j.options.sheet?{sheet:j.options.sheet}:{}),text:given,look:!!j.options.style_only,...(j.options.typed?{from:j.options.typed}:{})};bringWrites(true);if(knownLength(j.options.detail))lengths[writeKind()]=j.options.detail;}
  else if(j.options?.expanded||j.options?.write_note||j.options?.expand){bringWrites(true);lengths[writeKind()]=knownLength(j.options.detail)?j.options.detail:'usual';}
  else if(prompt.value.trim())written={...(look?null:noctqPaper.markOf(j)),text:prompt.value.trim(),look:!!look,...(a&&avoidNow()?{avoid:avoidNow()}:{})};
  else if(wantsDetails())bringWrites(false);
  if(!written&&!look)written=noctqPaper.markOf(j); // Its words come along, with every other version of them.
  if(j.options?.helper||wrote(j))setHelper(j.options.helper??'',j.options.think); // Nobody wrote for the others, and the choice of the person stays.
  controls(true);noctqPaper.brought();noctqPaper.avoid(false);count();save();scrollCompose();toast('已帶回設定'+(testSeed.value?'，含種子 '+testSeed.value:'')+'，尚未送出。',()=>{putDraft(before);toast('已復原原本的草稿。');});
 }catch(e){if(ticket===restoreRequest){if(changed())cancelled();else err(e.message);}}
 finally{if(ticket===restoreRequest){restoreController=null;restoring=false;setButton();}}
}
// A refined picture has no draft to go back to, so it simply runs again.
const redoLabel=(j,usual)=>j.options?.refine?'再精修一次':usual;
const redo=j=>j.options?.refine?sendNow({reference_from:j.id,refine:true,prompt:j.prompt}):void restore(j);
// Jobs that need no words: they start from the picture on the canvas and leave the draft alone.
async function sendNow(body){
 if(sending||restoring||pollingError)return;
 const from={slots:[...slots],region:null};
 sending=true;setButton();err();hideNotice();
 try{
  const seed=testSeed.value===''?{}:{seed:Number(testSeed.value)},way=body.refine?{}:noctqWays.add({},'edit'),steps=body.refine&&PAGE.turboLora?'turbo':pickedSteps(true); // Measured: a picture that is made larger is as sharp with the few steps.
  const sent={prompt:'',preset:preset.value,...seed,...body,...(body.file?{file:undefined,upload:await bytes(body.file)}:{})};
  const j=await postCandidate(noctqRepair.ask({...withSteps(withFollow(withKeepWarm(sent,Number(keepWarm.value))),steps),...way}));
  if(j.reference_url&&body.file)noctqChain.sent(from.slots[0],j.id);
  if(body.file&&from.slots[0]===slots[0]&&!slots[1])reuse={id:j.id,...from};
  if(j.status==='waiting')linedUp();else studio?.show(j);
  draw();
 }catch(e){err(reason(e,'無法確認是否已送出，請先看圖庫再決定是否重送。'),true);}
 finally{sending=false;setButton();void poll();}
}
async function copy(text,msg){try{await navigator.clipboard.writeText(text);toast(msg);}catch{toast('未能複製，可展開詳情後手動選取。');}}
function btn(label,fn,cls='button'){const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=label;b.onclick=fn;return b;}
// BEGIN PURE
const asked=j=>j.options?.typed||j.prompt,purpose=j=>j.reference_url?'change':'new'; // its words describe a new picture, or they change one
const sentText=j=>j.options?.sent||j.prompt;
// These steps need no words. The server writes a sentence of its own for them, see REFINE_TEXT in app/noctq_board.py, and that is no name for a picture.
const SUPPLIED=/^(?:清晰細緻的畫面，保留原圖的所有內容。|去掉背景，只留下主體。|把畫面自然延伸到 \S+。)$/,supplied=j=>{const o=j.options??{};return !!(o.refine||o.extend_only||o.cutout_only)&&SUPPLIED.test(j.prompt);};
// The same words as on the button that sent it. An edit that keeps the style of its picture is an edit; only a style that is new for the picture changes it.
const kindName=j=>j.options?.refine?'放大精修':j.options?.extend?'延伸到 '+j.options.extend:j.options?.backdrop?(j.reference_url?'去背':BACKDROPS[j.options.backdrop]):j.options?.region_mask?'局部改圖':j.reference2_url?'雙圖改圖':j.reference_url?j.options?.style&&!j.options.kept?j.options.style_only?'改畫風':'改圖並換畫風':'改圖':'生圖';
// END PURE
function makeRow(j){
 const f=el('card').content.cloneNode(true),node=f.querySelector('.job'),q=x=>node.querySelector(x);
 const t={node,q,staticKey:null,dynKey:null};node.id='job-'+j.id;
 q('time').dateTime=j.created;q('time').textContent=new Date(j.created).toLocaleString('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
 q('.kind').textContent=kindName(j);
 q('.prompt-preview').textContent=saysOf(j);
 q('.prompt-preview').id='prompt-'+j.id;node.setAttribute('aria-labelledby','prompt-'+j.id);
 return t;
}
function setIcon(control,label,d) {
 control.title=label;control.setAttribute('aria-label',label);
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
 path.setAttribute('d',d);path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','2');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');
 svg.append(path);control.append(svg);return control;
}
// A sign with its word beside or below it. It can be told again.
const named=(control,label,path,word)=>{control.replaceChildren();setIcon(control,label,path).append(word);return control;};
// Favourites live in the history on this computer, so they are there after a restart.
const STAR='M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z';
function showStar(control,j){
 if(!control.firstElementChild)setIcon(control,'收藏',STAR);
 control.setAttribute('aria-pressed',String(!!j.starred));control.ariaLabel=control.title=j.starred?'取消收藏':'收藏';
}
const toggleStar=j=>setStars([j.id],!j.starred);
// It shows at the press, and the workbench hears of one press after the other. When it refuses the last one, the page shows again what it has.
const starring=new Map();let lastStar=Promise.resolve(); // {id: {kept: as the workbench has it, on: as it was pressed last, left: how many presses it has not answered, until: the last list that was asked for before its answer}}
// A list that was already on its way knows nothing of the press. Only a later one takes over.
const asPressed=jobs=>{for(const j of jobs??[]){const s=starring.get(j.id);if(!s)continue;if(!s.left&&applied>s.until)starring.delete(j.id);else j.starred=s.on;}};
function setStars(ids,on){
 const show=()=>{asPressed(data.jobs);draw();studio.sync(data);},mine=new Map();
 for(const {id,starred} of data.jobs)if(ids.includes(id)){const s=starring.get(id)??{kept:!!starred,left:0};s.on=on;if(!mine.has(id))s.left++;starring.set(id,s);mine.set(id,s);}
 show();
 return lastStar=lastStar.then(async()=>{
  let failed=null;
  try{
   const r=await fetch('/api/star',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({ids,on}),signal:AbortSignal.timeout(12000)});
   if(!r.ok)throw Error((await r.json()).error||'沒有存下收藏。');
  }catch(e){failed=e;}
  for(const s of mine.values()){if(!failed)s.kept=on;if(!--s.left)s.on=s.kept;}
  for(const s of mine.values())s.until=requestNumber;show();
  if(failed){toastError(reason(failed,'沒有存下收藏，請再試一次。'));listingTag=null;listingBody=null;void poll();} // Its list says whether it has it after all.
  return !failed;
 });
}
// Pressed in a menu, which goes away. So a message says that it was done, and takes it back.
async function starAsked(ids,on){
 const other=data.jobs.filter(j=>ids.includes(j.id)&&!!j.starred!==on).map(j=>j.id);
 if(await setStars(ids,on))toast((on?'已收藏':'已取消收藏')+(ids.length>1?' '+ids.length+' 張':'')+'。',()=>void setStars(other,!on));
}
// A picture that was marked can go into a folder with the next press. The offer leaves by itself.
let offerEnds=0;
const endOffer=()=>{clearTimeout(offerEnds);el('starTo').hidden=true;};
function offerFolder(j){
 endOffer();const list=(data.folders??[]).filter(f=>f.id!==placeOf(j));if(!list.length)return;
 const say=document.createElement('span'),row=document.createElement('div');say.textContent='已收藏。也移到資料夾？';
 row.append(...list.slice(0,narrow.matches?2:3).map(f=>Object.assign(named(btn('',()=>{endOffer();void noctqFolders.into(j,f.id);}),'移到「'+f.name+'」',FOLDER,nameEnds(document.createElement('span'),f.name)),{title:'移到這個資料夾'})),btn('其他…',()=>{endOffer();noctqFolders.one(j);},'button'));
 el('starTo').replaceChildren(say,row);el('starTo').hidden=false;offerEnds=setTimeout(()=>{if(!el('starTo').matches(':hover,:focus-within'))endOffer();},7000);
}
document.addEventListener('pointerdown',e=>{if(!el('starTo').hidden&&!el('starTo').contains(e.target))endOffer();});
// Every PNG carries its prompt and workflow. This copy has the same pixels and none of the text.
function cleanDownload(result){
 const link=document.createElement('a');link.className='button';link.textContent='下載不含提示詞的圖';
 link.href=result.url+'?clean=1';link.download='noct-q-clean.png';
 return link;
}
function downloadPng(result){
 const link=document.createElement('a');
 link.className='button inline-icon';link.href=result.url;
 const file=result.image_path?.split(/[\\\\/]/).pop();
 link.download=file||'noct-q.png';
 return setIcon(link,'下載 PNG','M12 3v12m-5-5 5 5 5-5M5 16v4h14v-4');
}
// One picture goes at once, because the message brings it back. Neither the second click of a double click nor a key that is held takes the next one.
let keyHeld=false;for(const type of ['keydown','keyup'])document.addEventListener(type,e=>{keyHeld=e.repeat;},true);
const samePress=e=>e.detail>1||!e.detail&&keyHeld;
const trashOne=(id,next)=>e=>{if(!samePress(e))void archiveNow([id],true,next);};
function archiveIcon(job,permanent=false,next){
 const action=permanent?()=>openPurge('selected',[job.id]):trashOne(job.id,next);
 const control=btn('',action,'button inline-icon archive-row');
 return setIcon(control,permanent?'永久刪除':'移到垃圾桶','M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5');
}
// A place that stands for a whole group takes all of it along, except the favourites. Where there are only favourites, it asks first.
async function trashFamily(id,control,next=null,place=''){
 let all;try{all=(await wholeFamily(id,place)).filter(eligible);}catch(e){return toastError(reason(e,'請稍後再試。'));}
 const plain=all.filter(j=>!j.starred);
 if(!all.length||all.length<2&&groupAt(id,place)<2)return archiveNow(all.map(j=>j.id),true,next); // One that others still wait beside is asked about like the rest.
 return plain.length?archiveNow(plain.map(j=>j.id),true,next,control,all.length-plain.length):confirmArchive(all.map(j=>j.id));
}
const groupToTrash=n=>'整組 '+n+' 張移到垃圾桶',allToTrash=n=>groupToTrash(n)+'，收藏的會留下'; // The name of a sign, and all that it does. The message after it counts the favourites that stay.
function familyIcon(job,n){
 const control=btn('',e=>{if(!samePress(e))void trashFamily(familyOf(job),control,null,placeOf(job));},'button inline-icon archive-row');
 setIcon(control,allToTrash(n),'M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5').title=groupToTrash(n);return control;
}
// A see-through picture stands on a checkerboard of exactly its own shape.
function showClear(image,result){
 const on=!!result?.alpha;image.classList.toggle('clear',on);
 if(on)image.style.setProperty('--shape',String(result.size[0]/result.size[1]));
}
function setThumb(image,url,full){
 image.loading='lazy';image.decoding='async';
 image.addEventListener('error',()=>{if(image.getAttribute('src')===full)image.dataset.lost=url||full;}); // Before the next one, which changes the address.
 image.addEventListener('load',()=>delete image.dataset.lost);
 if(url&&url!==full)image.addEventListener('error',()=>{if(image.getAttribute('src')===url)image.src=full;});
 image.src=url||full;
}
// The small copy of a picture that went into a job beside its base: /style_ref/ID is there as of=style_ref.
const smallRef=url=>url?.replace(/^\/(reference2|style_ref2?)\/(\w+)$/,'/api/thumb/$2?of=$1');
const needsLook=j=>j?.result?.checks?.level==='warn'||j?.result?.followed?.level==='warn';
// fix: what a press on 重畫修正 does. Without it the button stands somewhere else.
function showChecks(box,job,fix=null){
 const view=checkView(job?.result?.checks,job?.result?.followed);box.hidden=!view;box.replaceChildren();if(!view)return;
 const head=document.createElement('strong');head.textContent='請確認';box.append(head);
 if(fix&&noctqRepair.canFix(job)){const row=document.createElement('div'),going=noctqRepair.fixing(job),b=btn(going?'正在重畫':'重畫修正',()=>fix(job));row.className='checks-head';b.disabled=going;row.append(head,b);box.append(row);}
 if(view.share){const share=document.createElement('small');share.textContent=view.share;box.append(share);}
 for(const item of view.items){const line=document.createElement('p'),title=document.createElement('b');title.textContent=item.title;line.append(title);if(item.detail){const detail=document.createElement('span');detail.className='detail';detail.textContent=' '+item.detail;line.append(detail);}box.append(line);}
}
const missedPoints=j=>followPoints(j?.result?.followed).filter(p=>p.verdict==='no').map(p=>p.want);
// The two pictures of one request know each other.
const otherOf=j=>data.jobs.find(x=>x.id===(j?.result?.redrawn||j?.options?.redraw_of)&&x.result&&!x.missing&&!x.archived_at);
const fixLarge=j=>{const now=data.jobs.find(x=>x.id===j.id)??j;noctqLarge.leave();noctqRepair.fix(now);}; // The viewer closes, and the new picture is seen.
// Once more: what was missed, or the same settings with another seed.
async function drawAgain(j,route='/api/redraw'){
 if(sending||restoring||pollingError)return;
 sending=true;setButton();
 try{
  const r=await fetch(route,{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({id:j.id,mend:!!noctqRepair.ask({}).mend,proof:proofCheck.checked})});
  const made=await r.json();if(!r.ok)throw Error(made.error||'沒有開始。');
  accepted(made);if(made.status==='waiting')linedUp();else studio?.show(made);
  draw();
 }catch(e){toast(reason(e,'無法確認是否已開始，請先看圖庫。'));}
 finally{sending=false;setButton();void poll();}
}
// BEGIN PURE
const wasStopped=j=>j.status==='failed'&&/^(已停止|停止後)/.test(j.stage||'');
// What goes on is said in the same words everywhere: in the cell of the picture, in the line below it, on the island, on the card with the words and in the large view.
const penName=(at=0,many=1)=>many>1?'補寫第 '+(at+1)+' 份，共 '+many+' 份':'補寫中'; // Which text is written.
const proofName=(at=0,many=1)=>'校對描述'+(many>1?'，第 '+(at+1)+' 份，共 '+many+' 份':''); // Which one is compared with the request.
// says: all of it. short: its beginning, for a place with little room. of: how many texts there are. pen: whose words are written, -1 while none are. why: what it waits for.
const doingAs=(says,pen=-1,why='')=>({says,short:says.split(/，|（| · /)[0],of:/共 \d+ 份$/.exec(says)?.[0]??'',pen,why});
// What a writer tells of itself. n: whose words came last. many: how many texts there will be. Nothing while it only waits.
const writerDoes=({state,model='',n=0},many=1)=>state==='load'?doingAs(model?'載入 '+model:'載入模型'):state==='proof'?doingAs(proofName(n,many),n):['look','think','write'].includes(state)?doingAs(penName(n,many),n):null;
// A stage of the server, in those words. heard: what its writer tells, see watch() in paper.js. nth: which picture of its set the job is.
function doingOf(stage,{heard=null,nth=0,many=1}={}){
 const set=/^(補寫|校對描述，)第 (\d+) 份，共 (\d+) 份/.exec(stage),wait=/^等待顯卡：([\s\S]+)$/.exec(stage);
 if(set){const was=set[2]-1,at=Math.max(was,heard?.n??0),checks=at>was?heard.state==='proof':set[1]!=='補寫';return doingAs((checks?proofName:penName)(at,+set[3]),at);} // The words know of the next text before the next look at the workbench does.
 if(stage==='補寫畫面細節')return doingAs(penName(),nth);
 if(stage==='校對描述')return doingAs(proofName(),nth);
 if(stage==='等補寫寫完')return heard&&writerDoes(heard,many)||doingAs(stage,-1,heard?.why);
 return wait?doingAs('等待顯卡',-1,wait[1]):doingAs({取樣中:'繪製中',檢查顯卡與工作佇列:'準備中'}[stage]??stage);
}
// END PURE
// The running job of this page, with the words that it writes. words: those of a picture of the set, as far as they are there. far: how much of a text there is, or what the writer does before its first letter. ran: its seconds. again: why it writes once more.
function doing(j){
 const b=data.batch?.ids.includes(j.id)?data.batch:null,nth=b?b.ids.indexOf(j.id):0,heard=noctqPaper.heard(j),d=doingOf(j.stage||'',{heard,nth,many:b?.vary?b.total:1}),words=i=>heard?.texts[i===nth?0:i]??'';
 return {...d,nth,words,...(d.pen<0?{far:'',ran:0,again:''}:{far:heard?.far(words(d.pen).length)??'',ran:heard?.ran??0,again:heard?.again??''})};
}
const waitsFor=d=>d.says+(d.why&&'：'+d.why),plainStage=stage=>stage&&waitsFor(doingOf(stage));
// New letters came. Only what shows them is set anew.
function wordsCame(){
 if(!noctqFour.tell())studio?.setOut();
 about.tell();const j=imagePreview.open&&previewJob?.id===data.active&&data.jobs.find(j=>j.id===data.active);if(j&&!j.result)previewProgress(j);
}
const stateName=j=>j.status==='failed'&&!wasStopped(j)?modes.failed:plainStage(j.stage)||modes[j.status]||'未知';
const troubles=j=>[j.damaged?'這筆記錄的資料已損壞，只能看到提示詞。':j.error||(j.missing?'原檔已移走或刪除。':''),j.unmerged?'模型原圖還在輸出資料夾：'+j.unmerged:''].filter(Boolean).join('\n');
function groupNumber(b,size){
 b.hidden=size<2;
 let mark=b.firstElementChild;if(!mark){mark=document.createElement('span');b.append(mark);}
 mark.textContent=size;b.title='看整組，共 '+size+' 張';b.setAttribute('aria-label',b.title);b.setAttribute('aria-haspopup','dialog');
}
// group: {size, whole, busy}. whole: the card stands for all of its group. Else it is one picture of it, found by a search.
function updateRow(t,j,group={}){
 const {size=1,whole=false}=group,going=group.busy&&group.busy!==j?group.busy:null,many=whole&&size>1;
 const picture=j.result?.thumb_url||j.result?.url||j.reference_thumb_url||j.reference_url;
 const q=t.q,dk=JSON.stringify([j.stage,j.status,j.error,j.missing,j.damaged,j.unmerged,going?.stage,going?.status,!!picture]);
 if(dk!==t.dynKey){
  t.dynKey=dk;q('.state').textContent=stateName(going??j);q('.state').dataset.state=going?.status??(wasStopped(j)?'stopped':j.status);
  const wrong=wasStopped(j)&&!j.unmerged?'':troubles(j);q('.failure').hidden=!wrong;q('.failure').textContent=wrong;
  // Where no picture is, its place says why, and nothing below says it again.
  const told=!picture&&j.status==='failed'&&!going,name=document.createElement('strong'),why=document.createElement('span');name.textContent=noPicture(j);why.textContent=wrong;
  t.node.classList.toggle('no-picture',told);q('.job-blank').replaceChildren(...told&&wrong?[name,why]:[name]);
  if(told&&wrong)q('.preview').setAttribute('aria-description',name.textContent+'。'+wrong);else q('.preview').removeAttribute('aria-description');
 }
 t.node.dataset.family=familyOf(j);t.node.dataset.place=placeOf(j);noctqFolders.card(t.node,j,many);t.node.classList.toggle('stacked',many);t.node.classList.toggle('ready',!showTrash&&!!j.result&&eligible(j));
 // A group is known by its first picture. The last change alone says little about it.
 const way=many?stepsTo(j):[],name=saysOf(j),words=way.length>1?saysOf(way[0])+' → '+name:name;nameCard(q('.prompt-preview'),foundIn(words,supplied(j)?'':j.prompt),way.length>1&&name===kindName(j)?name:'');q('.kind').hidden=words===kindName(j); // A step without words is called by its kind, which is said once.
 const sk=JSON.stringify([j.status,j.result?.url,j.missing,showTrash,j.options?.region_mask,j.reference_url,needsLook(j),j.starred,size,whole,placeOf(j)]);
 if(sk===t.staticKey)return;t.staticKey=sk;
 const a=q('.actions'),image=q('.preview img'),blank=q('.job-blank'),trigger=q('.preview');a.replaceChildren();
 const parts=group?.whole&&size>1&&!showTrash?coverFor(group):[],cut=parts.length>1?parts.map(x=>x.id).join():'';
 if(trigger.dataset.cut!==cut){trigger.dataset.cut=cut;trigger.querySelector('.mosaic')?.remove();if(cut)trigger.append(cutCover(parts,j.result?.size,result=>result.thumb_url));}
 image.hidden=!picture||!!cut;blank.hidden=!!picture;
 if(picture)setThumb(image,picture,j.result?.url||j.reference_url);showClear(image,j.result);
 q('.job-flag').hidden=!needsLook(j);
 const family=q('.job-family');groupNumber(family,size);family.onclick=e=>managing?trigger.click():window.noctqGroup.open(j.id,family,e.detail===0);
 t.node.classList.toggle('starred',!!j.starred);
 trigger.onclick=e=>{if(managing){const box=q('.select-job');if(!q('.select-hit').hidden)box.click();return;}void pressedPart(e,j).then(k=>k&&openImagePreview(k,trigger,cardsWith(j,k)));};
 for(const said of [q('.prompt-preview'),q('.failure')])said.onclick=()=>{if(getSelection().isCollapsed)trigger.click();}; // They may be cut short here. Beside the picture they are whole.
 trigger.setAttribute('aria-label',(j.result?'看這張圖':'查看這筆任務')+'：'+saysOf(j).replace(/\s+/g,' ').slice(0,20));
 if(showTrash&&eligible(j))a.append(btn('還原',e=>{if(!samePress(e))void archiveNow([j.id],false);}),archiveIcon(j,true));
 else{
  if(j.result){const star=btn('',()=>void toggleStar(data.jobs.find(x=>x.id===j.id)??j),'button inline-icon star less'),save=downloadPng(j.result);showStar(star,j);save.classList.add('less');a.append(star,btn('改這張',()=>studio.change(data.jobs.find(x=>x.id===j.id)??j),'button less'),save);}
  else if(j.status==='failed')a.append(btn(redoLabel(j,'帶回設定'),()=>redo(j)));
  else if(j.status==='waiting')a.append(btn('取消排隊',()=>void leaveLine([j.id])));
  if(eligible(j))a.append(many?familyIcon(j,size):archiveIcon(j));
 }
 for(const x of [family,...a.children])x.setAttribute('aria-label',(x===family?x.title:x.getAttribute('aria-label')||x.textContent)+'：'+saysOf(j).replace(/\s+/g,' ').slice(0,20));
}
// One place for everything known about one picture.
// The plain name of a step stays in one piece at the end of a card. What he wrote may go on in the next line at any letter.
function nameCard(e,text,step){
 if(e.textContent===text)return;if(!step||!text.endsWith(' → '+step)){e.textContent=text;return;}
 const whole=document.createElement('span');whole.textContent=step;e.replaceChildren(text.slice(0,-step.length),whole);
}
// What was asked for, from the first picture of a group to this one.
function stepsTo(j){const all=[];for(let at=j;at&&!all.includes(at);at=everyJob().find(x=>x.id===at.options?.previous))all.unshift(at);return all;}
const saysOf=j=>{const o=j.options??{};return o.refine||o.extend_only||o.cutout_only?kindName(j):asked(j).trim()||kindName(j)+(o.style?.name?'：'+o.style.name:'');};
// What tells what is seen in a picture: a step without words shows what the picture before it showed.
const wordsFor=j=>{const from=stepsTo(j).findLast(x=>!supplied(x));return from?asked(from):saysOf(j);};
// The line of the server has the words that were sent. The name of the picture is known here.
const waitsAs=x=>{const j=data.jobs.find(j=>j.id===x.id);return j?saysOf(j):x.text.trim()||'沒有文字的圖';};
// His words for this one. What is different from the picture before stands below them, see change.js, and the reader holds the full chain.
function previewCaption(job){
 const words=el('previewWords');
 el('previewFacts').textContent=[noctqFolders.says(job),kindName(job),job.options?.style?.name,new Date(job.created).toLocaleString('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})].filter(Boolean).join(' · ');
 const p=document.createElement('p');showRequest(p,job,saysOf(job));words.replaceChildren(p);noctqChange.show(job,{lit:!!window.noctqBatchView?.railed()||!!document.querySelector('.batch-dialog[open]')});
}
// Underline the words the check missed, both in the caption and while reading.
function showRequest(node,j,said){
 const parts=[];let at=0;
 for(const [i,n] of missedPoints(j).map(w=>[said.indexOf(w),w.length]).filter(x=>x[0]>=0).sort((a,b)=>a[0]-b[0])){
  if(i<at)continue;
  const mark=document.createElement('span');mark.className='missed';mark.title='圖裡沒有看到';mark.textContent=said.slice(i,i+n);
  parts.push(said.slice(at,i),mark);at=i+n;
 }
 parts.push(said.slice(at));node.replaceChildren(...parts);
}
function readFrom(words,more,job){
 more.onclick=()=>noctqRead.from(job());
 words.onclick=()=>{if(!String(getSelection()))more.click();};
}
document.querySelector('#saidRow>.advice').onclick=()=>{studio.info(true);el('infoClose').focus({preventScroll:true});};
el('saidWords').onclick=()=>studio.reuse(data.jobs.find(j=>j.id===studio.current()));
// Prefer request IDs, then the saved positions. Old pictures without either used the same sentence in a row.
function seriesOf(j){
 const b=[data.batch,data.last_batch].find(b=>b?.total>1&&b.ids?.includes(j.id));
 const here=x=>x&&!x.archived_at&&placeOf(x)===placeOf(j);
 if(b){
  const jobs=b.ids.map(id=>data.jobs.find(x=>x.id===id)).filter(here);
  return {jobs,key:b.id,ids:b===data.batch?b.ids:jobs.map(x=>x.id),total:b===data.batch?b.total:jobs.length};
 }
 let jobs;
 if(j.batch)jobs=data.jobs.filter(x=>x.batch===j.batch&&here(x)).sort((x,y)=>x.nth-y.nth);
 else{
  const at=data.jobs.findIndex(x=>x.id===j.id);if(j.reference_url||at<0)return null;
  const like=x=>x&&!x.batch&&!x.reference_url&&asked(x)===asked(j);
  let a=at,z=at;while(like(data.jobs[a-1]))a--;while(like(data.jobs[z+1]))z++;
  jobs=data.jobs.slice(a,z+1).filter(x=>here(x)&&!x.missing&&(x.result||x.id===j.id)).reverse();
 }
 return jobs.length>1?{jobs,key:'earlier-'+jobs[0].id,ids:jobs.map(x=>x.id),total:jobs.length}:null;
}
// The words of the picture on the screen, and the other pictures of its group with theirs. Newest first, and the one that is shown stands among them.
const about=(()=>{
 const box=el('about'),words=el('aboutWords'),more=el('aboutMore'),picture=el('aboutPicture'),place=el('aboutPlace');
 let job=null,key='',all=false,fetching=false;
 // On the wall a complete short sentence is itself the way into the reader.
 function fit(){
  const p=words.firstElementChild;
  if(p)more.classList.toggle('complete',p.scrollHeight<=p.clientHeight+2);
 }
 new ResizeObserver(fit).observe(words);
 // One that did not come out shows what it was made from.
 const setPicture=(img,j)=>{const src=j.result?j.result.thumb_url||j.result.url:j.reference_thumb_url||j.reference_url||'';img.classList.toggle('none',!src);if(img.getAttribute('src')!==src)img.src=src;};
 function line(j){
  const b=btn('',()=>openImagePreview(j,b,()=>studio.pictures(placeOf(j))),'version'),img=document.createElement('img'),said=document.createElement('span');img.alt='';img.draggable=false;setPicture(img,j);said.textContent=(j.id===job?.options?.previous?'改之前 · ':'')+(noPicture(j)&&noPicture(j)+'：')+saysOf(j);b.append(img,said);b.dataset.job=j.id;if(j===job){b.setAttribute('aria-current','true');said.textContent='這張';}return b;
 }
 // While words are written the line says how far they are. That goes on with every letter, so it is set by itself.
 function tell(){
  if(!job)return;const j=job,d=j.status==='running'&&!j.result?doing(j):null;
  const says=d?.pen>=0?[d.says,d.far,d.ran>0&&d.ran+' 秒',d.again]:[j.result?'':j.status==='failed'?noPicture(j):d?d.says||'正在畫':'排隊中',d?.why,kindName(j),j.options?.style?.name,new Date(j.created).toLocaleString('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})];
  const text=says.filter(Boolean).join(' · ');if(el('aboutFacts').textContent!==text)el('aboutFacts').textContent=text;el('aboutFacts').classList.toggle('goes',!!d);
 }
 function show(j){
  if(j?.id!==job?.id&&familyOf(j??{})!==familyOf(job??{}))all=false;
  job=j;box.hidden=!j;if(!j){key='';return;}
  tell();
  const group=data.jobs.filter(x=>x===j||familyOf(x)===familyOf(j)&&placeOf(x)===placeOf(j)&&!x.archived_at),size=j.archived_at?1:Math.max(groupAt(familyOf(j),placeOf(j)),group.length),series=j.archived_at?null:seriesOf(j);
  const beside=el('desktop').matches('.roomy,.column'),now=JSON.stringify([j.id,!!j.result,j.status,all,size,beside,saysOf(j),missedPoints(j),noctqFolders.name(j),group.map(x=>[x.id,saysOf(x),noPicture(x)]),series?.jobs.map(x=>[x.id,!!x.result]),series?.total]);if(now===key)return;key=now;
  place.hidden=!placeOf(j);if(placeOf(j)){named(place,'打開資料夾「'+noctqFolders.name(j)+'」',FOLDER,noctqFolders.name(j)).title='打開資料夾';place.onclick=()=>noctqFolders.show(placeOf(j));}
  const lineOfText=document.createElement('p');showRequest(lineOfText,j,saysOf(j));words.replaceChildren(lineOfText);requestAnimationFrame(fit);
  const many=group.length>1&&!j.archived_at,like=x=>saysOf(x)===saysOf(j)&&(x.options?.previous??'')===(j.options?.previous??'');
  // Several pictures from one sentence stand side by side, and the sentence is told once.
  const mates=series?.jobs??(many?group.filter(like).reverse():[]),row=mates.length>1||series?.total>1;
  el('aboutMates').hidden=!row;if(row)el('aboutMates').replaceChildren(...mates.map((x,i)=>{
   const b=btn('',()=>openImagePreview(x,b,()=>mates),'mate');b.dataset.job=x.id;b.setAttribute('aria-label','第 '+(i+1)+' 張');if(x===j)b.setAttribute('aria-current','true');
   if(x.result){const img=document.createElement('img');img.alt='';img.draggable=false;setPicture(img,x);b.append(img);}else if(x.status==='failed')b.append(...lacking(x));else b.classList.add('drawn');return b;
  }),...Array.from({length:Math.max(0,(series?.total??0)-mates.length)},()=>{const i=document.createElement('i');i.className='mate';return i;}));
  if(row&&series?.total>1){const b=btn('',()=>studio.gather(j,b),'mate whole');setIcon(b,'這 '+series.total+' 張一起看','M4.500 4.500h6v6h-6zM13.500 4.500h6v6h-6zM4.500 13.500h6v6h-6zM13.500 13.500h6v6h-6z');el('aboutMates').prepend(b);}
  if(row)bringAside(el('aboutMates'),el('aboutMates').querySelector('[aria-current]'));
  picture.hidden=!many||beside||row||!j.result;if(!picture.hidden)setPicture(picture,j);
  // The first and the last two, and the one that is shown. The rest is one press away.
  const at=group.indexOf(j),keep=x=>{const i=group.indexOf(x);return all||size<5||i<2||i===group.length-1&&size===group.length||i===at;},rest=group.filter(x=>beside&&!row?true:!row?x!==j:!like(x)),left=size-group.length+rest.filter(x=>!keep(x)).length;
  const unfold=btn('其他 '+left+' 張',()=>{all=true;key='';const g=job;show(g);if(!fetching&&groupAt(familyOf(g),placeOf(g))>group.length){fetching=true;void wholeFamily(familyOf(g),placeOf(g)).catch(e=>toastError(reason(e,'請稍後再試。'))).finally(()=>{fetching=false;if(job===g){key='';show(g);}});}},'version more');
  const newer=many&&!beside?rest.filter(x=>keep(x)&&group.indexOf(x)<at):[],older=many?rest.filter(x=>keep(x)&&(beside||group.indexOf(x)>at)):[],lists=[newer,older].map(l=>l.map(line));
  if(many&&left>0){const after=lists[1],last=size===group.length&&keep(group.at(-1))&&older.at(-1)===group.at(-1);after.splice(last?after.length-1:after.length,0,unfold);}
  for(const [i,id] of ['aboutBefore','aboutAfter'].entries())el(id).replaceChildren(...lists[i]);
 }
 readFrom(words,more,()=>job);
 return {show,tell};
})();
const infoRow={node:el('infoMore'),q:()=>el('infoMore')};
let infoKey=null;
const lookState=id=>{const l=data.looking;return !l?'':l.now===id?'now':l.waiting?.includes(id)?'waiting':l.failed?.id===id?'failed':'';};
async function lookAgain(j){
 try{
  const r=await fetch('/api/compare',{method:'POST',signal:AbortSignal.timeout(8000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({id:j.id,helper:lookHelper()})});
  const out=await r.json();if(!r.ok)throw Error(out.error||'沒有開始核對。');
  data.looking=out.looking;if(detailsSheet.open&&previewJob.id===j.id)fillInfo(j);
 }catch(e){toast(reason(e,'沒有開始核對。'));}
 finally{listingTag=null;listingBody=null;void poll();}
}
function pointLine(p){
 const line=document.createElement('li'),mark=document.createElement('span'),want=document.createElement('span');line.dataset.verdict=p.verdict;
 [mark.textContent]=VERDICTS[p.verdict];mark.className='mark';mark.setAttribute('role','img');mark.setAttribute('aria-label',VERDICTS[p.verdict][1]);want.textContent=p.want;line.append(mark,want);
 if(p.verdict!=='yes'){const seen=document.createElement('small');seen.textContent=typeof p.note==='string'?p.note:'看到的是：'+p.seen;want.append(seen);}
 return line;
}
// Below the picture: what of the request it does not show. Nothing stands there when all is well, and the panel about the picture has the whole list.
let saidKey=null;
function showSaid(j){
 const words=j?.result?saysOf(j):'',points=followPoints(j?.result?.followed).filter(p=>p.verdict!=='yes');
 const unwritten=j?.options?.write_note??j?.options?.unwritten??'';el('unwritten').hidden=!unwritten;if(el('unwritten').textContent!==unwritten)el('unwritten').textContent=unwritten; // It was not drawn from the words that he expects.
 const told=!el('canvasChecks').hidden||!el('weakEdit').hidden||!!unwritten;
 const key=JSON.stringify([j?.id,words,points,told]);if(key===saidKey)return;saidKey=key;
 el('said').hidden=!points.length&&!told;el('saidWords').hidden=!words;el('saidWords').textContent=words;
 const rank=p=>['no','unsure','yes'].indexOf(p.verdict);
 el('saidPoints').replaceChildren(...[...points].sort((a,b)=>rank(a)-rank(b)).map(pointLine));
}
function showFollowed(j){
 const o=j.options??{},points=followPoints(j.result?.followed),state=lookState(j.id),busy=state==='now'||state==='waiting';
 el('infoFollowed').hidden=!j.result||!!j.archived_at||!!(o.refine||o.extend_only||o.cutout_only);
 el('infoPoints').replaceChildren(...points.map(pointLine));
 el('infoPoints').hidden=!points.length;
 el('infoLook').hidden=busy;el('infoLook').textContent=points.length?'再看一次':'看圖核對';el('infoLook').onclick=()=>void lookAgain(j);
 el('infoLookNote').textContent=state==='now'?'正在看圖核對…':state==='waiting'?'稍後會自動核對。':state==='failed'?'沒有核對成功：'+data.looking.failed.text:'';
 const other=otherOf(j),again=el('infoRedraw');again.hidden=!other&&(!missedPoints(j).length||j.result.checks?.level==='warn'||!noctqRepair.canFix(j));
 again.textContent=other?(o.redraw_of?'看第一張':'看補畫的那張'):'重畫修正';again.onclick=()=>{if(other){detailsSheet.close();fillPreview(other);}else fixLarge(j);};
}
named(el('infoHow'),'怎麼畫的','M5 6h14M5 11h14M5 16h8','怎麼畫的');
// The steps of this picture. While it is drawn they are open and go on by themselves. Afterwards one line says how long it took and whether a model had to be loaded.
function showWay(j,same){
 const box=el('infoWay'),rows=taskSteps.show(el('infoWayList'),j);box.hidden=!rows.length;
 el('infoWaySum').textContent=j.result&&rows.length?taskSteps.used(rows):'';if(!same)box.open=!j.result;
}
function fillInfo(j){
 const key=JSON.stringify([j.id,noctqFolders.says(j),j.status,j.stage,j.error,j.missing,j.archived_at,j.result,j.prompt,j.options,j.way?.seen.length,j.way?.over,lookState(j.id),otherOf(j)?.id,data.redrawing]);
 if(key===infoKey)return void(j.way&&showWay(j,true));
 const same=!!infoKey&&JSON.parse(infoKey)[0]===j.id,body=el('infoFacts').parentElement;infoKey=key;
 holdPlace(body,same?[...body.children]:[],()=>fillParts(j,same));
}
function fillParts(j,same){
 showWay(j,same);
 el('infoHow').onclick=()=>noctqRead.from(j);
 el('infoTitle').textContent=j.result?'這張圖':'這筆任務';
 const wrong=troubles(j).replace(/^ComfyUI 在 \S+ 步驟(?:停止|失敗)。?(?=[^\s])/,'');el('infoFailure').hidden=!wrong;el('infoFailure').textContent=wrong;
 showChecks(el('infoChecks'),{...j,result:j.result&&{...j.result,followed:null}},fixLarge);showFollowed(j);
 const refs=el('infoRefs');refs.replaceChildren();
 for(const [url,small,name] of [[j.reference_url,j.reference_thumb_url,'底圖'],[j.reference2_url,smallRef(j.reference2_url),'參考圖'],...(j.style_urls??[]).map(url=>[url,smallRef(url),'畫風的參考圖'])])if(url){const x=document.createElement('img');x.alt=name;x.title=name;setThumb(x,small,url);const b=btn('',()=>openImagePreview(...largeOf(x)),'ghost');b.title=b.ariaLabel='看'+name;const said=document.createElement('span');said.textContent=name;b.append(x,said);refs.append(b);}
 refs.hidden=!refs.children.length;
 const r=j.result,larger=!j.archived_at&&r?.size&&!r.alpha&&j.options?.backdrop!=='tile'&&refineSize(limits.refine,...r.size),facts=[['資料夾',noctqFolders.name(j)],['類型',kindName(j)],['狀態',r?'':stateName(j)],['畫風',j.options?.style?.name],['LoRA',j.options?.style?.lora?loraName(j.options.style.lora,j.options.style.name)+(j.options.style.strength!==1?' · 強度 '+j.options.style.strength:''):''],['尺寸',r?sizeText(r):''],['放大精修後',larger?refineTells(larger):''],['時間',new Date(j.created).toLocaleString('zh-TW',{hour12:false})]],
  deep=[['畫質',presets[j.options?.preset]?.label],['耗時',Number.isFinite(r?.seconds)?formatDuration(r.seconds):''],['前後',noctqPlaces.whole(j.options?.places).map(x=>x.things.map(t=>t.name).join(' → ')).join('；')]];
 for(const [id,list] of [['infoFacts',facts],['infoDeep',deep]])el(id).replaceChildren(...list.filter(f=>f[1]).flatMap(([name,value])=>{
  const a=document.createElement('dt'),b=document.createElement('dd');a.textContent=name;
  if(name==='資料夾'&&!j.archived_at)b.append(btn(value,()=>{noctqLarge.leave();noctqFolders.show(placeOf(j));},'text-action'));
  else b.textContent=value;
  return [a,b];
 }));
 const extra=el('infoExtra');extra.replaceChildren();
 el('infoTimings').textContent=r?timingText(r):'';
 if(r)extra.append(btn('複製連結',()=>copy(new URL(r.url,location.origin).href,'已複製原圖連結。')),btn('複製檔案路徑',()=>copy(r.image_path,'已複製這個檔案在電腦上的路徑。')),cleanDownload(r));
 if(workflowInspector.can(j))extra.append(btn('本次 ComfyUI 設定',()=>workflowInspector.show(j)));
 el('infoMore').hidden=!extra.children.length&&!el('infoTimings').textContent&&!el('infoDeep').children.length;
 attachReplay(infoRow,j,extra);window.noctqBatchView?.sourceLine(j,extra);
}
// The other pictures: the wall below the newest one, or one row while there are only a few. One place for a group, and one tab stop. Arrows move inside it.
const WALL_LEAST=6,reel=el('reel'),tiles=new Map();
function reelTabStop(id){
 for(const [key,tile] of tiles)tile.tabIndex=tile.nextElementSibling.tabIndex=key===id?0:-1;
}
reel.addEventListener('focusin',e=>{
 const slot=e.target.closest('.tile-slot');if(slot)reelTabStop(slot.dataset.family);
});
const SEEK='M10.500 4.500a6 6 0 1 0 0 12 6 6 0 1 0 0-12M15 15l5 5',FOLDER='M4 6h5l2 2.500h9V18.500H4z',reelStands=()=>el('desktop').classList.contains('wall'); // The page scrolls there, so a finger opens a group with a sideways swipe.
let tileByHand=false; // The tile that has the focus was pressed. Then the arrows turn the picture, and whoever came with Tab moves along the row.
reel.addEventListener('pointerdown',()=>{tileByHand=true;},true);document.addEventListener('keydown',e=>{if(e.key==='Tab')tileByHand=false;},true);
reel.onkeydown=e=>{
 const all=[...reel.querySelectorAll('.tile')],at=all.indexOf(document.activeElement);
 if(tileByHand&&!reelStands()&&/^Arrow(Left|Right)$/.test(e.key))return;
 if(at===0&&reelStands()&&e.key==='ArrowLeft'&&el('bigOpen').checkVisibility()){e.preventDefault();el('bigOpen').focus();return;}
 if(at>=0&&e.key==='Delete'&&!e.repeat){e.preventDefault();const drop=all[at].parentElement.querySelector('.tile-drop');if(!drop.hidden)drop.click();return;}
 if(at>=0&&!reelStands()&&e.key==='ArrowUp'&&all[at].parentElement.classList.contains('stacked')){e.preventDefault();window.noctqGroup.open(all[at].dataset.job,all[at],true);return;}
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
 const bad=lost.length?[shelf('沒畫成 '+lost.length,lost.length>1?'看這 '+lost.length+' 筆沒畫成的':'看為什麼沒畫成','M12 8v5M12 16.200v.1M3.500 12a8.500 8.500 0 1 0 17 0 8.500 8.500 0 1 0-17 0',()=>lost.length>1?el('wayFailed').click():openImagePreview(lost[0],document.activeElement,()=>lost))]:[];bad[0]?.classList.add('lost');
 const signs=all?document.createElement('span'):null;if(signs){signs.className='shelf-signs';signs.append(...noctqChoose.signs());}
 row.hidden=!all&&!list.length&&!bad.length;row.replaceChildren(...bad,...(all&&list.length?[shelf('圖庫','打開圖庫，可以搜尋',SEEK,()=>studio.browse())]:[]),...list.map(f=>Object.assign(shelf(f.name,'打開資料夾「'+f.name+'」',FOLDER,()=>noctqFolders.show(f.id)),{title:'打開資料夾'})),...signs?[signs]:[]);
}
el('folderRow').addEventListener('wheel',e=>{const row=el('folderRow');if(!e.shiftKey&&!e.deltaX&&row.scrollWidth>row.clientWidth){const was=row.scrollLeft;row.scrollLeft+=e.deltaY;if(row.scrollLeft!==was)e.preventDefault();}},{passive:false});
// A favourite has a small star on the wall. It is only a sign, and the name of the tile says it too.
function starSign(){const s=setIcon(document.createElement('span'),'',STAR);s.className='tile-star';s.removeAttribute('title');s.removeAttribute('aria-label');s.setAttribute('aria-hidden','true');return s;}
let reelFollows=false; // draw() comes at once and goes through the wall itself.
function renderReel(){
 if(studio?.home()){el('desktop').classList.remove('few');return noctqHome.draw();} // The wall stays as it is for the way back.
 renderShelf();
 const page=el('desktop'),onWall=reelStands(),now=data.jobs.find(j=>j.id===data.active),seen=data.jobs.find(j=>j.id===studio?.current()&&!j.folder),shown=seen&&noctqChoose.keyOf(seen),first=now&&noctqChoose.keyOf(now);
 // While there are only a few, one that did not come out stands among them. On the wall failures say it.
 const drawn=f=>!!f.shown.result||f.id===first,all=noctqChoose.tilesOf(data.jobs.filter(j=>j===now||(j.result||j.status==='failed'&&!onWall)&&!j.missing&&!j.archived_at&&!j.folder),data.families??{}).filter((f,i)=>drawn(f)||i<16),many=all.filter(drawn).length;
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
   tile=document.createElement('button');tile.type='button';tile.onclick=async e=>{const shown=data.jobs.find(x=>x.id===tile.dataset.job),k=shown&&await pressedPart(e,shown);if(k)studio.open(k,tile);};tiles.set(f.id,tile);
   const slot=document.createElement('div');slot.className='tile-slot';slot.dataset.family=f.id;
   const count=btn('',e=>window.noctqGroup.open(tile.dataset.job,count,e.detail===0),'tile-count');
   const drop=btn('',e=>{if(samePress(e))return;const place=[...reel.children].indexOf(slot);const next=()=>{const left=[...reel.querySelectorAll('.tile')];return left[Math.min(place,left.length-1)];};void (noctqChoose.apart()?archiveNow([tile.dataset.job],true,next):trashFamily(f.id,drop,next));},'tile-drop');
   setIcon(drop,'移到垃圾桶','M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5');drop.tabIndex=-1;slot.append(tile,count,drop,starSign());
  }
  const slot=tile.parentElement,[,count,drop]=slot.children,many=f.size>1,parts=many?coverFor(f):[];if(reel.children[i]!==slot)reel.insertBefore(slot,reel.children[i]??null);
  const starred=f.all.some(x=>x.starred);slot.classList.toggle('stacked',many);slot.classList.toggle('starred',starred);
  drop.hidden=!!run||!eligible(j);tile.dataset.job=run?.id??j.id;
  const none=run?'':noPicture(j),part=run?.total>0?run.step/run.total:0,cls='tile'+(run?' running':'')+(run&&j.result?' over':'')+(none?' lacks':'')+(needsLook(j)?' warned':'')+(onWall&&noctqWall.fresh(j)?' fresh':''),key=[cls,none,tile.dataset.job,j.id,f.size,onWall,starred,parts.map(x=>x.id)].join();
  if(tile.key!==key){
   tile.key=key;tile.className=cls;tile.replaceChildren();
   const small=result=>result.thumb_url&&onWall?result.thumb_url+'?w=640':result.thumb_url;
   if(parts.length>1)tile.append(cutCover(parts,j.result?.size,small));
   else if(j.result){const x=document.createElement('img');x.alt='';x.draggable=false;setThumb(x,small(j.result),j.result.url);showClear(x,j.result);tile.append(x);}
   if(run)tile.append(document.createElement('span'));else if(none)tile.append(...lacking(j));
   const words=saysOf(run??j).replace(/\s+/g,' ').slice(0,80);tile.title=many?'':brief(words);tile.setAttribute('aria-label',(run?'處理中：':none?none+'：':'')+(cls.includes(' fresh')?'新的：':'')+(starred?many?'有收藏：':'收藏：':'')+words+(many?'（這組 '+f.size+' 張）':''));
   groupNumber(count,f.size);
   drop.title=many?groupToTrash(f.size):'移到垃圾桶';drop.setAttribute('aria-label',(many?allToTrash(f.size):drop.title)+'：'+words.slice(0,20));
  }
  if(run){tile.style.setProperty('--done',part);const far=part?Math.round(part*100)+'%':doing(run).pen<0?'…':'補寫';if(tile.lastChild.textContent!==far)tile.lastChild.textContent=far;}
  if(shown===f.id)tile.setAttribute('aria-current','true');else tile.removeAttribute('aria-current');
 });
 reelTabStop(document.activeElement.closest('#reel .tile-slot')?.dataset.family??(tiles.has(shown)?shown:list[0]?.id));
 const slotsNow=list.map(f=>tiles.get(f.id).parentElement),older=wallGoesOn();
 el('reelMore').hidden=!onWall||!older;el('reelMore').disabled=olderBusy;el('reelMore').textContent=olderBusy?'載入中…':olderRest?'再載入一次':'較早的圖';
 if(onWall)noctqWall.lay(slotsNow,list.map(f=>f.shown),seen,older);else noctqWall.forget(slotsNow);
 if(held?.isConnected&&held.offsetTop!==was)page.scrollTop+=held.offsetTop-was; // What is looked at stays where it is when a new picture comes in above it.
 noctqChoose.sync();
}
// Older pictures come by themselves before the end of the wall is reached.
const wallGoesOn=()=>data.has_more===true&&!(past.jobs.query===''&&past.jobs.left===false);
// After an answer that got lost they are asked for again a little later. It never counts as the end of the pictures.
let olderRest=0,olderLost=0;
const olderComes=()=>wallGoesOn()&&!olderBusy&&!olderRest&&!pollingError;
function wallAsks(){const page=el('desktop');if(reelStands()&&olderComes()&&page.scrollHeight-page.scrollTop-page.clientHeight<innerHeight)void loadOlder({plain:true});}
el('reelMore').onclick=()=>void loadOlder({plain:true});
// BEGIN PURE
const PNG_MOST=72*1024*1024; // More than any picture that is drawn here.
// Read only the PNG selected by an explicit action. Never POST a graph or
// pass prompts or file paths in a URL. This is an editor export, not replay.
function pngPrompt(buffer){
 const bytes=new Uint8Array(buffer),view=new DataView(buffer);
 const bad=()=>{throw Error('成品沒有完整可用的 PNG 工作流記錄。')};
 if(bytes.length>PNG_MOST||bytes.length<45||view.getUint32(0)!==0x89504e47||view.getUint32(4)!==0x0d0a1a0a)bad();
 let text=null,done=false;
 for(let p=8;p+12<=bytes.length;){
  const len=view.getUint32(p),kind=view.getUint32(p+4),start=p+8,end=start+len;
  if(end+4>bytes.length)bad();
  if(kind===0x49454e44){done=len===0&&end+4===bytes.length;break}
  if((kind===0x74455874||kind===0x69545874)&&len>=7&&bytes[start+6]===0&&
     String.fromCharCode(...bytes.subarray(start,start+6))==='prompt'){
   if(text!==null||len>65536+64)bad();
   let crc=0xffffffff;
   for(let i=p+4;i<end;i++){
    crc^=bytes[i];for(let n=0;n<8;n++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
   }
   if(((crc^0xffffffff)>>>0)!==view.getUint32(end))bad();
   let at=start+7;
   if(kind===0x69545874){
    if(at+4>end||bytes[at]!==0||bytes[at+1]!==0)bad();
    at+=2;
    for(let n=0;n<2;n++){while(at<end&&bytes[at]!==0)at++;if(at>=end)bad();at++}
    text=new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(at,end));
   }else{
    text='';for(let i=at;i<end;i+=2048)text+=String.fromCharCode(...bytes.subarray(i,Math.min(i+2048,end)));
   }
  }
  p=end+4;
 }
 if(!done||!text)bad();
 try{return JSON.parse(text)}catch{bad()}
}
// What one sampler for all steps would say. A picture whose first steps come from the words alone has two.
function sampledBy(graph){
 const k=graph['6'].inputs,lead=graph['39']?.inputs;
 return lead?{...k,seed:lead.noise_seed,denoise:1}:k;
}
function boardGraph(raw,job){
 const invalid=()=>{throw Error('此工作流的節點或參數與支援的工作台設定不符，無法匯出。')};
 if(!raw||Array.isArray(raw)||typeof raw!=='object')invalid();
 const type=id=>raw[id]?.class_type,ref=type('4')==='LoadImage',refine=!ref&&type('5')==='LoadImage';
 // At guidance 1 the words are encoded once. An edit then prepares its references in steps of its own.
 const words=ref?'5':'4',once=type(words)==='TextEncodeMingImageEdit',encode=once?'TextEncodeMingImageEdit':'TextEncodeQwenImage21';
 const wordings={1:'UNETLoader',2:'CLIPLoader',3:'VAELoader',6:'KSampler',7:type('7')==='VAEDecodeTiled'?'VAEDecodeTiled':'VAEDecode',
  ...(ref?{4:'LoadImage',5:encode,8:'SaveImage'}:{4:encode,5:refine?'LoadImage':'EmptyLatentImage',9:'SaveImage'}),
  ...(refine?{26:'ImageScale',27:'VAEEncode'}:{}),...(ref&&once?{31:'ImageScale',33:'VAEEncode',35:'ReferenceLatent',37:'EmptyLatentImage'}:{}),
  ...(ref&&once&&raw[10]?{32:'ImageScale',34:'VAEEncode',36:'ReferenceLatent'}:{}),
  // Words alone draw the first steps of a new picture in the style of pictures.
  ...(ref&&once&&raw[39]?{6:'KSamplerAdvanced',38:'TextEncodeMingImageEdit',39:'KSamplerAdvanced'}:{})};
 // These steps depend on the job. A picture that leaves the sampler at another size has a step 8.
 const extra=ref?{10:'LoadImage'}:refine?{}:{8:type('8')==='ImageScale'?'ImageScale':'ImageCrop',24:'SeamlessTilingVAE'};
 for(const [id,kind] of Object.entries({...extra,25:'SplitImageWithAlpha'}))if(raw[id])wordings[id]=kind;
 // These model patches may stand before the sampler, in this order.
 const patches=[['60','LoraLoaderModelOnly'],['29','LoraLoaderModelOnly'],['30','ModelSamplingFlux'],['23','SeamlessTiling'],...(ref?[['28','QwenImage21Cache']]:[]),['22','EasyCache'],['20','APG'],['21','FreSca'],...(ref?[['65','ZImageFunControlnet']]:[])].filter(([id])=>raw[id]);
 for(const [id,kind] of patches)wordings[id]=kind;
 if(wordings[65])Object.assign(wordings,{61:'ModelPatchLoader',62:'LoadImage',63:'LoadImage',64:'LoadImageMask'});
 if(Object.keys(wordings).length!==Object.keys(raw).length)invalid();
 const graph={};
 for(const [id,kind] of Object.entries(wordings)){
  const n=raw[id],v=n?.inputs;
  if(n?.class_type!==kind||typeof v!=='object'||!v||Array.isArray(v))invalid();
  for(const [key,value] of Object.entries(v)){
   if(!/^[a-z][a-z0-9_.]*$/.test(key)||key==='constructor'||key==='prototype')invalid();
   if(Array.isArray(value)){
    if(value.length!==2||typeof value[0]!=='string'||!Object.hasOwn(wordings,value[0])||!Number.isInteger(value[1]))invalid();
   }else if(!['string','boolean'].includes(typeof value)&&!Number.isFinite(value))invalid();
  }
  if(kind.startsWith('LoadImage')&&!/^[0-9a-f]{32}\.png$/.test(v.image))invalid();
  if(kind==='SaveImage'&&!/^NoctQ_(Ref|Wide)_[0-9a-f]{32}$/.test(v.filename_prefix))invalid();
  graph[id]={class_type:kind,inputs:v};
 }
 let from='1';
 for(const id of [...patches.map(([id])=>id),'6']){
  const link=graph[id].inputs.model;
  if(!Array.isArray(link)||link[0]!==from||link[1]!==0)invalid();
  from=id;
 }
 const asked=refine?{}:job.options??{}; // Somebody may have chosen another sampler or schedule. A picture that is made larger never has one.
 const k=sampledBy(graph),e=graph[words].inputs,lead=graph['39']?.inputs,rest=graph['6'].inputs;
 if(lead&&(lead.model[0]!==(graph['30']?'30':'1')||lead.positive[0]!=='38'||rest.latent_image[0]!=='39'||lead.end_at_step!==rest.start_at_step||
  lead.steps!==rest.steps||lead.cfg!==rest.cfg||lead.sampler_name!==rest.sampler_name||lead.scheduler!==rest.scheduler||![k.seed,(k.seed+2**31)%2**32].includes(rest.noise_seed)))invalid();
 if(typeof e.prompt!=='string'||!e.prompt.trim()||!Number.isInteger(k.seed)||k.seed<0||k.seed>4294967295||
  !Number.isInteger(k.steps)||k.steps<1||k.steps>100||!Number.isFinite(k.cfg)||k.cfg<0||k.cfg>20||
  k.sampler_name!==(asked.sampler||(graph['29']?'er_sde':'euler'))||!!graph['29']!==!!graph['30']||
  graph['29']&&![PAGE.turboLora,'chatrlabs-omni-turbo-8step-fp32.safetensors'].includes(graph['29'].inputs.lora_name)||once&&k.cfg!==1||k.scheduler!==(asked.schedule||'simple')||!(refine?k.denoise>0&&k.denoise<1:k.denoise===1)||
  ![PAGE.unet,'NoctQ_V4_int8_convrot.safetensors','qwen-image-2.1-step90000-FP8-comfy.safetensors'].includes(graph['1'].inputs.unet_name)||
  graph['2'].inputs.clip_name!==PAGE.clip||graph['2'].inputs.type!=='qwen_image'||
  graph['3'].inputs.vae_name!==PAGE.vae||
  job.result?.seed!=null&&k.seed!==job.result.seed||job.result?.steps!=null&&k.steps!==job.result.steps)invalid();
 return graph;
}
// END PURE
function initWorkflowInspector(){
 const dialog=el('workflowInspector'),status=el('graphStatus'),fields=el('graphFields'),save=el('graphDownload');
 let controller=null,link=null,subject=null;
 function clear(){
  controller?.abort();controller=null;subject=null;
  if(link)URL.revokeObjectURL(link);
  link=null;fields.replaceChildren();fields.hidden=true;save.removeAttribute('href');save.hidden=true;
  el('graphOpen').hidden=true;
 }
 dialog.addEventListener('close',clear);
 // A finished picture carries its graph. While it is drawn, ComfyUI has the graph in its queue.
 const drawn=j=>j.status==='done'&&!j.missing&&j.result?.url==='/image/'+j.id;
 const eligible=j=>!!j&&!j.archived_at&&/^[a-f0-9]{32}$/.test(j.id)&&(j.status==='running'||drawn(j));
 function current(j){return eligible(j)&&data.jobs.some(x=>x.id===j.id&&eligible(x))}
 function sync(){if(dialog.open&&subject&&!current(subject)){clear();status.textContent='這筆工作已停止、移除或在垃圾桶。'}}
 async function show(j){
  if(dialog.open)return;
  j=data.jobs.find(x=>x.id===j.id)??j;const made=drawn(j);
  clear();subject=j;status.textContent=made?'正在讀取本次成品的 ComfyUI 工作流…':'正在讀取執行中的 ComfyUI 工作流…';dialog.showModal();
  if(!current(j)){status.textContent='找不到這筆工作可用的本機成品。';return}
  const request=new AbortController();controller=request;
  const timer=setTimeout(()=>request.abort(),12000);
  try{
   const res=await fetch(made?j.result.url:'/api/jobs/'+j.id+'/graph',{signal:request.signal,mode:'same-origin',redirect:'error',cache:'no-store'});
   if(!made&&!res.ok)throw Error((await res.json()).error);
   if(made&&(!res.ok||res.headers.get('Content-Type')?.split(';')[0]!=='image/png'||Number(res.headers.get('Content-Length'))>PNG_MOST))throw Error('成品已移除或 PNG 檔不符合限制。');
   const raw=made?pngPrompt(await res.arrayBuffer()):await res.json();
   if(controller!==request||!dialog.open||!current(j))return;
   const graph=boardGraph(raw,j),k=sampledBy(graph),ref=graph['4'].class_type==='LoadImage';
   const loraOf=id=>graph[id]?graph[id].inputs.lora_name+' · 強度 '+graph[id].inputs.strength_model:'沒有使用';
   const values=[
    ['模型',graph['1'].inputs.unet_name],['CLIP',graph['2'].inputs.clip_name+' · '+graph['2'].inputs.type],
    ['VAE',graph['3'].inputs.vae_name],['畫風 LoRA',loraOf('60')],['加速 LoRA',loraOf('29')],['姿勢控制',graph['61']&&graph['61'].inputs.name+' · 強度 '+graph['65'].inputs.strength],['取樣',k.steps+' 步 · CFG '+k.cfg+' · '+k.sampler_name+' · '+k.scheduler+(k.denoise<1?' · 重畫 '+Math.round(k.denoise*100)+'%':'')],
    ...['30','23','28','22','20','21'].filter(id=>graph[id]).map(id=>[graph[id].class_type,Object.entries(graph[id].inputs).filter(([name])=>name!=='model').map(([name,v])=>name+' '+v).join(' · ')]),
    ['種子',k.seed],['提示詞',graph[ref?'5':'4'].inputs.prompt],...(ref?j.options?.negative?[['不要出現',j.options.negative]]:[]:[['不要出現',graph['4'].inputs.negative_prompt||'不使用']])
   ];
   for(const [name,value] of values){
    const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=name;dd.textContent=value;fields.append(dt,dd);
   }
   fields.hidden=false;
   const notice=j.options?.region_mask?'局部改圖只匯出裁切區的推論節點。原圖、遮罩及回貼請使用回放封裝。':
    ref||graph['5'].class_type==='LoadImage'?'工作流只記錄參考圖檔名。若 ComfyUI 暫存已清除，請重新指定對應的參考圖。':'包含這次生圖的模型、提示詞、取樣與輸出節點。';
   status.textContent=notice+' 修改工作流不會變更工作台預設值。';
   link=URL.createObjectURL(new Blob([JSON.stringify(graph,null,2)],{type:'application/json'}));
   save.href=link;save.download='NoctQ-'+j.id.slice(0,8)+'-workflow.json';save.hidden=false;
   el('graphOpen').hidden=false;
  }catch(e){
   if(controller===request)status.textContent=e.name==='AbortError'?'讀取逾時，請重新開啟。':e.message||'無法讀取工作流。';
  }finally{clearTimeout(timer)}
 }
 el('graphOpen').onclick=()=>{
  if(!subject||!link||!current(subject)){sync();return}
  save.click();
  el('comfyHome').click();
 };
 return {show,sync,can:eligible};
}
const workflowInspector=initWorkflowInspector();
function attachReplay(t,j,container){
 const detail=t.q(), nonce=Symbol();t.replayNonce=nonce;
 detail.ontoggle=()=>{};
 if(showTrash||j.status!=='done'||!j.result||!j.options?.region_mask||j.reference2_url)return;
 let generation=0;
 const refresh=async()=>{
  const current=++generation;
  const prior=container.querySelector('.replay-action');if(prior)prior.remove();
  if(!detail.open)return;
  const headers={'X-NoctQ-Board':'1','X-NoctQ-Replay':'1'},route='/api/jobs/'+j.id+'/replay-package';
  try{
   const r=await fetch(route+'?check=1',{method:'POST',headers});
   if(!r.ok||!detail.open||current!==generation||t.replayNonce!==nonce||!container.isConnected)return;
   const action=btn('下載回放封裝',async()=>{
    action.disabled=true;
    try{const out=await fetch(route,{method:'POST',headers});if(!out.ok)throw Error('回放證據不可用，請稍後重試。');
     const url=URL.createObjectURL(await out.blob()),a=document.createElement('a');a.href=url;a.download='noctq-'+j.id+'-replay.zip';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    }catch(e){err(e.message||'回放封裝下載失敗。');}finally{action.disabled=false;}
   },'button replay-action');container.append(action);
  }catch{}
 };
 detail.ontoggle=refresh;if(detail.open)refresh();
}
// Where nothing is: a sign, what that means, how it goes on, and one button that does something about it. The first sentence is the name.
function emptyPlace(says,path,way){
 const [,head,rest]=says.match(/^((?:「[^」]*」|[^。])*?)。(.*)$/s)??[,says,''],name=document.createElement('strong'),more=document.createElement('span'),box=setIcon(document.createElement('div'),'',path);
 box.removeAttribute('title');box.removeAttribute('aria-label');box.className='empty';name.textContent=head;more.textContent=rest;box.append(name,...more.textContent?[more]:[],...way?[way]:[]);return box;
}
const lookAll=()=>{el('search').value='';el('filter').value='all';draw();caret(el('search'),el('historyClose'));};
function draw(){
 setButton();
 const s=el('search').value,f=el('filter').value;
 const source=showTrash?(data.trash??[]):noctqFolders.rows(s,f); // What lies in another folder is only there for a search.
 let jobs=source.filter(j=>matches([j.prompt,asked(j),saysOf(j)],j.result?.image_path,s)&&(f==='all'||j.status===f||(f==='starred'&&j.starred)||(f==='active'&&['waiting','queued','running'].includes(j.status))));
 // A group takes one place, unless the switch says otherwise, see choose.js. A search or a filter shows every picture that fits, and its number still tells of the group.
 const groups=new Map();
 if(!showTrash){
  if(noctqChoose.piled()&&!s&&f==='all'){const all=families(jobs,noctqFolders.sizes());jobs=all.map(f=>f.shown);for(const f of all)groups.set(f.shown.id,{...f,whole:true});}
  else if(!managing)for(const j of jobs)groups.set(j.id,{size:groupAt(familyOf(j),placeOf(j))});
 }
 const visible=jobs.slice(0,maxRows),target=el('jobs');visibleJobs=visible;bulkUI();visionControls();
 let prev=null;
 for(const j of visible){
  let t=rows.get(j.id);if(!t){t=makeRow(j);rows.set(j.id,t);}
  updateRow(t,j,groups.get(j.id));const box=t.q('.select-job');
  t.q('.select-hit').hidden=!eligible(j);
  const pile=!!groups.get(j.id)?.whole&&groups.get(j.id).size>1,has=noctqChoose.state(j,pile);box.checked=has==='true';box.indeterminate=has==='mixed';t.node.classList.toggle('selected',box.checked);
  box.onchange=()=>{const take=box.checked;if(take)managing=true;void noctqChoose.put([j],pile,take);};
  const next=prev?prev.nextElementSibling:target.firstElementChild;
  if(next!==t.node)target.insertBefore(t.node,next);prev=t.node;
 }
 const keep=new Set(visible.map(j=>'job-'+j.id));
 const words=s.trim(),some=words||f!=='all',none=visible.length?'':!showTrash&&noctqFolders.empty(s,f)||(words?'找不到「'+shorten(words,12)+'」。試試別的字，或看全部的圖。':some?'這一類沒有圖。可以看全部的圖。':showTrash?'垃圾桶是空的。丟掉的圖會先放在這裡，可以還原。':'還沒有圖。送出第一張之後，提示詞和成品會出現在這裡。'),about=none+'\n'+s+'\n'+f,note=[...target.children].find(n=>n.dataset.about===about); // The same words stay, with the button in them.
 for(const n of Array.from(target.children))if(!keep.has(n.id)&&n!==note)n.remove();
 if(none&&!note){const way=!showTrash&&noctqFolders.everywhere(s,f)||some&&btn(words?'清除搜尋':'看全部的圖',lookAll),box=emptyPlace(none,some?SEEK:showTrash?'M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5':FOLDER,way);box.dataset.about=about;target.append(box);}
 renderMore(jobs.length,showTrash?source.length:source.filter(j=>placeOf(j)===noctqFolders.open()).length);
 const known=new Set(everyJob().map(j=>j.id));
 for(const id of rows.keys())if(!known.has(id))rows.delete(id);
markFound();renderReel();noctqFolders.draw();window.noctqBatchView?.sync();window.noctqGroup?.sync();window.noctqDiagnose?.sync();window.noctqDesk?.sync();
 if(imagePreview.open)refreshPreview();
}
// BEGIN PURE
// The same rule as the search on the server: every word, in any order. A plain word is not looked up in the file name.
// A search shows the place that it found. The first lines of long texts are often the same.
function foundIn(words,sent){
 const wanted=el('search').value.toLowerCase().split(/\s+/).filter(Boolean);if(!wanted.length)return words;
 for(const text of [words,sent??'']){const at=text.toLowerCase().indexOf(wanted[0]);if(at>=0)return at>16?'…'+text.slice(at-8):text;}
 return words;
}
// The words of the search, in colour. The text itself stays as it is.
function markFound(){
 if(!globalThis.CSS?.highlights)return;
 const wanted=el('search').value.toLowerCase().split(/\s+/).filter(Boolean).slice(0,8),found=[];
 if(wanted.length)for(const text of [...document.querySelectorAll('#jobs .prompt-preview')].flatMap(e=>[...e.childNodes].map(n=>n.firstChild??n))){
  const low=text.data.toLowerCase();if(low.length!==text.data.length)continue;
  for(const w of wanted)for(let at=low.indexOf(w);at>=0;at=low.indexOf(w,at+w.length)){const r=new Range();r.setStart(text,at);r.setEnd(text,at+w.length);found.push(r);}
 }
 if(found.length)CSS.highlights.set('found',new Highlight(...found));else CSS.highlights.delete('found');
}
function matches(texts,path,query){
 const file=String(path??'').split(/[\\/]/).at(-1).toLowerCase();
 return query.toLowerCase().split(/\s+/).filter(Boolean).slice(0,8).every(w=>texts.some(t=>t.toLowerCase().includes(w))||/[\d_.]/.test(w)&&file.includes(w));
}
// The server knows which pictures belong together and how many they are, see noctq_family.py. Here only some of them may be loaded.
const covers=new Map(),takeCovers=answer=>{for(const [key,list] of Object.entries(answer.covers??{}))covers.set(key,list);};
const coverFor=f=>coverOf(f.all,covers.get(f.id+'/'+placeOf(f.shown)),new Set((data.trash??[]).map(j=>j.id)));
// The tile of a group, cut into as many parts as there are pictures to show. wanted: the address of the small picture of one of them.
function cutCover(list,shape,wanted){
 const box=document.createElement('span');box.className='mosaic n'+list.length+(shape?.[1]>shape?.[0]?' tall':'');
 for(const j of list){const x=document.createElement('img');x.alt='';x.draggable=false;x.dataset.id=j.id;setThumb(x,wanted(j.result),j.result.url);showClear(x,j.result);box.append(x);}
 return box;
}
// Which picture of a cut tile this is. Where a part is too small to be meant, as in the strip, the tile stands for its newest one.
function partAt(node){const x=node instanceof Element?node.closest('.mosaic>[data-id]'):null,r=x?.getBoundingClientRect();return r&&Math.min(r.width,r.height)>=44?x.dataset.id:'';}
// A mouse opens the picture that it is on. A finger and the keyboard open the one that the tile stands for. The page may have to ask for an older one first.
async function pressedPart(e,j){
 const id=e.detail&&e.pointerType==='mouse'?partAt(e.target):'',known=()=>data.jobs.find(x=>x.id===id&&!x.archived_at);if(!id||id===j.id)return j;
 if(!known())try{await wholeFamily(familyOf(j),placeOf(j));}catch(e){toastError(reason(e,'請稍後再試。'));return null;}
 return known()??j;
}
// The cards of the library, with the one that was pressed in the place of its group.
const cardsWith=(shown,j)=>()=>j.id===shown.id?visibleJobs:visibleJobs.map(x=>x.id===shown.id?data.jobs.find(k=>k.id===j.id)??x:x);
const familyOf=j=>j.family??j.id,placeOf=j=>j.folder??'',everyJob=()=>[...data.jobs,...(data.trash??[])];
// Newest first in, newest first out. The newest finished picture is the cover of its group. Else it is one that is drawn, and a failed try comes last.
function families(jobs,counts=null){
 const found=new Map(),going=j=>['waiting','queued','running'].includes(j.status);
 for(const j of jobs){const id=familyOf(j);found.has(id)?found.get(id).push(j):found.set(id,[j]);}
 return [...found].map(([id,all])=>({id,all,shown:all.find(j=>j.result&&!j.missing&&!j.result.behind)??all.find(j=>j.result&&!j.missing)??all.find(going)??all[0],busy:all.find(going)??null,size:counts?counts[id]??1:all.length}));
}
// The pictures that stand in the tile of one group: the newest four that are drawn, in the order they were made. all: what the page has of
// the group. kept: what the server told of it, because older ones can be far down the list. gone: the ids in the trash.
function coverOf(all,kept=[],gone=new Set()){
 const by=new Map();for(const j of [...kept,...all])if(j.result&&!j.missing&&!j.archived_at&&!gone.has(j.id))by.set(j.id,j);
 return [...by.values()].sort((a,b)=>a.created<b.created?-1:a.created>b.created?1:(a.nth??0)-(b.nth??0)||(a.id<b.id?-1:1)).slice(-4);
}
// Every picture of one group, oldest first.
const familyIds=(jobs,id)=>jobs.filter(j=>familyOf(j)===id).map(j=>j.id).reverse();
// Which way a list of pictures runs. 1: the later one comes next, as in a set, which begins with its first. -1: it stands before, as on the wall, which begins with the newest. Pictures without a time stand as they are meant to be read.
const onwards=all=>{const a=all[0],z=all.at(-1);return a&&(a.created!==z.created?a.created>z.created:(a.nth??0)!==(z.nth??0)?(a.nth??0)>(z.nth??0):a.id>z.id)?-1:1;};
// The rows that sort after the newest page, newest first. A row that a newer one pushed off that page is kept.
function pastPage(rows,page,key){
 const last=page.at(-1),seen=new Set(page.map(j=>j.id));
 const after=(a,b)=>a[key]<b[key]||a[key]===b[key]&&a.id<b.id;
 return !last?[]:rows.filter(j=>!seen.has(j.id)&&seen.add(j.id)&&after(j,last)).sort((a,b)=>after(a,b)?1:-1);
}
// END PURE
// How many of a group are at one place, and at all of them. '' is the place of the finished ones, else it is a folder, see folders.js.
const groupAt=(id,place='')=>data.spread?.[id]?data.spread[id][place]??0:place?noctqFolders.sizes(place)[id]??1:data.families?.[id]??1;
// Which one of its group a picture is, counted from the oldest as everywhere, and how many lie there. null for one that stands alone.
const newerFirst=(a,b)=>a.created<b.created?1:a.created>b.created?-1:a.id<b.id?1:a.id>b.id?-1:0; // As the workbench sorts them. The base of the next change may stand at the end of the list, and once more in it.
const turnOf=j=>{const b=data.batch;if(b?.total>1&&b.ids?.includes(j.id))return [b.ids.indexOf(j.id)+1,b.total];const size=groupAt(familyOf(j),placeOf(j)),all=size>1?data.jobs.filter(o=>familyOf(o)===familyOf(j)&&placeOf(o)===placeOf(j)):[],at=all.some(o=>o.id===j.id)?new Set(all.filter(o=>newerFirst(o,j)<0).map(o=>o.id)).size:-1;return at<0||at>=size?null:[size-at,size];}; // While a series is drawn, all that were asked for count, as on the way back.
const groupAll=(id,place)=>data.spread?.[id]?Object.values(data.spread[id]).reduce((a,b)=>a+b,0):groupAt(id,place);
// Rows loaded beyond the newest page of the history and of the trash.
const pastRows=(key,more,size)=>({key,more,size,rows:[],query:'',left:null,cursor:Object.create(null)});
const past={jobs:pastRows('created','has_more','recent'),trash:pastRows('archived_at','trash_more','recent_trash')};
let olderBusy=false;
const firstPage=name=>(data[name]??[]).filter(j=>name==='trash'||!j.folder).slice(0,data[past[name].size]);
// What was just thrown away or brought back is in its new place at once. The server hears of one after the other, so a press never waits for the one before it.
const onTheWay=new Map(); // {id: {from: the list it leaves, to: the one it comes to, row: as it stands there, if that is known}}
let atWork=0,lastSent=Promise.resolve();
function asMoved(next,every=false){
 if(!onTheWay.size)return next;
 const out={...next};
 for(const [name,{key,more}] of Object.entries(past))if(next[name]){
  const after=(a,b)=>a[key]<b[key]||a[key]===b[key]&&a.id<b.id,last=next[name].at(-1),older=j=>!every&&next[more]===true&&!!last&&after(j,last); // Those are among the rows beyond this page, see sendOff().
  const stay=next[name].filter(j=>onTheWay.get(j.id)?.from!==name),here=new Set(stay.map(j=>j.id));
  const come=[...onTheWay.values()].filter(({to,row})=>to===name&&row&&(every||!row.folder&&!older(row))&&!here.has(row.id)).map(({row})=>row);
  out[name]=come.length?[...stay,...come].sort((a,b)=>after(a,b)?1:-1):stay;
 }
 return out;
}
// The canvas stays as it is until the server has answered.
function sendOff(ids,from,rows=[]){
 const to=from==='jobs'?'trash':'jobs',marks=new Map();
 for(const id of ids){const row=rows.find(j=>j.id===id),mark={from,to,row};marks.set(id,mark);onTheWay.set(id,mark);if(row?.folder&&to==='jobs')noctqFolders.keep([row]);else if(row)past[to].rows.push(row);}
 data.recent||=1;data.recent_trash||=1; // as again() in folders.js
 data=withOlder({...data,jobs:firstPage('jobs'),trash:firstPage('trash')});draw();return marks;
}
// marks: what sendOff() gave. A later press may have sent the same picture on its way again, and then only that one says where it is.
const atItsPlace=(marks,ids=[...marks.keys()])=>{for(const id of ids)if(marks.has(id)&&onTheWay.get(id)===marks.get(id))onTheWay.delete(id);};
function putBack(marks,from,rows){
 const ids=[...marks].filter(([id,mark])=>onTheWay.get(id)===mark).map(([id])=>id);if(from==='trash')forget(ids);
 if(ids.length)atItsPlace(sendOff(ids,from==='jobs'?'trash':'jobs',rows));listingTag=null;listingBody=null;void poll();
}
function oneByOne(work){archiving=true;atWork++;bulkUI();lastSent=lastSent.then(work).catch(console.error).finally(()=>{if(!--atWork){archiving=false;bulkUI();}});return lastSent;}
function withOlder(next){
 const told=next;next=asMoved(next);const out={...next};
 for(const [name,side] of Object.entries(past)){
  const page=next[name]??[],other=new Set((next[name==='jobs'?'trash':'jobs']??[]).map(j=>j.id));
  if(next[side.more]!==true)Object.assign(side,pastRows(side.key,side.more,side.size));
  else side.rows=pastPage([...firstPage(name),...side.rows],told[name]??[],side.key).filter(j=>!other.has(j.id)); // The page ends where the server says, also when its last row has just left.
  out[side.size]=page.length;out[name]=[...page,...side.rows];
 }
 const all=asMoved(noctqFolders.join(out),true);asPressed(all.jobs);return all;
}
// Every picture of a group. The older ones may not have been loaded yet.
async function wholeFamily(id,place=null){
 const all=()=>data.jobs.filter(j=>familyOf(j)===id),here=()=>place===null?all():all().filter(j=>placeOf(j)===place);
 if(all().length>=groupAll(id,all().map(placeOf).find(Boolean)))return here();
 const r=await fetch('/api/families/'+id,{cache:'no-store',signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error('讀不到這組較早的圖，請稍後再試。');
 const {jobs}=await r.json(),have=new Set(data.jobs.map(j=>j.id));past.jobs.rows.push(...jobs.filter(j=>!have.has(j.id)&&!j.folder));noctqFolders.keep(jobs);
 data=withOlder({...data,jobs:firstPage('jobs'),trash:firstPage('trash')});draw();
 return here();
}
function forget(ids){for(const side of Object.values(past))side.rows=side.rows.filter(j=>!ids.includes(j.id));}
const onlyStars=()=>!showTrash&&el('filter').value==='starred';
const wantedRows=()=>(onlyStars()?'★ ':'')+el('search').value.trim();
const sideNow=words=>showTrash?past.trash:noctqFolders.side(words)??past.jobs;
function renderMore(found,total){
 const s=wantedRows(),side=sideNow(s),more=(side.has??data[side.more])===true&&(side.query!==s||side.left!==false),button=el('more'),note=el('moreNote');
 const local=found>maxRows;
 button.hidden=!local&&!more;button.disabled=olderBusy;
 button.textContent=olderBusy?'載入中…':local?'顯示更多':onlyStars()?'找出更早的收藏':s?(showTrash?'搜尋整個垃圾桶':side.all?'搜尋整個資料夾':'搜尋全部記錄'):'載入更早的記錄';
 const all=showTrash?data.trash_count:side.all??data.count;note.hidden=local||!more||!Number.isInteger(all);
 note.textContent='已載入 '+total+' / '+all+' 筆。';
 endWatch.unobserve(button);endWatch.observe(button); // It tells anew whether the end is near, for the list may still be short.
}
// Whoever comes near the end of the list gets its next part without a press. The button stays for the keyboard, and for when a part failed or brought nothing to see.
let endStuck=null,endTimer=0;
const listNow=()=>[showTrash,noctqFolders.open(),el('filter').value,wantedRows()].join('\n');
const endWatch=new IntersectionObserver(seen=>{
 if(!seen.at(-1).isIntersecting){clearTimeout(endTimer);endTimer=0;endStuck=null;return;} // Whoever comes back to the end tries again.
 if(!endTimer&&!olderBusy&&endStuck!==listNow())endTimer=setTimeout(()=>{endTimer=0;if(endStuck!==listNow())void goOn(true);},el('search').value.trim()?300:0); // The words of a search are typed first.
},{root:el('history'),rootMargin:'0px 0px 100%'});
async function goOn(quiet=false){
 if(olderBusy||el('more').hidden)return;
 const list=listNow(),had=visibleJobs.length,side=sideNow(wantedRows());
 if(el('more').textContent==='顯示更多'){maxRows+=24;draw();}else await loadOlder({quiet});
 endStuck=visibleJobs.length>had||sideNow(wantedRows())!==side?null:list; // A search goes on in the folders when the finished ones have no more.
}
// plain: for the wall. It goes on below the finished pictures, whatever the library looks for.
async function loadOlder({plain=false,quiet=plain}={}){
 if(olderBusy)return;
 olderBusy=true;clearTimeout(olderRest);olderRest=0;const trash=showTrash&&!plain,q=plain?'':wantedRows(),words=plain?'':el('search').value.trim(),starred=!plain&&onlyStars(),name=trash?'trash':'jobs',side=plain?past.jobs:sideNow(q);
 if(q!==side.query){side.query=q;side.left=null;}
 const began=side.cursor[q];let base=began??(q?null:side.folder?side.last:firstPage(name).at(-1)),fresh=[],left=true,placed;
 draw();
 try{while(!fresh.length&&left){ // A page that is here already is passed over.
  const r=await fetch('/api/jobs?'+new URLSearchParams({...(base?{before:base.id}:{}),...(words?{q:words}:{}),...(starred?{starred:'1'}:{}),...(trash?{trash:'1'}:{}),...(side.folder?{folder:side.folder}:{})}),{cache:'no-store',signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw Error('讀不到更早的記錄，請稍後再試。');
  const page=await r.json();takeCovers(page);const found=page[name],have=new Set(data[name].map(j=>j.id));fresh=found.filter(j=>!have.has(j.id));
  base=found.at(-1)??base;left=page[side.more]===true&&found.length>0;placed=page.placed;if(side.folder)noctqFolders.keep(fresh,page.groups);else side.rows.push(...fresh);
  }
  if(side.query===q&&side.cursor[q]===began){side.cursor[q]=base;side.left=left;olderLost=0;} // Else this list was begun anew meanwhile, see folders.js.
  data=withOlder({...data,jobs:firstPage('jobs'),trash:firstPage('trash')});noctqFolders.loaded(placed);
  if(!fresh.length&&!left&&!quiet)toast('沒有更早的記錄了。');
 }catch(e){
  if(!plain)toastError(reason(e,'請稍後再試。'));
  else{if(!olderLost++)toastError('較早的圖沒有載完，幾秒後會自己再試。');olderRest=setTimeout(()=>{olderRest=0;draw();wallAsks();noctqHome.asks();},Math.min(30,3*olderLost)*1000);}
 }
 finally{olderBusy=false;if(!plain)maxRows+=24;draw();if(plain){wallAsks();noctqHome.asks();}}
}
let styleFillAvailable=false;
let lastBoardRead=0,hardware=null,cardSilent=false,metricsBusy=false,metricsNext=0,translatingStyle=false;
// Estimate only the operation measured. No countdown while the server is stale.
const etaKey=kind=>'noctq.vision-seconds.v1.'+kind+(otherHelper()?'.'+helper.value:'')+(helperThinks()?'.'+helperThinks():'');
let sampleRun=null,visionKind='',visionTypical=null;
// BEGIN PURE
function medianDuration(values){
 const list=values.filter(x=>Number.isFinite(x)&&x>0).sort((a,b)=>a-b);
 const m=Math.floor(list.length/2);
 return !list.length?null:list.length%2?list[m]:(list[m]+list[m-1])/2;
}
// What earlier jobs of one kind took, wait for the card left out: the whole job, one step, and what follows the last step.
// more: older jobs of the kind. Three kinds of pictures take different times, so each has a number of its own: right after its words were written (new),
// with other words that were ready (ready), and with the same words as the picture before (same). first: loading the writer and one text. next: one more text.
function jobPace(jobs,more=jobs){
 const rows=jobs.map(j=>({t:j.result?.timing,steps:j.result?.steps,seconds:j.result?.seconds})),number=x=>Number.isFinite(x)?x:0;
 const after=t=>number(t.decode)+number(t.save)+number(t.composite)+number(t.check);
 const all=more.map(j=>{const t=j.result?.timing;return {t,as:t?.write>0?'new':t?.words??'same',draw:t?.total>0?t.total-number(t.wait)-number(t.write):j.result?.seconds};});
 const drawn=as=>medianDuration(all.filter(r=>r.as===as).slice(0,5).map(r=>r.draw)),fresh=drawn('new'),ready=drawn('ready'),same=drawn('same');
 const wrote=all.filter(r=>r.as==='new').map(r=>r.t),first=number(medianDuration(wrote.slice(0,5).map(t=>t.write-number(t.more))));
 const draw={new:fresh??ready??same,ready:ready??fresh??same,same:same??ready??fresh};
 return {first,next:medianDuration(wrote.filter(t=>t.texts>1).slice(0,5).map(t=>t.more/(t.texts-1))),draw,total:draw.new&&draw.new+first,
  sample:medianDuration(rows.map(r=>number(r.t?.sample))),step:medianDuration(rows.map(r=>r.t?.sample>0&&r.steps>0?r.t.sample/r.steps:NaN)),
  tail:medianDuration(rows.map(r=>r.t?after(r.t):NaN))??(rows.some(r=>r.t)?0:null)}; // Measured as nothing is not the same as never measured.
}
// So many pictures, each with words of its own. A large model writes several before it leaves the card, see WRITTEN_AT_ONCE and WRITTEN_WITHIN on the server.
// text: what one more text takes when nobody has measured it yet.
const nextText=(pace,text)=>pace.next??Math.min(pace.first,text);
const textsAtOnce=(large,next)=>large?Math.min(8,1+Math.ceil(45/Math.max(next,1))):1;
function ownSeconds(pace,pictures,large,text){
 const next=nextText(pace,text),loads=Math.ceil(pictures/textsAtOnce(large,next));
 return loads*(pace.draw.new+pace.first)+(pictures-loads)*(pace.draw.ready+next);
}
// What follows the picture of the moment. further: this one is still at its words, so a large model writes for the others too before it leaves. counted: its own time holds those texts already.
function restSeconds(pace,b,large,further,text,counted=false){
 if(!b.vary)return b.left*pace.draw.same;
 const next=nextText(pace,text),ready=b.left-b.texts,now=further?Math.min(b.texts,Math.max(0,textsAtOnce(large,next)-1-ready)):0;
 return (ready+now)*pace.draw.ready+(counted?0:now*next)+ownSeconds(pace,b.texts-now,large,text);
}
// One countdown for the whole job. A new estimate makes it faster or holds it still. It goes up only when it was far off.
function steadyLeft(held,id,target,now){
 if(!Number.isFinite(target))return held?.id===id?{...held,left:Math.max(0,(held.end-now)/1000)}:null;
 if(held?.id!==id||!Number.isFinite(held?.end))return {id,at:now,end:now+target*1000,left:target};
 const passed=Math.max(0,(now-held.at)/1000),left=(held.end-now)/1000,gap=target-left;
 const change=gap>Math.max(10,.6*Math.max(left,0))?gap:gap>0?Math.min(gap,passed):Math.max(gap,-passed);
 return {id,at:now,end:held.end+change*1000,left:Math.max(0,left+change)};
}
function roundLeft(seconds){
 const step=seconds>120?30:seconds>60?10:seconds>30?5:1;
 return Math.max(1,Math.ceil(seconds/step-.2)*step);
}
function formatDuration(seconds){
 const n=Math.max(1,Math.ceil(seconds));
 return n<60?n+' 秒':n>=3600?Math.floor(n/3600)+' 小時 '+Math.floor(n%3600/60)+' 分':Math.floor(n/60)+' 分 '+String(n%60).padStart(2,'0')+' 秒';
}
// The time that a long run still takes. Near its end every second counts, before that nobody wants to see them.
function longLeft(seconds){
 if(seconds<600)return formatDuration(roundLeft(seconds));
 const n=Math.round(seconds/60);return n<60?n+' 分鐘':Math.floor(n/60)+' 小時'+(n%60?' '+n%60+' 分':'');
}
// A curve in a box of 100 by 40. It grows to the right, up to the last step. at: where its points are. low, high: the ends of its scale.
function curveOf(points,total){
 const low=Math.min(...points.map(p=>p[1])),high=Math.max(...points.map(p=>p[1])),span=high-low||1,shift=high===low?.5:0;
 const at=points.map(([step,value])=>[step/total*100,4+32*(1-(value-low)/span-shift)].map(n=>+n.toFixed(2)));
 const line='M'+at.map(p=>p.join()).join('L');
 return {line,under:line+'V40H'+at[0][0]+'Z',at,low,high};
}
// The place in the list of the point that is closest to this step.
const nearestPoint=(points,step)=>points.reduce((best,p,n)=>Math.abs(p[0]-step)<Math.abs(points[best][0]-step)?n:best,0);
// What stands in the place of a trial picture that is not there: whether it will come by itself, and when.
function trialNote(run,next,{file,steps}){
 if(!run?.going||run.stopping||!['train','try'].includes(run.step))return next==='try'?'沒畫成，按「試畫比較」補畫':'還沒畫';
 if(file&&run.phase!=='try'&&!(run.version&&file.includes('-v'+run.version+'-')))return '還沒畫'; // The result of an earlier training.
 if(run.trying===steps)return '正在畫這一份';
 return file&&run.phase==='train'&&(run.done>steps||run.trying===0)?'還沒畫，訓練完會自動補畫':'還沒畫，輪到就會自動畫';
}
// END PURE
function recentVision(kind){
 try{
  const rows=JSON.parse(localStorage.getItem(etaKey(kind))||'[]');
  if(Array.isArray(rows))return rows.filter(x=>Number.isFinite(x)&&x>=1&&x<=800).slice(-5);
 }catch{}
 return [];
}
function recordVision(seconds){
 if(!visionKind||!Number.isFinite(seconds)||seconds<1||seconds>800)return;
 try{localStorage.setItem(etaKey(visionKind),JSON.stringify([...recentVision(visionKind),Math.round(seconds)].slice(-5)));}catch{}
}
// expand: the longer text is still to be written. expanded: it is there. Both cost the same time, so a job keeps its kind.
const wrote=j=>!!(j.options?.expanded||j.options?.expand);
const kindOf=j=>JSON.stringify([!!j.options?.fine,...(j.options?.sampler||j.options?.schedule?[j.options.sampler??'',j.options.schedule??'']:[]),!!j.options?.refine,!!j.options?.extend,j.options?.backdrop||'',!!j.reference_url,j.helpers?.length||0,j.options?.helper_size||'',!!j.options?.region_mask,!!j.options?.pose,j.options?.preset,j.options?.size||null,isOwn(j.options?.aspect)?'own':j.options?.aspect||'16:9',wrote(j),wrote(j)&&j.options.helper||'',wrote(j)&&j.options.think||'',wrote(j)&&j.options.detail||'',!!j.options?.turbo,!!j.options?.style_ref+!!j.options?.style_ref2]);
function pairSeconds(times,preset,base,helped){
 const points=times.pair[preset];
 return points&&base?.[0]>0?measuredPair(points,editSide(presets[preset],...base,helped)):null;
}
const measuredSeconds=()=>{const s=usualSeconds();return s&&Math.round(s*longer({fine:fineNow(),turbo:turboNow(),...noctqWays.add({})},!usesText()));};
function usualSeconds(){
 const times=turboNow()?MEASURED.turbo:MEASURED;
 if(usesText())return times[sentPictures().length?'like':'text'][preset.value];
 const points=times.edit[preset.value],own=baseSize();
 if(slots[1]){
  const known=pairSeconds(times,preset.value,own,'original');
  return known&&Math.round((regionFile?.pose?POSED:1)*known);
 }
 const grown=extendTo()&&extendSize(presets[preset.value],...own,extendTo());
 return points&&Math.round((regionFile?.pose?POSED:1)*measuredEdit(points,grown?Math.sqrt(grown[0]*grown[1]):editSide(presets[preset.value],...own)));
}
const showPace=()=>{const s=taskSteps.expected(),lease=hardware?.lease,waits=lease?.state==='busy'&&(!lease.mine||lease.task==='chat');noctqHow.pace(waits?'等待顯卡':s?taskSteps.about(s):'',!waits&&!!s&&taskSteps.many()>1);}; // Nobody knows how long the work of another program takes.
function plannedJob(){
 const edit=!usesText();
 return {reference_url:edit,helpers:edit&&slots[1]?[slots[1]]:[],options:{helper_size:edit&&slots[1]?'original':undefined,region_mask:edit&&!!regionFile,pose:edit&&!!regionFile?.pose,preset:preset.value,extend:extendTo(),backdrop:backdropNow(),aspect:edit?null:aspectNow(),expanded:willWrite(),helper:otherHelper()?helper.value:undefined,think:helperThinks(),detail:lengthNow()==='usual'?undefined:lengthNow(),turbo:turboNow(),...(proofs()&&engineOf(helper.value)==='basalt'&&!backdropNow()?{proof:true}:{}),...(fineNow()?{fine:true}:{}),...noctqWays.add({}),style_ref:sentPictures().length>0,style_ref2:sentPictures().length>1}};
}
function paceOf(job){
 const kind=kindOf(job);
 const same=data.jobs.filter(j=>j.status==='done'&&j.result?.seconds>0&&kindOf(j)===kind);
 return jobPace(same.slice(0,5),same);
}
const furtherWords=job=>!!job.options?.expanded&&/^(補寫|校對描述，)第/.test(job.stage||'');
const plainWriting=detail=>writingTime(detail,'builtin');
let countdown=null,startedAt=null,batchCountdown=null;
// For the first job of a kind: the times of another card, better than no number. drawnFor: without the writing.
function drawnFor(job){
 const o=job.options??{},helps=job.helpers?.length||0,times=o.turbo?MEASURED.turbo:MEASURED,pair=job.reference_url&&helps;
 // The size follows the base picture. Where that one is not known, there is no number, as before sending.
 const base=pair&&(sentWords.get(job.id)?.base??data.jobs.find(j=>j.id===o.previous)?.result?.size);
 const row=pair?pairSeconds(times,o.preset,base,o.helper_size||'small'):times[job.reference_url?'edit':helps?'like':'text']?.[o.preset];
 return !row||helps>1||o.refine||o.extend?null:Math.round(longer(o,!!job.reference_url)*(o.pose?POSED:1)*(Array.isArray(row)?row.at(-1)[1]:row));
}
function measuredFor(job){
 const drawn=drawnFor(job),o=job.options??{};
 return drawn==null||wrote(job)&&o.helper==='clip'?null:drawn+(wrote(job)?writingTime(o.detail,o.helper??'builtin')+(o.proof?PROOF_TIME:0):0);
}
// Seconds until the picture is there, or null when nothing is known yet. The list of the steps shows the same work, so its time counts wherever there is one.
function secondsLeft(job,now){
 const left=job.way&&!job.way.over?taskSteps.remains(taskSteps.of(job)):null;if(left!=null)return left;
 const {step,total}=job,usual=paceOf(job),stage=job.stage||'',tail=usual.tail??3;
 if(step>0&&total>=step&&stage==='取樣中'){
  if(sampleRun?.id!==job.id||step<sampleRun.last)sampleRun={id:job.id,first:step,from:now,last:step,at:now};
  const r=sampleRun;
  if(step>r.last){r.last=step;r.at=now;}
  // The first steps say little, because the list arrives once a second or less.
  const own=r.last-r.first>=2?(r.at-r.from)/1000/(r.last-r.first):null,pace=own&&usual.step?(own+usual.step)/2:own??usual.step;
  return pace?Math.max(0,pace*(total-step)-Math.min(pace,(now-r.at)/1000))+tail:null; // A step that takes longer than usual does not use up the time of the others.
 }
 if(/解碼|儲存|貼回|檢查成品/.test(stage))return Math.min(tail,countdown?.id===job.id?Math.max(0,(countdown.end-now)/1000):tail);
 const before=usual.total?startedAt.written?usual.draw[startedAt.written]:usual.total:job.id===data.active&&measuredFor(job);
 return before?Math.max((usual.sample??0)+tail,before-(now-startedAt.at)/1000):null;
}
function samplingEstimate(job,now){
 if(!job||!['running','queued'].includes(job.status)){sampleRun=countdown=startedAt=null;return '';}
 if(job.status==='queued'){countdown=null;return '排隊中';}
 const elapsed=(now-Date.parse(job.created))/1000,used=elapsed>=1?'已用 '+formatDuration(elapsed):'';
 // The wait for the card belongs to someone else's work, so the clock of this job starts after it.
 if(splitStage(job.stage).detail){countdown=null;startedAt={id:job.id,at:now};return [used,'輪到後會自動開始'].filter(Boolean).join(' · ');}
 // A large model writes for the next pictures too. How many it manages is not known, so without a plan this picture counts down after that.
 if(furtherWords(job)&&!job.way){countdown=null;startedAt={id:job.id,at:now,written:'new'};return used;}
 if(startedAt?.id!==job.id)startedAt={id:job.id,at:Math.min(now,Date.parse(job.created)||now),written:candidates?.current===job.id&&candidates.id!==job.id&&!job.options?.expand?candidates.vary?'ready':'same':job.words??null};
 countdown=steadyLeft(countdown,job.id,secondsLeft(job,now),now);
 return !countdown?used||'正在準備':countdown.left<1.5?'快好了':'約剩 '+formatDuration(roundLeft(countdown.left));
}
let stopPending=false,settledAt=0;
// What the box held when it was sent. When that job is stopped or fails, it is put back, unless something new is in the box.
const sentWords=new Map();
let givenBack='';
// known: the job as the page last saw it. A job that left the line can be gone from the list before the answer is here.
function giveBack(id,batch,known){
 const job=data.jobs.find(j=>j.id===id)??known,o=job?.options??{},sent=sentWords.get(id)??sentWords.get(batch)??null;
 // Into the box of its own kind, wherever somebody is by now.
 const box=job&&studio.box(sent?.kind??purpose(job)),here=box?.kind===studio.kind();
 if(!job||box.text.trim()||!sent&&(o.refine||o.redraw_of||o.extend_only||o.cutout_only||o.style_only))return false;
 // Nobody asked for a failure, so settings that were changed since then stay.
 const failed=job.status==='failed'&&!wasStopped(job),text=sent?sent.text:asked(job),came=sent?sent.guests:cameWith(job),same=!failed||sent?.revision===box.revision,mark=sent?sent.written:o.expanded||o.expand?noctqPaper.markOf(job):{...noctqPaper.markOf(job),text};
 if(!same&&!text.trim())return false;
 if(here){
  touchComposer();if(!slots[0]&&o.previous){const j=data.jobs.find(x=>x.id===o.previous&&x.result);if(j)draftBox.base(j);}
  if(sent&&same){art=sent.art;artPicked=true;if(box.kind==='new')noctqPlaces.put(sent.places);if(sent.slots[0]===slots[0]){size.value=sent.size;backdrop=sent.backdrop;}}
  written=mark;guests=came;prompt.value=text;
 }else studio.lay({text,written:mark,guests:came,...(!box.slots[0]&&o.previous?{wants:{id:o.previous,since:0}}:{}),...(sent&&same&&sent.slots[0]===box.slots[0]?{size:sent.size,backdrop:sent.backdrop}:{})});
 if(sent&&same){quantity.value=sent.quantity;if(sent.seed&&!testSeed.value){testSeed.value=sent.seed;noctqChain.borrow(true);}}
 controls(true);count();save();setButton();givenBack=id;
 if(failed)toast(!text.trim()?'設定已放回。':here?'提示詞已放回輸入框。':box.kind==='new'?'你寫的字留在主畫面。':'你寫的字留在那張圖。');
 else if(job.status==='failed'&&data.active!==id)island?.ended(job); // The list was faster than the answer to the stop.
 return true;
}
// The words of an earlier job, as they were typed. The settings stay as they are now.
function sayAgain(j){
 if(!j)return;
 const sent=sentWords.get(j.id),text=sent?.text||asked(j),o=j.options??{};
 if(!text||prompt.value===text)return;
 replacePrompt(text,'已放回輸入框。',sent?sent.written:o.expanded||o.expand?noctqPaper.markOf(j):{...noctqPaper.markOf(j),text},sent?sent.guests:cameWith(j));if(caret())prompt.setSelectionRange(text.length,text.length);
}
const lastWords=()=>data.jobs.find(j=>asked(j)&&!j.options?.redraw_of&&!j.options?.refine&&!j.options?.style_only&&!supplied(j));
function renderStop(){
 const button=el('emergencyStop'),status=data.stop;
 button.hidden=!status;
 button.disabled=stopPending||!!status?.requested;
 const label=el('stopLabel'),text=stopPending?'請求停止…':status?.requested?'等候確認…':'停止';
 if(label.textContent!==text)label.textContent=text;
 const message=el('stopMessage');
 message.hidden=!status?.problem;
 message.textContent=status?.problem||'';
}
el('emergencyStop').onclick=async()=>{
 const target=data.stop?.key,batch=data.batch?.id;
 if(!target||stopPending||data.stop.requested)return;
 stopPending=true;renderStop();
 try{
  const response=await fetch('/api/stop',{method:'POST',signal:AbortSignal.timeout(7000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({key:target})});
  const result=await response.json();
  if(!response.ok||!result.requested)throw Error(result.error||'未確認停止，請查看目前狀態。');
  if(data.stop?.key===target)data.stop.requested=true;
  giveBack(target,batch);{const j=data.jobs.find(j=>j.id===target);if(j&&!batch&&studio.current()===target&&studio.place()?.at==='one'&&(sentWords.get(target)?.kind??purpose(j))==='new')studio.goFor('new');} // Its words are there. Whoever looks at something else stays.
 }catch(e){
  toastError('停止沒有成功。'+reason(e,'請查看目前狀態。'));
 }
 finally{stopPending=false;renderStop();listingTag=null;listingBody=null;void poll();}
};
let releasing=false;
el('gpuRelease').onclick=async()=>{
 if(releasing)return;releasing=true;showRuntime();
 try{
  const r=await fetch('/api/gpu-release',{method:'POST',signal:AbortSignal.timeout(20000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:'{}'});
  const reply=await r.json();if(!r.ok)throw Error(reply.error||'沒有釋出顯卡，請稍後再試。');
  if(hardware){hardware.lease=reply.lease;hardware.at=Date.now();}
  toast(reply.lease?.mine?'顯卡仍在使用中，請稍後再試。':'已釋出顯卡。下次使用會重新載入模型。');
 }catch(e){toast(e.name==='TimeoutError'?'等候釋出逾時，請查看顯卡狀態。':e.message);}
 finally{releasing=false;metricsNext=0;showRuntime();void refreshHardware();}
};
// Ollama unloads the model and goes on running. A reading from before that still names it, so it does not count any more.
let freeing=false,outsideGone=0;
const outsideNow=()=>hardware?.outside&&!(Date.parse(hardware.sampled_at)<outsideGone)?hardware.outside:null;
async function freeOutside(){
 if(freeing)return;freeing=true;showRuntime();
 try{
  const r=await fetch('/api/gpu-release',{method:'POST',signal:AbortSignal.timeout(20000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:'{"outside":true}'});
  const reply=await r.json();if(!r.ok)throw Error(reply.error||'它沒有讓出顯卡，請稍後再試。');
  if(reply.released)outsideGone=Date.now();
  toast(reply.released?'已讓出顯卡。Ollama 沒有被關閉。':'它還在回答，答完就會讓出。');
 }catch(e){toastError(reason(e,'請稍後再試。'));}
 finally{freeing=false;metricsNext=0;showRuntime();void refreshHardware();}
}
el('outsideFree').onclick=freeOutside;
// The note about the memory is one line. A press shows the rest of it, and it can be put away until the memory runs out again. The round button keeps its sign.
let memoryRead=false;
el('memoryMore').onclick=()=>el('memoryMore').setAttribute('aria-expanded',String(el('memoryMore').getAttribute('aria-expanded')!=='true'));
el('memoryClose').onclick=()=>{memoryRead=true;el('memoryNote').hidden=true;};
let loud=false; // The card works hard. It takes more to become so than to stay so, or the word would change to and fro.
// A button that is pressed keeps the focus while it waits. When it goes away, the card gets the focus, so nobody has to begin at the top again.
function cardButton(id,gone,waits){
 const b=el(id);if(gone&&!b.hidden&&document.activeElement===b)el('isleCard').focus({preventScroll:true});
 b.hidden=gone;b.setAttribute('aria-disabled',String(waits));
}
function showRuntime(wallDone=false){
 renderStop();
 const current=data.jobs.find(j=>j.id===data.active);
 const stale=pollingError||!lastBoardRead||Date.now()-lastBoardRead>10000;
 const meter=el('stageBar');
 meter.hidden=stale||current?.status!=='running'||!Number.isInteger(current.total)||current.total<=0||
  !Number.isInteger(current.step)||current.step<0||current.step>current.total;
 if(!meter.hidden){meter.max=current.total;meter.value=current.step;}
 const vision=data.vision?.stage;
 const centered=(occupied()||!!data.redrawing&&studio?.current()===data.redrawing)&&!el('canvasPhoto').hasAttribute('src')&&(studio?.waitsFor(data.active)??true);
 el('canvasWaiting').hidden=!centered;
 if(centered)shapeWaiting(current,meter);
 showStep(stale?null:current,centered);
 if(!wallDone)renderReel();
 const step=!meter.hidden?current.step+' / '+current.total:'';
 const stage=translatingStyle?'整理中文對照':vision==='prompt'?(data.vision?.task==='style'?'風格補寫':data.vision?.task==='form'?'編排畫風':data.vision?.task==='write'?'補寫畫面細節':'整理提示詞'):visionStages[vision]||'等待讀圖服務回報';
 const time=t=>new Date(t).toLocaleTimeString('zh-TW',{hour12:false});
 const sampleTime=Date.parse(hardware?.sampled_at);
 const sample=!stale&&Number.isFinite(sampleTime)&&Math.abs(Date.now()-sampleTime)<25000?hardware:null;
 const q=sample?.queue;
 const put=(id,value)=>{const x=el(id);if(x.textContent!==value)x.textContent=value;};
 const does=current&&doing(current),lease=stale?null:leaseView(hardware?.lease,Math.floor((Date.now()-hardware?.at)/1000));
 document.title=(stale?'離線 · ':data.active?(step?step.replaceAll(' ',''):does?.pen>=0?does.short:'處理中')+' · ':titleMark)+pageTitle;
 put('runtimeTime',stale&&lastBoardRead?'最後回報 '+time(lastBoardRead):sample?'更新於 '+time(sampleTime):lastBoardRead?'工作台回報 '+time(lastBoardRead):'尚未連線');
 if(!stale)samplingEstimate(current,Date.now()); // It keeps the countdown, which the island shows.
 {const own=noctqPaper.watch(current);if(centered){const e=el('canvasAsked');e.classList.toggle('writes',!!own);put('canvasAsked',own||(current?saysOf(current):''));}}
 const namesInUse=q?.models||[];
 const mine=!!data.active||!!data.analyzing||reading||assisting||sending;
 // The card reading trails the job list by a few seconds.
 const settling=Date.now()<settledAt+8000&&hardware?.lease?.mine!==false;
 const checking=!mine&&!stale&&!!data.looking?.now;
 const held=!mine&&!checking&&lease&&!lease.idle&&!lease.canRelease&&!(hardware.lease.mine&&hardware.lease.task==='talk')?lease.text:'',elsewhere=!mine&&!checking&&!settling&&(!!held||!!q?.running&&!lease?.canRelease);
 const idle=!stale&&!data.active&&!mine&&!checking&&!elsewhere;el('runtimeState').ariaHidden=idle?'true':null; // Nobody has to hear that nothing happens.
 put('runtimeState',stale?(lastBoardRead?'連不上工作台，正在重連':'連線中'):data.active?(data.redrawing?'補畫中：':'')+(does?.says||'任務處理中'):
  data.analyzing||reading||assisting?stage:sending?'送出中':checking?'看圖核對中':elsewhere?held.replace(/，已 [^）]*|（已[^）]*）/g,'')||'顯卡使用中':'工作台閒置'); // It is read out, so it counts no seconds.
 const soon=!hardware&&!cardSilent&&!pollingError,numbers=cardNumbers(sample,soon);
 const loaded=sample?.loaded??[];
 // Somebody can use the card without standing in our line. Just after a picture the reading is still about the picture.
 loud=!data.active&&hardware?.lease?.state!=='busy'&&Date.now()>=settledAt+8000&&(numbers.use.share??0)>=(loud?.3:.6);const outside=stale?null:outsideNow(),strange=loud&&!!lease?.idle&&!outside;
 put('leaseLine',strange||!lease&&!soon?'沒有回報誰在用顯卡':lease?lease.idle&&(loaded.length||/^等待顯卡/.test(current?.stage??''))?'':lease.text:'正在讀取顯卡狀態…');put('leaseModel',lease?.model||(loaded.length?'還留著的模型：'+loaded.join('、'):''));el('isleCard').classList.toggle('idle',!!lease?.idle&&!loaded.length&&!strange);
 cardButton('gpuRelease',!lease?.canRelease||!!data.active||!!data.analyzing,releasing);
 put('outsideLine',outsideText(outside,!!hardware?.lease?.mine&&hardware.lease.state!=='free'));el('outsideLine').hidden=!outside;
 cardButton('outsideFree',!outside?.model,freeing);
 put('flowModels',[data.active?PAGE.unet||'':'',...(data.active?[]:namesInUse)].filter(Boolean).map((n,i)=>(i?'':'使用的模型：\n')+n.replace(/\.safetensors$/,'')).join('\n'));
 for(const [id,x] of [['gpu',numbers.use],['vram',numbers.vram],['ram',numbers.ram]]){put(id+'Readout',x.text);el(id+'Bar').hidden=x.share===null;el(id+'Bar').value=x.share??0;}
 const memory=sample?.memory;el('ramReadout').classList.toggle('low',!!memory?.low);
 put('ramLeft',numbers.ram.share===null?'':'電腦記憶體還能用 '+(memory.free_mib/1024).toFixed(1)+' GB。改圖時留 8 GB 以上比較順。');
 if(!memory?.low)memoryRead=false;el('memoryNote').hidden=!memory?.low||memoryRead;
 put('memoryText',memory?.low?'電腦記憶體只剩 '+(memory.free_mib/1024).toFixed(1)+' GB，生圖會變慢。其他程式也可能出錯。關掉不用的大程式就會恢復。':'');
 put('hardwareLabel',numbers.name);
 put('runtimeQueue',!q?'讀不到目前的工作':q.running||q.pending?'正在處理 '+q.running+' 件，等候 '+q.pending+' 件':'本工作台目前沒有工作');
 put('runtimeLoaded',sample?.loaded?.length?'語言模型留在顯存：'+sample.loaded.join('、'):'');
 talk?.tick();
 island?.look({card:{share:numbers.vram.share,busy:loud||(lease?hardware.lease.state==='busy'||!!q?.running&&!lease.canRelease:!!q?.running),kept:hardware?.lease?.state==='warm'&&!!lease||loaded.length>0,known:!!lease,soon,warned:!!outside}});
}
// The waiting sheet has the shape of the picture to come and brightens with every step.
function waitShape(job){const known=job&&island?.shape(job);if(known)return known.w/known.h;const options=job?.options??{},text=presets[options.preset]?.text,[w,h]=options.size??options.extend?.split(':').map(Number)??(job?.reference_url?null:ownSize(options.aspect,ownLimits)??text?.[options.aspect||'16:9'])??[16,9];return w/h;}
function shapeWaiting(job,meter){
 const sheet=el('canvasWaiting').style;
 sheet.setProperty('--shape',String(waitShape(job)));sheet.setProperty('--done',String(meter.hidden?0:meter.value/meter.max));
}
// The newest step, blurry and small. It grows where the finished picture will stand. The numbers are on the island.
function showStep(job,centered){
 const from=job?.status==='running'&&job.preview>0?'/api/preview/'+job.id+'?n='+job.preview:'';
 const [sheet,corner]=[el('canvasWaiting'),el('stepCorner')].map(x=>x.querySelector('img'));
 for(const [picture,wanted] of [[sheet,centered],[corner,!centered&&studio?.waitsFor(job?.id)!==false]]){
  const src=wanted?from:'';
  if((picture.getAttribute('src')??'')===src)continue;
  if(src)picture.src=src;else{picture.removeAttribute('src');picture.hidden=true;}
 }
 el('stepCorner').hidden=corner.hidden;
 // The change of a picture grows in its place: over it when the step shows the same frame, else small in the corner. A thin line at its edge says how far it is.
 const part=job?.status==='running'&&job.total>0?job.step/job.total:0,line=el('growLine');line.hidden=!part||studio?.waitsFor(job?.id)===false;
 el('canvasSurface').style.setProperty('--done',String(part));studio?.setOut();
}
for(const picture of document.querySelectorAll('.step-picture')){
 picture.onload=()=>{
  picture.hidden=false;const corner=el('stepCorner');if(!corner.contains(picture))return;
  const j=data.jobs.find(x=>x.id===data.active),base=el('canvasPhoto');
  corner.classList.toggle('whole',!j?.options?.region_mask&&base.naturalWidth>0&&Math.abs(picture.naturalWidth/picture.naturalHeight/(base.naturalWidth/base.naturalHeight)-1)<.03);corner.hidden=false;
 };
 picture.onerror=()=>{picture.hidden=true;};
}
el('canvasWaiting').onclick=()=>island?.open();
async function refreshHardware(){
 if(document.hidden||metricsBusy||Date.now()<metricsNext)return;
 metricsBusy=true;const begun=Date.now();
 try{
  const response=await fetch('/api/gpu-status',{cache:'no-store',signal:AbortSignal.timeout(4500)});
  if(!response.ok&&response.status!==404)throw Error();
  hardware=response.ok?await response.json():null;if(hardware){hardware.at=Date.now();hardware.lease=noctqFilms.named(hardware.lease);}if(hardware?.lease?.task==='train'&&hardware.lease.mine)trainingRuns();
  const quiet=!data.active&&!data.analyzing&&!reading&&el('talk').hidden&&(leaseView(hardware?.lease)?.idle??true);
  cardSilent=!hardware;metricsNext=response.status!==404&&island?.isOpen()?begun+900:Date.now()+(response.status===404?30000:quiet?10000:1600);
 }catch{ // One reading that got lost changes nothing. The last one counts until it is as old as showRuntime() allows.
  if(!(Date.now()-hardware?.at<25000)){hardware=null;cardSilent=true;}metricsNext=island?.isOpen()?begun+900:Date.now()+3500;
 }
 finally{metricsBusy=false;showRuntime();window.noctqSizeChanged?.();}
}
// The page of the island shows the card, and has a clock of its own for it. It reads the card every second, and its seconds go on while an answer is late.
let cardClock=0;
function watchCard(){
 clearTimeout(cardClock);if(!island?.isOpen())return;
 cardClock=setTimeout(watchCard,1100-Date.now()%1000); // Just after the full second, or the time shown would skip one now and then.
 if(!document.hidden){void refreshHardware();showRuntime();}
}
// Windows shows it, only while this page is not in front. It may appear on a locked screen, so it names no prompt and no style.
const canTell=()=>'Notification' in window&&Notification.permission==='granted';
function askToTell(){if('Notification' in window&&Notification.permission==='default')void Notification.requestPermission();}
function tellAway(title,body,open){
 if(document.hasFocus()||!canTell())return;
 try{const n=new Notification(title,{body,icon:'/static/icon.svg',tag:'noctq',renotify:true});n.onclick=()=>{window.focus();n.close();open?.();};}catch{} // Android allows it only from a service worker.
}
const pageTitle=document.title;let titleMark='';
window.addEventListener('focus',()=>{if(titleMark){titleMark='';showRuntime();}});
// The reason of one that did not come out was on the screen: on the canvas, in its details, or in the list of them.
const failureRead=id=>failures.has(id)||studio?.current()===id&&!el('canvasNext').hidden&&el('history').hidden&&!studio.onWall();
let requestNumber=0,applied=0, restoredDraft=false, listingTag=null, listingBody=null, pollingError=false;
// The workbench answers again, on whichever of its ways: the pictures that did not arrive are asked for once more.
function answersAgain(){const was=pollingError;pollingError=false;if(was)for(const i of document.querySelectorAll('img[data-lost]')){const again=i.dataset.lost||i.getAttribute('src');delete i.dataset.lost;if(again)i.src=again;}return was;}
let trashSent=null; // {mark, rows}: the first rows of the trash as the server sent them, as text. The server leaves them out as long as they are the same.
// A timed look asks the server to hold its answer until something changes, for as long as the pause would have been.
async function poll(hold=0){
 clearTimeout(timer);
 const seq=++requestNumber,begun=Date.now();let quick=false,wallDone=false;
 void refreshHardware();void loadOptions();
 try{
  const r=await fetch('/api/jobs',{cache:'no-store',headers:{...(listingTag?{'If-None-Match':listingTag,'X-NoctQ-Steps':'1',...(hold?{'X-NoctQ-Wait':String(hold/1000)}:{})}:{}),...noctqFolders.asks([studio.box('change').previous?.id,studio.box('change').wants?.id,studio.awaits()]),...noctqShared.asks(),'X-NoctQ-Trash':trashSent?.mark??'0'},signal:AbortSignal.timeout(5000+hold)});
  if(seq!==requestNumber||seq<=applied)return;
  if(!restoredDraft)await noctqShared.ready; // The first list needs to know what the box holds.
  const news=noctqShared.answered(r);
  quick=r.ok||r.status===304&&(news||hold>0&&Date.now()-begun>hold*.8);
  if(r.status!==304&&!r.ok)throw Object.assign(Error('讀取歷史失敗，請重新整理。'),{said:(await r.json().catch(()=>null))?.error});
  const supportsStyle=r.headers.get('X-NoctQ-Style-Fill')==='1';
  if(styleFillAvailable!==supportsStyle){
   styleFillAvailable=supportsStyle;el('styleDialog').dispatchEvent(new Event('style-capability'));
  }
  if(r.status===304&&listingBody===null)throw Error('沒有可重用的狀態快照。');
  const body=r.status===304?null:await r.text();if(seq!==requestNumber||seq<=applied)return;
  if(r.status===304||body===listingBody){
   if(r.status!==304)listingTag=r.headers.get('ETag');
   applied=seq;lastBoardRead=Date.now();draftBox.polled(seq);
   asPressed(data.jobs);
   if(answersAgain())draw();
   else if(busyAfter&&Date.now()>=busyAfter){busyAfter=0;setButton();}
   if(!reading&&data.analyzing&&data.vision?.stage!=='prompt')updateVisionProgress();
   return;
  }
  const next=JSON.parse(body);applied=seq;for(const j of next.jobs??[])if(j.id===next.active)j.stage=noctqFilms.waits(j.stage);
  if(next.steps){ // Nothing but the running picture went on.
   const going=Object.entries(next.steps).map(([id,now])=>[data.jobs.find(j=>j.id===id),now]);
   lastBoardRead=Date.now();answersAgain();for(const [j,now] of going)if(j)Object.assign(j,now,'stage' in now?{stage:noctqFilms.waits(now.stage)}:{});
   // Whoever asked for all of it in the meantime gets it next, and so does a page that does not have this picture.
   const all=listingBody===null||going.some(([j])=>!j);listingTag=all?null:r.headers.get('ETag');if(!all)listingBody='';
   reelFollows=true;try{studio?.sync(data);}finally{reelFollows=false;}draw();wallDone=true;return;
  }
  listingTag=r.headers.get('ETag');listingBody=body;answersAgain();
  if(next.trash){const mark=r.headers.get('X-NoctQ-Trash');trashSent=mark?{mark,rows:JSON.stringify(next.trash)}:null;}else if(trashSent)next.trash=JSON.parse(trashSent.rows);
  // Between two jobs of the line nothing is active for a moment. That is not the end.
  const finished=data.active&&!next.active&&!next.line?.length?next.jobs.find(j=>j.id===data.active&&['done','failed'].includes(j.status)):null;
  // Also one that waited a moment ago: it can start and end between two looks.
  const running=new Set([...data.jobs.filter(j=>['waiting','queued','running'].includes(j.status)),...lineNow()].map(j=>j.id)),ended=next.jobs.find(j=>running.has(j.id)&&['done','failed'].includes(j.status));
  if(data.active&&!next.active)settledAt=Date.now();
  if(!!next.active!==!!data.active){metricsNext=0;void refreshHardware();}
  const before=candidates;candidates=next.batch??null;
  for(const j of next.jobs)if(running.has(j.id)&&j.result&&studio.current()!==j.id)noctqWall.land(j);
  takeCovers(next);data=withOlder(next);dropViews();lastBoardRead=Date.now();window.noctqSizeChanged?.();studio?.sync(data);workflowInspector.sync();
  if(next.page&&!outdated&&next.page!==PAGE.page){outdated=true;tellOutdated();}
  if(ended){
   // rest: the others of its batch are drawn all the same.
   const stopped=wasStopped(ended),rest=!!before&&candidates?.id===before.id;
   if(!document.hasFocus())titleMark=ended.status==='done'?'✓ 完成 · ':'！ '+(stopped?'已停止':'沒畫成')+' · ';
   // Only on the page that sent it. Another one that is open has no words to get back.
   const sentAs=before?.ids?.includes(ended.id)?before.id:ended.id;if(ended.status==='failed'&&!stopped&&!rest&&sentWords.has(sentAs))giveBack(ended.id,sentAs);
   // The answer may still name the ended job as the running one.
   const goesOn=!candidates&&(next.active&&next.active!==ended.id||lineNow().length);
   if(goesOn&&stopped&&studio?.current()===ended.id)studio.source();
   island?.ended(ended,!!before,rest&&ended.status==='failed'&&!stopped);
  }
  noctqRepair.sync();
  if(before&&candidates&&before.current!==candidates.current){const j=data.jobs.find(x=>x.id===candidates.current);if(j)studio?.advance(before.current,j);}
  // The words wait for the end of the batch, also when its last picture succeeded, and when the next one of the line began at once.
  const lost=before&&candidates?.id!==before.id&&sentWords.has(before.id)&&data.jobs.find(j=>before.ids?.includes(j.id)&&j.status==='failed'&&!wasStopped(j));
  if(lost&&lost.id!==ended?.id)giveBack(lost.id,before.id);
  if(before&&candidates?.id!==before.id&&next.last_batch?.id===before.id){
   const {done:n,total,reason,failed=0}=next.last_batch;tellAway(reason?'整批沒有畫完':'整批畫好了',reason?'畫好 '+n+' / '+total+(n+failed>=total?' 張，'+failed+' 張沒畫成。':' 張後停止。'):n+' 張候選都畫好了。');
   island?.series(next.last_batch);
  }
  if(finished && el('filter').value==='active'){
   el('filter').value=finished.status;noctqFolders.leave();
   maxRows=PAGE_ROWS;
   if(finished.status==='done')toast('已完成，已切到成品。');
  }
  if(!restoredDraft){restoredDraft=true;studio.rebase();if(!slots[0]&&artBefore&&!awayBase?.parts){takeOffLook();controls(true);}welcome();}else draftBox.polled(seq);
  draw();
 }catch(e){if(seq===requestNumber){const before=pollingError;pollingError=e.said||true;if(!before)setButton();}} // What the server said, or only that it is gone.
 finally{if(seq===requestNumber)showRuntime(wallDone);const busy=data.active||lineNow().length||data.analyzing||reading||sending||Date.now()<busyAfter;const pause=busy?(document.hidden?3000:700):data.looking?.now||data.looking?.waiting?.length?1000:2400;if(seq===requestNumber&&(!document.hidden||busy))timer=setTimeout(()=>poll(document.hidden?0:pause),quick&&!document.hidden?60:pause);}
}
document.addEventListener('visibilitychange',()=>{if(document.hidden&&!data.active&&!lineNow().length&&!data.analyzing)clearTimeout(timer);else void poll();});
el('reload').onclick=()=>{metricsNext=0;void poll();};el('search').oninput=el('filter').onchange=()=>{clearTimeout(endTimer);endTimer=0;maxRows=PAGE_ROWS;draw();};
el('more').onclick=()=>void goOn();
function seenBatch(b){try{localStorage.setItem('noctq.seenBatch',b.ended);}catch{}}
// Things a reload would otherwise hide: a stopped batch, images of a draft that an older version did not keep.
function welcome(){
 island?.welcome(data.last_batch);
 if(startDraft.images>0&&!slots[0]&&!studio.box().slots[0]){showNotice('上次草稿的圖片沒有存下來，請重新加入。提示詞與設定都還在。');save();}
}
async function bytes(f){const file=await pictureFile(f);return new Promise((ok,bad)=>{const r=new FileReader();r.onerror=bad;r.onload=()=>ok(String(r.result).split(',')[1]);r.readAsDataURL(file);});}
// Never retry a POST or infer success from idle time.
async function postCandidate(body){
  const r=await fetch('/api/jobs',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(body)});
  const j=await r.json();if(!r.ok)throw Error(j.error??'送出失敗，草稿仍在。');
  return accepted(j);
}
function accepted(j){
 busyAfter=Date.now()+(j.status==='waiting'?0:1200);
 if(j.status==='waiting')data.line=[...lineNow(),{id:j.id,text:asked(j),count:j.options?.line?.count??1}];
 else{data.active=j.id;data.redrawing=null;}
 data.jobs=[j,...data.jobs.filter(x=>x.id!==j.id)];data.recent++;listingTag=null;listingBody=null;
 return j;
}
// The picture of the moment comes to its end, and the ones after it are dropped.
async function stopRest(){
 const key=candidates?.current;if(!key)return;
 try{
  const r=await fetch('/api/stop',{method:'POST',signal:AbortSignal.timeout(7000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({key,scope:'rest'})});
  const answer=await r.json();if(!r.ok)throw Error(answer.error||'沒有確認。');
  toast('這張完成後就停止，後面的不再生成。');
 }catch(e){toastError('沒有停止後續。'+reason(e,'請再試一次。'));}
 finally{listingTag=null;listingBody=null;void poll();}
}
window.addEventListener('pageshow',e=>{if(e.persisted){setButton();void poll();}});
el('form').onsubmit=async e=>{
 e.preventDefault();if(submit.disabled)return;
 const text=effectiveEdit();if(!text&&!wordless()){err('請先填提示詞。');return}
 if(draftBox.waiting()){err(NOT_HERE);return;}
 if(!testSeed.validity.valid){reveal(testSeed);testSeed.reportValidity();return;}
 if(!countNow()){reveal(quantity);quantity.reportValidity();return;}
 const total=countNow(),spot=regionFile?baseSize():null;
 const restoreAtSubmit=restoreRequest,kind=studio.kind(),box=draftBox.of(kind);let revision=composerRevision;
 if(finger.matches)prompt.blur(); // The keyboard goes, and the picture is seen.
 sending=true;dropAhead();setButton();err();hideNotice();if(!outdated&&!el('toast').classList.contains('failed'))hideToast(); // What it says was about the words that go now, unless the page is an old one.
 const after=noctqChain.after(),raw=prompt.value.trim(),came=guests,typed=intent!=='style'&&desktopRoleText?desktopRoleText(raw):raw;let left=false;
 try{
  // Reading the pictures takes a while, and the person may go to another page meanwhile. How to draw is what stood here when they pressed.
  const way=noctqWays.add({}),steps=turboNow()?'turbo':fineNow()?'fine':'all';
  const mode=intent,used={slots:[...slots],region:regionFile,size:size.value,backdrop},base=slots[0]?baseSize():null;
  // paper: the words that stand in the card, or the writing that is on its way there. The job waits for that one.
  const paper=noctqPaper.take(total),given=!!(paper?.texts||paper?.writing);revision=composerRevision; // Words that were changed by hand became a version just now. He typed nothing.
  // Words that he read belong to the pictures that they were written for. Each of the others gets its own, from his sentence and what he changed by hand.
  const vary=total>1&&varyWords.checked&&varies(),each=!given&&vary&&writtenFirst(),look=vary&&writeKind()==='look',asTyped=!given&&vary&&rewords()&&!writesDetails(),details=!paper?.plain&&(vary||given&&!paper.look||writesDetails()),exact=composePrompt(text,intent,adoptedStyle);
  let wish=look||!vary?'':each?wishNow():paper?.own||'';if(wish&&composePrompt(noctqPlaces.sent(wish),intent,adoptedStyle).length+artLength()>limits.prompt)wish=each?raw:paper.texts?.find(Boolean)??raw; // His sentence and what he added may be too long together. What was read is not.
  const own=!wish||wish===raw,wants=!look?'':each?lookWishes():paper?.own;
  let body=await draftBody(look?'':paper?.look?paper.texts[0]:own?text:noctqPlaces.sent(wish));
  if(look)delete body.look;else if(paper?.look)body.look=true;
  if(details)body=withLength(withProof(withHelper({...body,expand:true})));
  if(wants)body.wants=wants;
  if(given&&!(paper.look&&!look)){if(paper.texts)body.texts=paper.texts;if(paper.writing)body.writing=paper.writing;}
  if(paper){body.sheet=paper.sheet;if(paper.version)body.version=paper.version;}
  const first=each?exact:look&&paper?.texts?.[0];if(first){body.first=first;body.given=each?raw:first;}
  else if(asTyped)body.first=body.prompt;
  else if(used.slots[0]&&text&&(followCheck.checked&&redrawCheck.checked||noctqRepair.ask({}).mend))body=withLength(withHelper(body)); // for a second picture, if a check asks for one
  const name=each&&look?'':each&&!own?wish:typed;if(name&&name!==body.prompt&&name.length<=limits.prompt)body.typed=name;
  if(after)body.after=after;
  if(total>1){body.count=total;if(vary)body.vary=true;}
  body=noctqRepair.ask({...withSteps(withFollow(withKeepWarm(body,Number(keepWarm.value))),steps),...way});
  await box.named();const ends=box.box.leave();left=true;if(ends)body.draft=ends; // The job itself ends this sentence on the workbench.
  if(paper?.writing)await noctqPaper.begun(paper.writing);
  const j=await postCandidate(body).catch(e=>{reuse=null;throw e;});
  if(j.reference_url){reuse={id:j.id,...used};noctqChain.sent(used.slots[0],j.id);if(used.region)noctqChain.circled(used.region,el('regionReach').checked,spot);}
  sentWords.set(j.id,{kind,text:raw,written,guests:came,places:noctqPlaces.now(),art,size:size.value,backdrop,quantity:String(total),slots:[...used.slots],region:used.region,revision,seed:noctqChain.lentNow()?testSeed.value:'',base});noctqChain.spent();
  const waits=j.status==='waiting';
  if(total>1&&!waits)candidates=data.batch={id:j.id,ids:[j.id],total,done:0,left:total-1,current:j.id};
  if(noctqPlan.now('count')===undefined)keepCount(total); // The next ones are as many. A number in the sentence is for that sentence.
  // Whoever went to another place meanwhile stays there. What was sent leaves its box all the same.
  const here=kind===studio.kind(),newerDraft=revision!==(here?composerRevision:studio.box(kind).revision)||restoreAtSubmit!==restoreRequest;
  if(!newerDraft&&!here){studio.lay({text:'',written:null,guests:NO_GUESTS,...(text?{}:{size:'',backdrop:''}),...noctqHow.left(used.slots[0])});artPicked=false;box.rests(false);controls(true);save();if(waits)linedUp();}
  else if(!newerDraft){
   const hold=!!(mode==='edit'&&slots[0]&&j.reference_url&&studio?.onDraft());
   // Pictures, mask and style stay, so a second instruction works on the same material.
   if(!text){size.value='';backdrop='';} // a second click must not repeat a job that needs no words
   // The style stays: the next edit keeps it, and so does the next new picture.
   artPicked=false;if(art.anew){const {anew,...rest}=art;art=rest;}restyled=used.slots[0]&&!text?{slot:used.slots[0],art}:null;
   el('wideDone').click();prompt.value='';written=null;guests=NO_GUESTS;noctqPaper.sent();if(kind==='new')noctqPlaces.put([]);noctqHow.spent();box.rests();controls(true);save();if(!waits)studio?.show(j,true,hold,total>1); // The whole screen for the words has nothing more to show.
  }
  left=false;box.box.left(true,newerDraft);
  el('search').value='';el('filter').value='all';draw();
  if(newerDraft)toast('上一筆已送出，目前草稿已保留。');else if(waits&&here){studio?.make(false);linedUp();}
 }catch(e){if(left)box.box.left(false);err(reason(e,'無法確認是否已送出，請先看圖庫再決定是否重送。草稿仍在。'),true);}
 finally{sending=false;setButton();poll();}
};
let managing=false,showTrash=false,selected=new Set(),visibleJobs=[],archiving=false,reading=false,styleText='',reportSlot=0,pendingArchive=null,lastArchive=null,visionStart=0,visionTimer,readingSlot=0;
const eligible=j=>['done','failed'].includes(j.status);
// A card of the library stands for its group while the groups are together. A search shows single ones.
const rowPiled=()=>noctqChoose.piled()&&!el('search').value&&el('filter').value==='all',chosenRow=j=>noctqChoose.state(j,rowPiled())==='true';
function bulkUI(){
 el('history').classList.toggle('is-managing',managing);
 el('trash').setAttribute('aria-pressed',String(showTrash));el('gallery').setAttribute('aria-pressed',String(!showTrash&&!noctqFolders.open()));noctqFolders.bulk();
 const n=data.trash_count??(data.trash??[]).length;el('trash-count').textContent=n;el('trash-count').hidden=!n;
 el('trashHint').hidden=!showTrash;
 el('trash').setAttribute('aria-label',n?'垃圾桶，'+n+' 筆':'垃圾桶');
 const waiting=data.owned_png_purge&&(data.active||data.analyzing);
 const policy=waiting?'正在執行任務。任務結束後可永久刪除。參考圖仍會保留。':data.owned_png_purge?'永久刪除會連圖檔一起刪掉，不能復原。參考圖和別張還在用的檔案會留著。':'可還原或刪除工作台記錄。刪除後原始 PNG 仍保留。';
 const hint=el('trashHint').querySelector('p');if(hint.textContent!==policy)hint.textContent=policy;
 // One sign empties the trash, or deletes the chosen ones. While something is made it says why it has to wait.
 const purge=el('purgeAll'),some=managing?selected.size:0,says=some?'永久刪除所選 '+some+' 筆':'清空垃圾桶';
 purge.hidden=!showTrash||!n;purge.disabled=!data.trash_revision||archiving;
 if(purge.title!==says){purge.title=says;purge.setAttribute('aria-label',says);}
 purge.lastElementChild.hidden=!some;purge.lastElementChild.textContent=some||'';
 el('manage').setAttribute('aria-pressed',String(managing));el('manage').textContent=managing?'完成':'多選';
 const bar=el('bulkbar'),there=!managing&&bar.contains(document.activeElement);bar.hidden=!managing;if(there)el('manage').focus({preventScroll:true}); // The keyboard was in the bar that goes.
 const count=el('selectedCount').children[1];if(count.textContent!==String(selected.size))count.textContent=selected.size;
 barSays('bulkAction',showTrash?'還原所選':'移到垃圾桶',showTrash?'M4 5v5h5M4.600 10a8 8 0 1 1-.6 4':'M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5');el('bulkAction').classList.toggle('archive-row',!showTrash);el('bulkAction').disabled=!selected.size||archiving;
 const list=visibleJobs.filter(eligible);
 barSays('selectVisible',list.length&&list.every(chosenRow)?'全部不選':'全選');
 el('selectVisible').disabled=archiving||!list.length;talk?.bulk();
 el('bulkMore').hidden=selected.size!==1||!!talk?.choosing(); // The menu of the one that is chosen takes the place of 加入對話, which is a row in it. So no other button moves.
}
// What was thrown away, moved or brought back is chosen no longer. Whoever did that with all of them is done with choosing, as on the wall. Only taking the last one out again is no end.
function unchoose(ids){const had=selected.size;for(const id of ids)selected.delete(id);if(had&&!selected.size&&!talk?.choosing())managing=false;}
// A button of the bar for the chosen ones. On a phone it shows its sign, on a computer its words.
function barSays(id,words,path){
 const b=el(id);if(b.title===words)return;b.title=words;b.setAttribute('aria-label',words);b.lastElementChild.textContent=words;if(path)b.querySelector('path').setAttribute('d',path);
}
// Who looks into the trash comes back to what was chosen, as far as it is still there. A library that was closed begins anew.
let chosenBefore=null;
function switchHistory(trash){
 if(showTrash===trash)return;
 const back=trash?null:chosenBefore;chosenBefore=trash&&managing?[...selected]:null;
 showTrash=trash;managing=!!back;selected.clear();el('filter').value='all';el('search').value='';maxRows=PAGE_ROWS;
 if(back){const here=new Set(data.jobs.map(j=>j.id));for(const id of back)if(here.has(id))selected.add(id);}
 draw();
}
el('gallery').onclick=()=>switchHistory(false);
el('trash').onclick=()=>switchHistory(!showTrash); // A second press leads back to where one was.
el('bulkEnd').onclick=()=>{el('manage').click();el('manage').focus({preventScroll:true});};
el('manage').onclick=()=>{managing=!managing;selected.clear();draw();if(managing&&!el('selectVisible').disabled)el('selectVisible').focus();};
el('selectVisible').onclick=()=>{const list=visibleJobs.filter(eligible);void noctqChoose.put(list,rowPiled(),!list.every(chosenRow));};
// Several at once are asked about before they go to the trash. What comes back from there comes at once, and the message takes it back.
function confirmArchive(ids){
 if(!ids.length||archiving&&!atWork)return;
 const dlg=el('archiveDialog');if(dlg.open)return;
 pendingArchive={ids:[...ids],returnTo:document.activeElement};
 const kept=ids.filter(id=>data.jobs.find(j=>j.id===id)?.starred).length;
 el('archiveTitle').textContent='移到垃圾桶：'+ids.length+(ids.every(id=>data.jobs.find(j=>j.id===id)?.result)?' 張':' 筆');
 el('archiveText').textContent=(kept?'其中 '+kept+' 張是收藏。':'')+'只移動工作台記錄，保留原始 PNG。移動後可復原。';
 dlg.returnValue='cancel';dlg.showModal();
}
el('bulkAction').onclick=()=>showTrash?void archiveNow([...selected],false):confirmArchive([...selected]);
el('bulkMore').onclick=()=>{const [id]=selected;noctqDesk.dots(el('bulkMore'),id,el('job-'+id));};
async function changeArchive(ids,archive){
 const res=await fetch('/api/archive',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({ids,archive}),signal:AbortSignal.timeout(12000)});
 const j=await res.json();if(!res.ok)throw Error(j.error??'變更未完成。');return j;
}
el('archiveDialog').addEventListener('close',()=>{
 const change=pendingArchive;pendingArchive=null;
 if(el('archiveDialog').returnValue==='apply'&&change)void archiveNow(change.ids,true,null,change.returnTo);
});
// Where the keyboard goes when the control that had it is gone.
const restingPlace=()=>imagePreview.open?imagePreview.querySelector('.image-preview-close'):document.querySelector('.batch-dialog[open] .batch-close')??el(el('history').hidden?'moreOpen':showTrash?'trash':'gallery');
// The same button once more, in the row or the card that has come back.
const cameBack=control=>{const mark=control?.dataset?.batchFocus,row=control?.closest?.('.job');return mark?document.querySelector('[data-batch-focus="'+mark+'"]'):row?el(row.id)?.querySelector('.archive-row'):null;};
// Which of these somebody looks at: on the page of one picture, and in the large view. There the one beside it comes, and with 復原 it comes back.
const lookedAt=ids=>{const page=!studio.home()&&!studio.onWall()&&ids.includes(studio.current())?studio.current():null;return {page,beside:page?studio.pictures():[],view:imagePreview.open&&ids.includes(previewJob?.id)?previewJob.id:null,left:false};};
function goBeside(seen,ids){
 if(!seen.beside.some(j=>j.id===seen.page)||studio.makeWay(j=>ids.includes(j.id),seen.beside,!!prompt.value.trim()||ownPhoto(slots[0])))return;
 const library=!el('history').hidden;studio.toWall();if(library)studio.library(true);seen.left=true; // It was the last one.
}
function backInView({page,view,left}){
 const back=id=>id&&data.jobs.find(j=>j.id===id&&j.result&&!j.missing),one=back(page),large=back(view),away=studio.home()||studio.onWall();
 if(one&&!away){studio.advance(studio.current(),one);if(fromPage)fromPage=one.id;}else if(one&&left&&el('history').hidden&&!prompt.value.trim())studio.show(one);
 if(large&&imagePreview.open)fillPreview(large);
}
async function archiveNow(ids,archive,next=null,returnTo=document.activeElement,kept=0){
 if(!ids.length||archiving&&!atWork)return; // Not while something is deleted for good.
 const seen=archive?lookedAt(ids):null;
 if(archive&&imagePreview.open&&ids.includes(previewJob?.id))afterDrop(ids);
 const now=performance.now(),unread=failedSince(now-1500),since=unread?now-1500:now; // unread: the failure of the press before this one has only just come. It stays.
 const from=archive?'jobs':'trash',rows=(data[from]??[]).filter(j=>ids.includes(j.id)),done=n=>archive?'已移到垃圾桶 '+n+' 筆'+(kept?'，收藏的 '+kept+' 張留下':''):'已還原 '+n+' 筆',back=gone=>archive||(()=>void archiveNow(gone,true)),chosen=ids.filter(id=>selected.has(id));
 unchoose(ids);const marks=sendOff(ids,from);if(seen?.page){goBeside(seen,ids);if(fromPage===seen.page)fromPage=studio.current();}if(!unread)toast(done(ids.length),back(ids));
 let parked=null;if(!returnTo?.isConnected||document.activeElement===document.body){parked=next?.()??restingPlace();parked.focus({preventScroll:true});}
 return oneByOne(async()=>{
 if(archive)lastArchive=null; // Whoever undoes it in the meantime means this one.
 try{
  const {changed,ids:moved}=await changeArchive(ids,archive);
  const others=ids.filter(id=>!moved.includes(id));if(others.length){atItsPlace(marks,others);listingTag=null;listingBody=null;}
  forget(ids);
  await poll();
  if(archive&&changed)lastArchive={ids:moved,rows:rows.filter(j=>moved.includes(j.id)),seen,expires:Date.now()+12000};
  if(!archive&&lastArchive){lastArchive.ids=lastArchive.ids.filter(id=>!ids.includes(id));if(!lastArchive.ids.length)lastArchive=null;}
  if(!failedSince(since)&&atWork<2)toast(done(changed),!!changed&&back(moved),undefined,true);
  if(document.activeElement===document.body)(next?.()??restingPlace()).focus({preventScroll:true});
 }catch(e){if(chosen.length&&!el('history').hidden&&showTrash===!archive)managing=true;for(const id of chosen)selected.add(id);putBack(marks,from,rows);if(seen)backInView(seen);toastError('變更沒有完成。'+reason(e,'請看過圖庫再試一次。'));if(parked&&[parked,document.body].includes(document.activeElement))cameBack(returnTo)?.focus({preventScroll:true});}
 finally{atItsPlace(marks);}
 });
}
let pendingPurge=null,purgeWord='';
function openPurge(mode,items=selected){
 const ids=[...items];
 const count=mode==='all'?data.trash_count:ids.length;
 if(!showTrash||!count||!data.trash_revision||archiving)return;
 if(data.owned_png_purge&&(data.active||data.analyzing)){toast('請等目前工作完成再永久刪除。');return}
 const dlg=el('purgeDialog');
 if(dlg.open)return;
 const remove=data.owned_png_purge===true;
 pendingPurge={mode,ids:mode==='all'?undefined:ids,revision:data.trash_revision,confirm:true,delete_owned_png:remove};
 // Some cards have no picture, and the page may not know the whole trash. The question and the answer count with the same word.
 const some=new Set(ids),rows=(data.trash??[]).filter(j=>mode==='all'||some.has(j.id)),drawn=remove&&rows.length===count&&rows.every(j=>j.result);purgeWord=drawn?' 張圖':' 筆';
 el('purgeTitle').textContent='永久刪除'+(mode==='all'?'垃圾桶裡的 '+count+purgeWord:count===1?drawn?'這張圖':'這一筆':'這 '+count+purgeWord)+'？';
 // What he put in as a base or a reference stays in every case, also when no other picture uses it.
 el('purgeText').textContent=remove?'不能復原。參考圖和別張還在用的檔案會留著。':'只刪除工作台記錄，保留圖片。';
 el('purgeConfirm').textContent='永久刪除';
 dlg.returnValue='cancel';dlg.showModal();
}
el('purgeAll').onclick=()=>openPurge(managing&&selected.size?'selected':'all');
el('purgeDialog').addEventListener('close',async()=>{
 const request=pendingPurge;pendingPurge=null;
 if(el('purgeDialog').returnValue!=='purge'||!request||archiving)return;
 archiving=true;bulkUI();
 try{
  const res=await fetch('/api/trash/purge',{method:'POST',signal:AbortSignal.timeout(12000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(request)});
  const result=await res.json();if(!res.ok)throw Error(result.error??'刪除未完成。');
  if(request.ids)forget(request.ids);
  selected.clear();managing=false;lastArchive=null;el('trash').focus({preventScroll:true}); // All that was chosen is gone, and in an empty trash there is nothing to choose.
  const note=!request.delete_owned_png?'保留所有圖片。':result.kept_png?result.kept_png+' 個圖檔沒有刪掉，還在輸出資料夾。':'';
  toast('已永久刪除 '+result.changed+purgeWord+'。'+note+(result.record_left?'過程紀錄正忙，還沒清掉，下次啟動時會再清。':''));
 }catch(e){toastError('永久刪除沒有確認。'+reason(e,'請查看更新後的垃圾桶。'));}
 finally{archiving=false;await poll();bulkUI();}
});
async function undoArchive(){
 if(archiving&&!atWork)return;
 const since=performance.now();
 return oneByOne(async()=>{
 if(!lastArchive||lastArchive.expires<Date.now())return;
 const {ids,rows,seen}=lastArchive,gone=(data.trash??[]).filter(j=>ids.includes(j.id)),marks=new Set(rows.map(familyOf)).size===rows.length?sendOff(ids,'trash',rows):new Map(); // How many a group has, only the server knows.
 try{
  const j=await changeArchive(ids,false);lastArchive=null;unchoose([...selected]);await poll();if(seen)backInView(seen);
  if(document.activeElement===el('undoArchive')||document.activeElement===document.body)restingPlace().focus({preventScroll:true});
  if(!failedSince(since))toast('已復原 '+j.changed+' 筆');
 }catch(e){putBack(marks,'trash',gone);toastError('復原沒有完成。'+reason(e,'請到垃圾桶還原。'));}finally{atItsPlace(marks);}
 });
}
el('undoArchive').onclick=()=>{const action=undoAction;if(action){hideToast();action();}else void undoArchive();};
// Compare stored PNG samples before scaling or display color management.
async function regionDifference(before,after,id,signal){
 const w=before.naturalWidth,h=before.naturalHeight;
 if(!/^[a-f0-9]{32}$/.test(id)||Math.max(w,h)>limits.region_side||!w||!h)throw Error();
 async function read(path,gray){
  const url=new URL(path,location.href);
  if(url.origin!==location.origin)throw Error();
  const response=await fetch(url,{cache:'no-store',signal,redirect:'error'});
  if(!response.ok)throw Error();
  const blob=await response.blob();
  if(!blob.size||blob.size>(gray?4*1024*1024:PNG_MOST))throw Error();
  const header=new DataView(await blob.slice(0,26).arrayBuffer());
  if(header.getUint32(0)!==0x89504e47||header.getUint32(4)!==0x0d0a1a0a||
     header.getUint32(16)!==w||header.getUint32(20)!==h||header.getUint8(25)!==(gray?0:2))throw Error();
  const decoder=new ImageDecoder({type:'image/png',data:await blob.arrayBuffer(),colorSpaceConversion:'none'});
  try{
   const {image}=await decoder.decode();
   try{
    if(image.codedWidth!==w||image.codedHeight!==h||decoder.tracks.selectedTrack.frameCount!==1)throw Error();
    const bytes=new Uint8Array(w*h*4);
    await image.copyTo(bytes,{format:'RGBA'});return bytes;
   }finally{image.close()}
  }finally{decoder.close()}
 }
 const m=await read('/api/jobs/'+id+'/mask',true);
 const [a,b]=await Promise.all([read(before.currentSrc,false),read(after.currentSrc,false)]);
 signal.throwIfAborted();
 let count=0,inside=0,outside=0,strong=0;
 for(let i=0;i<a.length;i+=4){
  if(a[i+3]!==255||b[i+3]!==255||m[i+3]!==255)throw Error();
  const selected=m[i]>=128;
  if(selected)count++;
  const delta=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));
  if(!delta)continue;
  if(!selected)outside++;
  else{inside++;if(delta>=16)strong++}
 }
 if(!count||count===w*h)throw Error();
 const summary='區內變更 '+inside.toLocaleString()+' / '+count.toLocaleString()+' 像素';
 const protection=outside?'區外有 '+outside.toLocaleString()+' 像素不同':'區外無差異';
 const note=!inside?'選區內完全沒改變':!strong?'僅有細微色差':'明顯色差 '+(strong/count*100).toFixed(1)+'%';
 return {text:summary+' · '+protection+' · '+note,warning:!!outside||!strong};
}
function initCompare(){
 const d=el('compareDialog'), z=el('compareZoom'), status=el('compareStatus'), both=d.querySelector('.compare-pair'), ways=el('compareWays'), note=el('compareNote');
 const images=[el('compareBefore'),el('compareAfter')], tracks=images.map(i=>i.parentElement);
 let marker=0, focusing=null;
 let audit;
 d.addEventListener('close',()=>{if(!d.open)audit?.abort()});
 const pairZoom=wireCanvasZoom(tracks[1],images[1],z,[[tracks[0],images[0]]]);
 const curtain=noctqCurtain.on(tracks[1],images[1],{zoom:pairZoom});
 // line: one large picture with the line over it. side: both of them. diff: only what is not the same. one: only the second one, for the first cannot be read.
 function look(way){
  both.dataset.way=way;for(const b of ways.children)b.setAttribute('aria-pressed',String(b.value===way));
  curtain.difference(way==='diff');curtain.layer.classList.toggle('aside',way==='side');note.textContent=way==='diff'?'黑色代表畫面相同':'';pairZoom.refresh();
 }
 // Where a long name has no room its folder gets shorter, never the number at its end.
 const call=(node,name)=>{const at=name.lastIndexOf(' · ');node.replaceChildren(...(at>0?[name.slice(0,at),name.slice(at)]:[name]).map(text=>{const s=document.createElement('span');s.textContent=text;return s;}));};
 ways.onclick=e=>{const b=e.target.closest('button');if(b)look(b.value);};
 d.onclose=()=>{if(d.open)return;marker++;curtain.show(null);for(const i of images){i.hidden=true;i.removeAttribute('src')}if(focusing?.isConnected)focusing.focus({preventScroll:true});else caret(el('search'),restingPlace());focusing=null;};
 return async (job, trigger, names)=>{
  if(d.open)return;
  const [was,is]=names??['改之前','改之後'];call(el('compareLeft'),was);call(el('compareRight'),is);
  const token=++marker;focusing=trigger;pairZoom.reset();
  curtain.show(null); // The browser says only a moment later that a window closed. Opened again before that, the line would stand where it was left.
  audit?.abort();audit=new AbortController();
  status.classList.remove('region-warning');
  for(const i of images)i.hidden=true;
  // It opens as it will stay, with the line in the middle. Side by side and the difference are one press away. Two pictures of another shape can only stand side by side.
  const told=[wasOf(job)?.size,job.result.size].map(s=>s?s[0]/s[1]:0),apart=told[0]&&told[1]&&!noctqCurtain.fits(...told);
  status.textContent='載入圖片中…';z.disabled=true;ways.hidden=!!apart;look(apart?'side':'line');d.showModal();
  try{
   const clear=clearBefore(job);showClear(images[0],null);showClear(images[1],job.result);images[0].src=job.reference_url;images[1].src=job.result.url;
   const here=(await Promise.allSettled(images.map(i=>i.decode()))).map(r=>r.status==='fulfilled');
   if(marker!==token||!d.open)return;
   const [a,b]=images,sizeOf=i=>i.naturalWidth+' × '+i.naturalHeight;images.forEach((i,n)=>i.hidden=!here[n]);z.disabled=!here.includes(true);
   if(!here[0]||!here[1]){ // What is there is shown all the same.
    ways.hidden=true;look(here[1]?'one':'side');pairZoom.refresh();
    status.textContent=here[1]?sizeOf(b)+'，讀不到「'+was+'」的圖，這裡只有「'+is+'」。':here[0]?sizeOf(a)+'，讀不到「'+is+'」的圖，這裡只有「'+was+'」。':'兩張圖都讀不到，請先確認檔案還在。';return;
   }
   const shape=b.naturalWidth/b.naturalHeight;if(clear)showClear(a,{alpha:true,size:[a.naturalWidth,a.naturalHeight]});
   const same=a.naturalWidth===b.naturalWidth&&a.naturalHeight===b.naturalHeight,alike=noctqCurtain.fits(a.naturalWidth/a.naturalHeight,shape);
   status.textContent=same?sizeOf(a):sizeOf(a)+' → '+sizeOf(b)+(alike?'':'，尺寸不同，請並排比較。');ways.hidden=!alike;
   if(alike){const key=a.currentSrc+'|'+b.currentSrc;curtain.show({key,img:a,whole:job.reference_url,shape,alpha:clear,cut:!!job.options?.refine,at:.5,now:true,names,places:()=>noctqChange.seen(job.id?job:{...job,id:key},a,b)});}
   else look('side');
   pairZoom.refresh();
   if(same&&job.options?.region_mask&&!job.archived_at&&job.status==='done'){
    const sizeText=status.textContent;
    status.textContent=sizeText+' · 核對選區中…';
    try{
     const result=await regionDifference(a,b,job.id,audit.signal);
     if(marker!==token||!d.open)return;
     status.textContent=sizeText+' · '+result.text;
     status.classList.toggle('region-warning',result.warning);
    }catch{
     if(marker===token&&d.open)status.textContent=sizeText+' · 無法核對遮罩，仍可目視對照';
    }
   }
  }catch{if(marker===token&&d.open)status.textContent='這兩張圖現在不能對照，請關掉再試一次。'}
 };
}
// What is known of the picture before: its size, and whether it is see-through. Only a picture of the workbench tells that.
const wasOf=j=>j.before??(j.options?.previous&&everyJob().find(x=>x.id===j.options.previous)?.result),clearBefore=j=>wasOf(j)?.alpha===true;
// What the line over a changed picture needs, see curtain.js. null: there is nothing before it.
function curtainOf(j){
 if(!j?.id||!j.result||!j.reference_url||noctqChange.lost(j.id))return null;const size=j.result.size;
 return {key:j.id,before:wanted=>noctqChange.old(j,640,wanted),sharp:viewOf({...j.result,alpha:false,url:j.reference_url,thumb_url:j.reference_thumb_url}),whole:j.reference_url,shape:size?size[0]/size[1]:null,
  alpha:clearBefore(j),cut:!!j.options?.refine,places:(a,b,wanted)=>noctqChange.seen(j,a,b,wanted)};
}
const openCompare=initCompare();
const imagePreview=el('imagePreview'),previewPhoto=el('imagePreviewPhoto'),previewState=el('imagePreviewState');
// A phone gets a finished picture with as many pixels as its screen has. All of it would be megabytes, and it comes as soon as somebody enlarges it.
// url stays the picture itself: for the download, for 對照, for the area that is drawn and for whatever goes on from here. Somebody with a mouse gets it in a narrow window too, for the menu of the browser saves what stands there.
const viewOf=({url,thumb_url,size,alpha})=>{
 if(!narrow.matches||!finger.matches||!thumb_url||!size||alpha)return url;
 const need=Math.min(screen.width,screen.height*size[0]/size[1])*devicePixelRatio;
 return thumb_url+(thumb_url.includes('?')?'&w=':'?w=')+Math.min(2048,Math.ceil(need/200)*200);
};
const pictureFor=viewOf; // The same for the island, which has a viewOf of its own.
// Those that were shown last and those beside them stay in the memory of the page, for the browser itself keeps none.
const views=new Map();
function holdView(src,later=false){
 const image=views.get(src)??new Image();views.delete(src);views.set(src,image);
 if(!image.src){if(later)image.fetchPriority='low';image.onerror=()=>views.delete(src);image.src=src;}
 if(views.size>(narrow.matches?8:4))views.delete(views.keys().next().value);
}
// What was deleted for good does not stay there either.
function dropViews(){for(const src of [...views.keys()]){const id=/[a-f0-9]{32}/.exec(src)?.[0];if(id&&![...data.jobs,...data.trash??[]].some(j=>j.id===id))views.delete(src);}}
function keepBeside(beside){if(narrow.matches)for(const by of [1,-1]){const r=beside(by)?.result;if(r&&viewOf(r)!==r.url)holdView(viewOf(r),true);}}
// Shows a picture as well as it is known, and better as soon as more of it has come. sources go from the smallest to the largest. Only when the largest cannot be read is the picture missing.
function bringIn(photo,sources,shown=-1){
 const turn=photo.turn=(photo.turn??0)+1,all=[...new Set(sources.filter(Boolean))],coming=[];
 for(const old of photo.coming??[])old.src=''; // Nobody waits for those any more.
 photo.coming=coming;
 const show=(src,n)=>{if(photo.turn!==turn||n<=shown)return;shown=n;photo.last=n===all.length-1;photo.src=src;if(photo.complete&&photo.naturalWidth)photo.onload?.();};
 all.forEach((src,n)=>{
  if(!n&&shown<0){const image=new Image();image.src=src;if(image.complete&&image.naturalWidth||all.length===1)return show(src,n);} // It is on the page already, or it is the only one.
  const image=new Image();coming.push(image);image.src=src;
  image.decode().then(()=>show(src,n),()=>{if(image.naturalWidth)show(src,n);else if(photo.turn===turn&&n===all.length-1)photo.onerror?.();});
 });
}
const previewZoom=wireCanvasZoom(previewPhoto.parentElement,previewPhoto,el('previewZoom'),[],{size:()=>previewJob?.result?.size,grown:n=>{ // On a phone, and in a training, a picture comes smaller than it is.
 const {whole,size,url}=previewJob?.result??{};if(url&&viewOf(previewJob.result)!==url&&previewPhoto.dataset.whole!==url){previewPhoto.dataset.whole=url;bringIn(previewPhoto,[previewPhoto.currentSrc,viewOf(previewJob.result),url]);}
 if(whole&&!previewJob.wide&&Math.max(previewPhoto.naturalWidth,previewPhoto.naturalHeight)>=2048&&n>(size?previewPhoto.naturalWidth/size[0]:1)){previewJob.wide=true;bringIn(previewPhoto,[previewPhoto.currentSrc,whole]);}
}});
const previewCurtain=noctqCurtain.on(previewPhoto.parentElement,previewPhoto,{zoom:previewZoom,changed:off=>noctqChange.pulled(off),came:()=>noctqChange.came(),yields:f=>{if(el('previewZoom').value==='fit')previewWiped.begin(f);else previewZoom.grab(f);}});
let returnToDetails=null,previewTrigger=null,backdropDown=false,previewJob=null,previewList=()=>[],previewKey='';
const detailsSheet=el('info');
function showDetails(){
 if(!detailsSheet.open)detailsSheet.showModal();
 fillInfo(previewJob);
 el('infoClose').focus({preventScroll:true});
}
el('infoClose').onclick=()=>detailsSheet.close();
detailsSheet.addEventListener('close',()=>{
 if(detailsSheet.open)return;
 if(imagePreview.open){
  showChecks(el('previewChecks'),previewJob,fixLarge);el('previewDots').focus({preventScroll:true});
 }
});
// The source owns its list and position. Browsing never selects an editing base.
function openImagePreview(job,trigger,list=()=>[],here=trigger?.querySelector?.('img')){
 if(detailsSheet.open&&detailsSheet.contains(trigger)){
  const parent=previewJob,source=previewTrigger,others=previewList;
  returnToDetails=()=>{
   openImagePreview(everyJob().find(j=>j.id===parent.id)??parent,source,others,null);
   showDetails();trigger.focus({preventScroll:true});
  };
  detailsSheet.close();previewTrigger=trigger;previewList=list;fillPreview(job,()=>{},here?.currentSrc);return;
 }
 if(imagePreview.open)return;
 if(finger.matches&&isField(document.activeElement))document.activeElement.blur();
 previewTrigger=trigger;previewList=list;backdropDown=false;fromPage=onOnePicture()&&!trigger?.closest?.('dialog,.side,.history,#isle,#reel')?studio.current():null;
 imagePreview.classList.remove('bare');
 fillPreview(job,()=>imagePreview.showModal(),here?.naturalWidth&&!trigger?.querySelector?.('.mosaic')?here.currentSrc:'');
}
// Whoever turned on in the large view finds the last picture on the page, and changes that one. Everywhere else the place stays.
let fromPage=null; // The picture of the page from which the large view was opened.
const onOnePicture=()=>!studio.home()&&!studio.onWall()&&!studio.making()&&el('history').hidden&&!document.querySelector('dialog[open]')&&!el('isleSheet')?.checkVisibility();
function stayWith(id){
 const from=fromPage;fromPage=null;if(!from||!id||id===from||data.active||sending||studio.current()!==from||!onOnePicture())return;
 const j=studio.pictures().find(x=>x.id===id);if(j)studio.advance(from,j);
}
const previewAt=all=>all.findIndex(j=>previewJob?.id?j.id===previewJob.id:!!previewJob&&j.result?.url===previewJob.result?.url);
function previewPlace(){
 const all=previewList(),at=previewAt(all),size=previewJob.result?.size;
 const turn=previewJob.id&&!previewJob.archived_at?window.noctqBatchView?.position(previewJob.id)??turnOf(previewJob):null;
 // Which one of the group it is, is the way to the others, unless they stand beside it.
 const which=turn?'第 '+turn.join(' / ')+' 張':'',way=!!turn&&!window.noctqBatchView?.railed(),[about,nth,rest]=el('imagePreviewSize').children;
 const front=[narrow.matches&&previewJob.title,size?.join(' × '),!way&&which,!turn&&at>=0&&all.length>1&&(previewList.fromNewest?all.length-at:at+1)+' / '+all.length].filter(Boolean).join(' · '),where=narrow.matches?'':noctqFolders.says(previewJob);
 for(const [node,words] of [[about,way?front:[front,where].filter(Boolean).join(' · ')],[nth,way?which:''],[rest,way?where:'']])if(node.textContent!==words)node.textContent=words;
 about.hidden=!about.textContent;nth.hidden=!way;rest.hidden=!rest.textContent;imagePreview.classList.toggle('in-group',!!turn&&data.jobs.some(j=>j.reference_url&&familyOf(j)===familyOf(previewJob))); // Then room is kept for what a change says.
 el('previewTurn').hidden=!turn;el('previewTurn').textContent=turn?turn.join(' / '):'';el('previewTurn').ariaLabel='看整組';
}
readFrom(el('previewWords'),el('previewMore'),()=>previewJob);
// Updating the step must not close menus or unload a picture that has not changed.
function previewProgress(job){
 const step=job.status==='running'&&job.preview>0?'/api/preview/'+job.id+'?n='+job.preview:'';
 const src=step||job.reference_url;
 // The words that are written stand there too, and it goes along with their end as long as nobody reads further up. own: its own ones are ready, and it writes those of the pictures behind it.
 const d=doing(job),own=d.pen<0||d.pen===d.nth?'':d.words(d.nth)||job.prompt,words=own||(d.pen<0?'':d.words(d.pen)),end=!own&&previewState.scrollHeight-previewState.clientHeight-previewState.scrollTop<30;
 const says=job.status==='failed'?(wasStopped(job)?'已停止，沒有成品。':job.error?.replace(/ComfyUI 在 \S+ 步驟(?:停止|失敗)。?/,'')||'沒畫成。'):job.status==='waiting'?'排隊中，輪到後會自動開始。':[(own&&'寫好了 · '+noctqPaper.letters(own.length)+'\n')+[waitsFor(d)||'正在畫',job.total?job.step+' / '+job.total:d.far,d.ran>0&&d.ran+' 秒',d.again].filter(Boolean).join(' · '),words].filter(Boolean).join('\n\n');
 if(previewState.textContent!==says)previewState.textContent=says;
 previewState.classList.toggle('writes',!!words);if(words&&end)previewState.scrollTop=previewState.scrollHeight;
 previewState.classList.toggle('over-picture',!!src);
 if(src&&previewPhoto.getAttribute('src')!==src)bringIn(previewPhoto,[src]);
 if(!src&&!previewPhoto.hidden){previewPhoto.hidden=true;previewPhoto.removeAttribute('src');}
}
const previewKeyOf=j=>JSON.stringify([j.id,j.status,j.result?.url,j.archived_at,j.missing]);
function refreshPreview(){
 const j=previewJob?.id&&everyJob().find(x=>x.id===previewJob.id);
 if(!j)return previewPlace();
 if(previewKeyOf(j)!==previewKey)fillPreview(j);
 else{
  previewJob=j;previewPlace();if(!j.result)previewProgress(j);
  if(!detailsSheet.open){previewCaption(j);showChecks(el('previewChecks'),j,fixLarge);}
  if(j.result)showStar(el('previewStar'),j);
 }
 if(detailsSheet.open)fillInfo(j);
}
function fillPreview(job,open=()=>{},here=''){
 const result=job.result,away=!!job.archived_at,failed=job.status==='failed';
 if(!result)imagePreview.classList.remove('bare');
 endOffer();if(job.id&&result&&!away)noctqWall.open(job);if(failed)failures.read(job);
 previewJob=job;previewKey=previewKeyOf(job);previewPlace();el('previewAbout').hidden=!job.id;
 el('previewDeeds').hidden=!job.id||(away?!eligible(job):!result&&!failed&&job.status!=='waiting');
 for(const id of ['previewStar','previewEdit','previewSave','previewFolder'])el(id).hidden=away||!result;
 el('previewBack').hidden=!away;el('previewRetry').hidden=!failed||away;el('previewRetry').textContent=redoLabel(job,'帶回設定');
 el('previewCancel').hidden=job.status!=='waiting'||away;
 el('previewDrop').hidden=away||!result&&!failed;el('previewDrop').disabled=!eligible(job);
 previewDelete(false);noctqLarge.draw();el('previewDots').hidden=!job.id&&!result;showChecks(el('previewChecks'),job,fixLarge);
 if(result&&!away&&job.id){showStar(el('previewStar'),job);el('previewSave').href=result.url;el('previewSave').download=result.image_path?.split(/[\\/]/).pop()||'noct-q.png';}
 el('previewZoom').disabled=!result;el('previewPattern').hidden=el('previewBefore').hidden=true;
 previewState.hidden=false;previewPhoto.hidden=true;previewPhoto.removeAttribute('src');
 el('imagePreviewTitle').textContent=previewPhoto.alt=job.title??(!result?'這筆任務':job.id?'成品預覽':'底圖預覽');
 showClear(previewPhoto,result);
 previewWiped(result?.url);previewZoom.reset();delete previewPhoto.dataset.whole;previewCurtain.show(curtainOf(job));
 if(job.id)previewCaption(job);window.noctqBatchView?.follow(job);
 if(!result){
  previewProgress(job);open();return;
 }
 previewState.classList.remove('over-picture');previewState.textContent='正在載入原圖…';
 bringIn(previewPhoto,[here,job.id&&result.thumb_url?result.thumb_url+'?w=640':'',viewOf(result)]);open();
}
// The picture beside this one, as every row shows it: 1 is the one at the right, the later one, and -1 the earlier one at the left. It does not matter from which list the view was opened.
const previewBeside=by=>{const all=previewList(),at=previewAt(all);return at<0?null:all[at+by*onwards(all)]??null;};
function turnPreview(by){const next=previewBeside(by);if(next)fillPreview(next);}
// Hold a changed picture to compare it with the original without leaving the viewer.
let heldBefore=false;
{
 const frame=previewPhoto.parentElement,before=el('previewBefore');
 let from=null,wait=0;
 const end=()=>{clearTimeout(wait);from=null;if(!noctqChange.pinned())before.hidden=true;};
 frame.addEventListener('pointerdown',e=>{
  end();heldBefore=false;
  if(e.button||!e.isPrimary||!previewJob?.result||!previewJob.reference_url||noctqChange.lost(previewJob.id)||el('previewZoom').value!=='fit'||e.target.closest('button'))return;
  const mine=from=[e.clientX,e.clientY],j=previewJob;
  wait=setTimeout(()=>{if(j.id===previewJob?.id&&imagePreview.open){heldBefore=true;noctqChange.lay(before,j,()=>from===mine);}},320);
 },true);
 frame.addEventListener('pointermove',e=>{if(heldBefore&&from)e.stopImmediatePropagation();else if(from&&Math.hypot(e.clientX-from[0],e.clientY-from[1])>10)end();},true);
 for(const name of ['pointerup','pointercancel'])frame.addEventListener(name,end,true);
 imagePreview.addEventListener('close',end);
}
const previewWiped=wireWipe(previewPhoto.parentElement,e=>!heldBefore&&!e.target.closest('button')&&el('previewZoom').value==='fit',(x,y)=>{if(Math.abs(x)>Math.abs(y))turnPreview(-wayOf(x));else if(y>80)imagePreview.close();else if(y<0)noctqLarge.group();},{image:previewPhoto,along:previewCurtain.layer,down:true,near:by=>{const j=previewBeside(-by);return j?.result?j:null;}});
imagePreview.addEventListener('keydown',e=>{
 const by={ArrowLeft:-1,ArrowRight:1}[e.key];if(detailsSheet.open||!by||noctqCurtain.has(e.target)||e.target===el('previewZoom')||el('previewZoom').value!=='fit')return;
 e.preventDefault();e.stopPropagation();turnPreview(by);
},true);
// Delete does what the bin does, with its question for a group. The answer that takes one picture has the keyboard then.
imagePreview.addEventListener('keydown',e=>{
 if(e.key!=='Delete'||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||e.isComposing||detailsSheet.open||document.querySelector('.context-menu')||isField(e.target)||el('previewDrop').hidden||el('previewDrop').disabled)return;
 e.preventDefault();e.stopPropagation();el('previewDrop').click();if(!el('previewDelete').hidden)el('previewOnly').focus({preventScroll:true});
});
// A single tap hides or shows the controls. Wait for a possible second tap first.
{
 const box=previewPhoto.parentElement,zoom=el('previewZoom');let was='',soon=0;
 box.addEventListener('pointerdown',()=>{was=zoom.value;clearTimeout(soon);},true);
 box.addEventListener('click',e=>{if(!heldBefore&&e.pointerType==='touch'&&narrow.matches&&zoom.value===was&&!e.target.closest('button')&&previewJob?.result)soon=setTimeout(()=>{
   imagePreview.classList.toggle('bare');
  },340);});
 imagePreview.addEventListener('close',()=>clearTimeout(soon));imagePreview.addEventListener('keydown',()=>imagePreview.classList.remove('bare'));
}
el('previewStar').onclick=async()=>{const {id}=previewJob,{starred}=data.jobs.find(j=>j.id===id)??previewJob;showStar(el('previewStar'),{starred:!starred});await setStars([id],!starred);const now=data.jobs.find(j=>j.id===id);if(now&&previewJob?.id===id){previewJob=now;showStar(el('previewStar'),now);if(!starred&&now.starred&&imagePreview.open)offerFolder(now);}};
el('previewEdit').onclick=()=>{const j=previewJob;noctqLarge.leave();studio.change(j);};
el('previewBack').onclick=()=>{const {id}=previewJob;imagePreview.close();void archiveNow([id],false);};
el('previewRetry').onclick=()=>{const j=previewJob;noctqLarge.leave();redo(j);};
el('previewCancel').onclick=()=>{const {id}=previewJob;imagePreview.close();void leaveLine([id]);};
function previewDelete(on){
 if(!on&&el('previewDelete').contains(document.activeElement))imagePreview.querySelector('.image-preview-close').focus({preventScroll:true}); // Else no key would reach the large view any more.
 el('previewDelete').hidden=!on;el('previewDrop').setAttribute('aria-expanded',String(on));
}
// Move only when the deletion starts. Cancelling a confirmation keeps the same picture.
function afterDrop(ids){
 const all=previewList(),at=previewAt(all),stays=k=>!ids.includes(k.id);
 const next=at<0?null:all.slice(at+1).find(stays)??all.slice(0,at).reverse().find(stays);
 if(next)fillPreview(next);else imagePreview.close();
}
function dropPreview(group){
 const j=previewJob;previewDelete(false);
 if(group)void trashFamily(familyOf(j),el('previewDrop'),null,placeOf(j));else void archiveNow([j.id],true);
}
el('previewDrop').onclick=e=>{
 if(samePress(e)||archiving&&!atWork)return;
 const n=groupAt(familyOf(previewJob),placeOf(previewJob));
 if(n<2)return dropPreview(false);
 el('previewAll').textContent=allToTrash(n);previewDelete(el('previewDelete').hidden);
};
el('previewOnly').onclick=()=>dropPreview(false);el('previewAll').onclick=()=>dropPreview(true);
imagePreview.addEventListener('cancel',e=>{
 if(!el('previewDelete').hidden){e.preventDefault();previewDelete(false);}
});
imagePreview.addEventListener('pointerdown',e=>{
 if(!e.target.closest('#previewDelete,#previewDrop'))previewDelete(false);
});
setIcon(el('previewDrop'),'移到垃圾桶','M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5');setIcon(el('previewSave'),'下載成品','M12 3v12m-5-5 5 5 5-5M5 16v4h14v-4');
previewPhoto.onload=()=>{if(previewPhoto.naturalWidth){if(!previewJob.result){previewPhoto.hidden=false;return;}if(previewPhoto.last&&!previewPhoto.dataset.whole){holdView(previewPhoto.getAttribute('src'));keepBeside(previewBeside);}previewState.hidden=true;previewPhoto.hidden=false;if(imagePreview.open)previewZoom.refresh();if(!previewJob.result.size&&previewPhoto.last&&(previewJob.wide||!previewJob.result.whole||Math.max(previewPhoto.naturalWidth,previewPhoto.naturalHeight)<2048)){previewJob.result.size=[previewPhoto.naturalWidth,previewPhoto.naturalHeight];previewPlace();}}};
previewPhoto.onerror=()=>{if(imagePreview.open&&previewJob.result){
 const {url}=previewJob.result;if(viewOf(previewJob.result)!==url&&!previewPhoto.dataset.whole){previewPhoto.dataset.whole=url;return bringIn(previewPhoto,[previewPhoto.naturalWidth?previewPhoto.currentSrc:'',url]);}
 const missing='無法載入原圖，檔案可能已移動。';if(previewPhoto.dataset.whole&&previewPhoto.naturalWidth){delete previewPhoto.dataset.whole;return toast(missing);} // The smaller one stays, and it is tried again when somebody enlarges it once more.
 previewPhoto.hidden=true;previewState.hidden=false;previewState.textContent=missing;}};
imagePreview.addEventListener('pointerdown',e=>{backdropDown=e.target===imagePreview;});
imagePreview.addEventListener('click',e=>{if(backdropDown&&e.target===imagePreview)imagePreview.close();backdropDown=false;});
imagePreview.addEventListener('close',()=>{
 if(imagePreview.open)return;
 renderReel();endOffer();detailsSheet.close();previewCurtain.show(null);bringIn(previewPhoto,[]);previewZoom.reset();previewPhoto.removeAttribute('src');previewPhoto.hidden=true;
 const trigger=previewTrigger;previewTrigger=null;
 if(returnToDetails){const back=returnToDetails;returnToDetails=null;back();return;}
 stayWith(previewJob?.id);
 // The close event is queued. The user may already be typing on home.
 if(studio.making()||studio.home()&&document.activeElement===prompt||el('compareDialog').open||el('readDialog').open&&!el('readDialog').contains(trigger))return;
 (trigger?.isConnected&&trigger.checkVisibility()?trigger:cameBack(trigger)??restingPlace()).focus({preventScroll:true});
});
// Two fingers on any picture of the page take it from there to the whole screen, whatever a press on it does. It never leaves the fingers.
// Where the picture stands only says which one it is, so a list may draw itself anew meanwhile.
const LARGE_ONES='.image-preview-frame,.compare-track,.draw-work',LAYERS='dialog,.side,.history,.sheet,#isle,.composer,#toast'; // The first ones do it themselves. What lies below one of the others is not meant.
function pictureUnder(x,y){
 for(const e of document.elementsFromPoint(x,y)){
  if(e.localName==='img')return e.closest(LARGE_ONES)||e.id==='canvasVeil'?null:e.naturalWidth?e:null;
  if(e.matches(LAYERS))return null;
 }
 return null;
}
// The same picture for the large view: what openImagePreview asks for.
function largeOf(img){
 if(img.id==='canvasPhoto')return studio.large();
 const at=new URL(img.currentSrc,location.href),trigger=img.closest('button')??img,of=at.searchParams.get('of'),id=/^\/(?:image|reference|api\/thumb)\/([^/]+)$/.exec(at.pathname)?.[1];
 const job=id&&everyJob().find(j=>j.id===id);
 // One of a group, with the others of it.
 if(job?.result&&!of&&!at.pathname.startsWith('/reference/')&&img.closest('#readDialog'))return [job,trigger,window.noctqRead.pictures,img];
 if(job?.result&&img.closest('.batch-dialog'))return [job,trigger,window.noctqBatchView.pictures,img];
 if(job?.result&&!of&&!at.pathname.startsWith('/reference/'))return img.closest('.history')?[job,trigger,()=>visibleJobs,img]:[job,trigger,()=>studio.pictures(placeOf(job)),img];
 // Any other picture, with those beside it.
 const full=i=>{
  const url=new URL(i.currentSrc||i.src,location.href),own=url.pathname.split('/').pop(),of=url.searchParams.get('of'),known=url.pathname.startsWith('/api/thumb/')&&(/^(?:reference2|style_ref2?)$/.test(of)?'/'+of+'/'+own:everyJob().find(j=>j.id===own)?.reference_url);
  const less=/^\/api\/training\/.+\/picture\//.test(url.pathname)&&url.searchParams.get('of')!=='trial',more=what=>{const to=new URL(url);to.searchParams.set(what,'1');return to.href;};
  return {title:i.alt||i.closest('[title]')?.title||'圖片',result:{url:known||(less?more('large'):url.href),...(less?{whole:more('whole')}:{}),...(i.naturalWidth&&!known&&!less?{size:[i.naturalWidth,i.naturalHeight]}:{})}};
 };
 const row=img.closest('#trainGrid,#picStrip,#liveTrials,#trainScenes,#infoRefs,.asked-pictures'),all=[...(row?.querySelectorAll('img')??[])].filter(i=>i.checkVisibility()&&i.currentSrc),mine=full(img),list=all.map(i=>i===img?mine:full(i));
 return [mine,trigger,()=>list,img];
}
let pair=null;
const pressed=new Set(),spent=new Set(); // The fingers that are down, and those of them that zoomed or swiped a picture. Their end is no press.
document.addEventListener('pointerdown',e=>{if(e.isPrimary){pressed.clear();spent.clear();}pressed.add(e.pointerId);},true);
for(const type of ['pointerup','pointercancel'])document.addEventListener(type,e=>pressed.delete(e.pointerId),true);
document.addEventListener('click',e=>{
 if(spent.has(e.pointerId)){e.preventDefault();e.stopImmediatePropagation();return;}
 const img=e.pointerType==='touch'&&!noctqCurtain.has(e.target)?pictureUnder(e.clientX,e.clientY):null;if(!img)return;
 const r=lies(img);lastPress={t:e.timeStamp,x:e.clientX,y:e.clientY,u:(e.clientX-r.x)/r.w,v:(e.clientY-r.y)/r.h};
},true);
// A finger that rests on a picture or a button means nothing by it. The menu of the browser would only be in the way. Words can still be marked.
let lastPointer='';const byFinger=on=>document.documentElement.classList.toggle('by-finger',on);
document.addEventListener('pointerdown',e=>{lastPointer=e.pointerType;byFinger(lastPointer!=='mouse');},true);byFinger(finger.matches);
document.addEventListener('contextmenu',e=>{if(pair||(e.pointerType||lastPointer)==='touch'&&e.target.closest?.('img,svg,canvas,button,a,summary,label,.job,.tile-slot,#canvasSurface,.image-preview-frame,.batch-card,.vstep'))e.preventDefault();},true);
document.addEventListener('touchstart',e=>{
 if(pair||e.touches.length!==2||imagePreview.open&&!detailsSheet.open||pageLarge())return;
 const [a,b]=[...e.touches].map(t=>({id:'t'+t.identifier,x:t.clientX,y:t.clientY})),m=between(a,b),img=pictureUnder(m.x,m.y)??pictureUnder(a.x,a.y)??pictureUnder(b.x,b.y);
 if(!img||img.id==='canvasPhoto'&&!narrow.matches)return;
 pair={img,a:{...a},b:{...b},from:[a,b],wide:m.wide,large:false};for(const id of pressed)spent.add(id);
 // The fingers belong to what they came down on, also when that has left the page.
 const nodes=new Set([...e.touches].map(t=>t.target)),types=['touchmove','touchend','touchcancel'];
 pair.end=()=>{for(const n of nodes)for(const type of types)n.removeEventListener(type,onPair);pair=null;};
 for(const n of nodes)for(const type of types)n.addEventListener(type,onPair,{passive:false});
},{capture:true,passive:false});
function onPair(e){
 const mine=pair,ends=e.type!=='touchmove';if(!mine)return;
 for(const t of e.changedTouches){
  const f=[mine.a,mine.b].find(f=>f.id==='t'+t.identifier);if(!f)continue;
  if(ends){f.up=true;if(mine.large)previewZoom.lift(f.id,e.timeStamp);}
  else{f.x=t.clientX;f.y=t.clientY;if(mine.large)previewZoom.move(f.id,f.x,f.y,e.timeStamp);}
 }
 if(ends){if(mine.a.up&&mine.b.up||!e.touches.length)mine.end();return;}
 if(!mine.large){
  const by=between(mine.a,mine.b).wide-mine.wide;
  if(by>6&&!mine.a.up&&!mine.b.up)bringLarge(mine);
 }
 if(e.cancelable)e.preventDefault();
}
function bringLarge(mine){
 const {img}=mine;mine.large=true;if(!img.isConnected)return; // It went away under the fingers.
 const at=lies(img),line=img.id==='canvasPhoto'?studio.line():null;openImagePreview(...largeOf(img));if(!imagePreview.open)return;
 if(narrow.matches&&!returnToDetails)imagePreview.classList.add('bare');
 previewZoom.take(at,mine.from,()=>imagePreview.close());
 for(const f of [mine.a,mine.b])previewZoom.move(f.id,f.x,f.y,performance.now());previewCurtain.take(line);
}
el('keys').onclick=()=>{if(!el('keysDialog').open)el('keysDialog').showModal();};
el('keysDialog').addEventListener('close',()=>{if(document.activeElement===document.body)restingPlace().focus({preventScroll:true});});
// ? opens the list wherever pictures are looked at. The box for the words keeps the cursor while nobody sees it, and then nobody writes.
document.addEventListener('keydown',e=>{
 if(e.key!=='?'||e.defaultPrevented||e.isComposing||e.repeat||e.ctrlKey||e.altKey||e.metaKey||!(e.target instanceof Element)||document.querySelector('dialog[open]:not(.batch-dialog,#imagePreview),.context-menu'))return;
 const box=e.target.closest('textarea,input:not([type=checkbox],[type=radio],[type=range]),[contenteditable]:not([contenteditable="false"])');if(box&&(box!==prompt||studio.making()||studio.home()))return;
 e.preventDefault();el('keys').click();
});
document.addEventListener('keydown',e=>{
 if(e.defaultPrevented||e.isComposing||e.repeat||document.querySelector('dialog[open]:not(.batch-dialog,#imagePreview)'))return; // What was deleted in the large view comes back there.
 const t=e.target;if(!(t instanceof Element)||t.closest('textarea,select,[contenteditable]:not([contenteditable="false"]),input:not([type=checkbox])'))return;
 const ctrl=e.ctrlKey||e.metaKey,key=e.key.toLowerCase();
 // The offer to undo also comes from the strip and from the sheet of versions. What the message on the screen offers comes first.
 const offered=undoAction&&el('undoLabel').textContent==='復原';
 if(ctrl&&!e.altKey&&!e.shiftKey&&key==='z'&&(atWork||!archiving&&(offered||lastArchive?.expires>Date.now()))){e.preventDefault();if(offered)el('undoArchive').click();else undoArchive();return;}
 if(document.querySelector('dialog[open]')||!el('history').contains(t)&&t!==el('undoArchive'))return;
 if(ctrl&&!e.altKey&&!e.shiftKey&&key==='a'&&visibleJobs.some(eligible)&&!archiving){e.preventDefault();if(!managing){managing=true;selected.clear();}void noctqChoose.put(visibleJobs.filter(eligible),rowPiled(),true);}
 else if(!ctrl&&!e.altKey&&!e.shiftKey&&key==='delete'&&!showTrash&&selected.size&&!archiving){e.preventDefault();confirmArchive([...selected]);}
 else if(!ctrl&&!e.altKey&&key==='escape'&&managing){e.preventDefault();managing=false;selected.clear();draw();el('manage').focus();}
});
function visionControls(){
 const inUse=reading||occupied()||!!data.analyzing||sending||!!candidates;
 el('insight').hidden=!slots[0]&&!reading;el('describe1').disabled=!slots[0]||!!slots[0].waits||inUse;
 el('describeFull').disabled=!slots[0]||!!slots[0].waits||inUse;el('visionFocus').disabled=inUse;el('describe2').hidden=!slots[1];el('describe2').disabled=!slots[1]||!!slots[1].waits||inUse;
 const note=['style','original'].map(k=>[k,medianDuration(recentVision(k))]),name={style:'風格分析',original:'詳細描述'},limit=slowHelper()?{style:'最久約 7 分鐘',original:'最久約 13 分鐘'}:{style:'最久約 3 分鐘',original:'最久約 9 分鐘'};
 el('visionTime').textContent=note.map(([k,t])=>name[k]+(t?'約 '+formatDuration(t):limit[k])).join('，')+'。分析時不能生圖。';
 updateVisionProgress();noctqTake.draw();
}
const visionStages={prepare:'整理參考圖',gpu:'檢查顯卡',loading:'啟動讀圖服務',analyze:'Qwen 正在分析畫面',release:'分析完成，正在釋放顯存'};
function updateVisionProgress(){
 const busy=reading||!!data.analyzing&&data.vision?.stage!=='prompt';
 if(el('visionProgress').hidden!==!busy)el('visionProgress').hidden=!busy;
 if(!busy)return;
 const s=data.vision;
 const started=reading?visionStart:Date.parse(s?.started??'');
 const elapsed=Number.isFinite(started)?Math.max(0,Math.floor((Date.now()-started)/1000)):null;
 const title=(reading?['底圖','參考圖'][readingSlot-1]+' · ':'')+(translatingStyle?'整理中文對照':visionStages[s?.stage]??(reading?'等待分析回應…':'另一個分頁正在讀圖'));
 if(el('visionStatus').textContent!==title)el('visionStatus').textContent=title;
 const elapsedText=elapsed===null?'':'已用 '+elapsed+' 秒';
 if(el('visionElapsed').textContent!==elapsedText)el('visionElapsed').textContent=elapsedText;
 const typical=reading?visionTypical:null;
 const remaining=typical&&elapsed!==null?typical-elapsed:null;
 const estimate=pollingError?'正在重新連線':s?.stage==='release'?'分析結束 · 正在釋放顯存':
  remaining===null?'尚無同類耗時，暫無預估':remaining>0?'分析約剩 '+formatDuration(remaining):'已超過估計時間，等候模型回覆';
 if(el('visionETA').textContent!==estimate)el('visionETA').textContent=estimate;
 const note=remaining===null?(reading?'完成後會記下耗時，供下次估算。':'分析完成後即可生圖。'):'依最近同類分析耗時估算，實際時間隨圖片和輸出長度變動。';
 if(el('visionNote').textContent!==note)el('visionNote').textContent=note;
}
function finishVisionRequest(){
 clearInterval(visionTimer);visionTimer=null;
 reading=false;readingSlot=0;visionStart=0;
 // The describe API is terminal: a stale jobs snapshot must not keep this request busy.
 data={...data,analyzing:false,vision:null};listingTag=null;listingBody=null;
 visionControls();setButton();
 void poll();
}
async function describe(i,original=false){
 if(reading||occupied()||data.analyzing||!slots[i])return;const s=slots[i], prior=i===0?previous?.id:null;
 visionKind=original?'original':'style';visionTypical=medianDuration(recentVision(visionKind));
 reading=true;readingSlot=i+1;visionStart=Date.now();el('styleAnswer').hidden=true;setButton();visionControls();err();visionTimer=setInterval(()=>{updateVisionProgress();showRuntime()},1000);poll();try{
  const requestedFocus=el('visionFocus').value.trim();
  const styleFocus='Describe only transferable look (palette, light, texture, rendering); exclude original subject, outfit, objects, setting, pose and layout.';
  const focus=!original&&intent==='style'?[styleFocus,requestedFocus].filter(Boolean).join(' ').slice(0,300):requestedFocus;const body=prior?{previous:prior,focus,bilingual:true}:{upload:await bytes(s.file),focus,bilingual:true};
  const r=await fetch(original?'/api/describe-original':'/api/describe',{method:'POST',signal:patience(original?535000:190000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(withHelper(body))});
  const j=await r.json();if(!r.ok)throw Error(j.error??'讀圖未完成。');
  if(slots[i]!==s&&studio.box().slots[i]!==s){toast('圖片已更換，未套用舊圖的分析。');return;}
  if(original&&(!j.original||!j.prompt_pair?.zh||!Array.isArray(j.source_size)))throw Error('詳細描述沒有完成。');
  const english=(j.prompt_pair?.en??j.prompt??'').trim();
  if(!english)throw Error('未取得英文分析，草稿未變更。');
  let chinese=j.prompt_pair?.zh?.trim()||'';
  if(!chinese){
   // Older boards return English only. Send just that text to the local helper.
   translatingStyle=true;updateVisionProgress();showRuntime();
   try{
    const chunks=english.match(/[\s\S]{1,500}(?:$|(?=\s))/g);
    if(!chunks||chunks.join('')!==english||chunks.length>3)throw Error('分析文字過長。');
    const lines=[];
    for(const part of chunks){
     if(slots[i]!==s&&!studio.box().slots.includes(s))break;
     const translated=await fetch('/api/prompt-preview',{method:'POST',signal:patience(110000),
      headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(withHelper({text:part.trim()}))});
     if(!translated.ok)throw Error('翻譯未完成。');
     const out=await translated.json();
     if(!out.zh?.trim())throw Error('未取得翻譯。');
     lines.push(out.zh.trim());
    }
    chinese=lines.join(' ');
   }catch{chinese='';}finally{translatingStyle=false;}
  }
  const aside=studio.box().slots[i]===s; // Somebody is on home meanwhile, and the picture waits with its sentence.
  if(slots[i]!==s&&!aside){toast('圖片已更換，未套用舊圖的分析。');return;}
  styleText=english;reportSlot=i;
  recordVision((Date.now()-visionStart)/1000);
  if(!original&&noctqTake.took(s,english))return;
  el('styleZh').textContent=chinese||'未取得中文對照，已保留英文分析。';
  el('styleHeading').textContent=original?'底圖詳細描述 · 原圖 '+j.source_size.join(' × '):['底圖','參考圖'][i]+(focus?' · 指定重點分析':' · 風格分析');
  el('copyStyleZh').disabled=!chinese;
  const later=aside||!!talk?.typing(); // The report would lie over the box in the middle of a word.
  el('styleText').textContent=styleText;el('styleAnswer').hidden=later;studio.refreshReport();
  el('styleZh').scrollTop=el('styleText').scrollTop=0;
  if(!later&&!matchMedia('(min-width: 1000px)').matches)el('styleAnswer').scrollIntoView({block:'nearest'});
  if(later)toast(chinese?'中英分析已完成。':'英文分析完成，中文未取得。',()=>{if(studio.home())studio.goOn(true);el('viewReport').click();},'查看');
  else toast((chinese?'中英分析已完成，':'英文分析完成，中文未取得，')+'尚未加入提示詞。');
 }catch(e){noctqTake.failed();err(reason(e,'讀圖沒有完成，提示詞未變更。'));}
 finally{finishVisionRequest();}
}
el('describeFull').onclick=()=>describe(0,true);
el('copyStyleZh').onclick=()=>copy(el('styleZh').textContent,'已複製中文描述。');
el('describe1').onclick=()=>describe(0);el('describe2').onclick=()=>describe(1);
el('dismissStyle').onclick=()=>{el('styleAnswer').hidden=true;caret();queueMicrotask(()=>talk?.back());}; // After the reader, which gives the focus to the prompt.
el('copyStyle').onclick=()=>copy(styleText,'已複製風格提示詞。');
el('applyStyle').onclick=()=>{
 if(styleText.length>limits.prompt){err('詳述超過生圖欄的 '+limits.prompt.toLocaleString()+' 字上限，請複製英文後選取需要的段落。完整內容仍保留在上方。');return;}
 if(intent==='style'){
  const old=adoptedStyle;touchComposer();adoptedStyle=styleText;el('styleAnswer').hidden=true;controls(true);count();save();caret();
  toast('已採用風格，再寫你要的新場景。',()=>{adoptedStyle=old;controls(true);save();});return;
 }
 const joined=[prompt.value.trim(),styleText].filter(Boolean).join('\n\n');
 if(joined.length>limits.prompt){err('加入後會超過 '+limits.prompt.toLocaleString()+' 字，請縮短原本的提示詞。');return;}
 replacePrompt(joined,'已加到提示詞，尚未送出。');el('styleAnswer').hidden=true;caret();
};

// The words before the last big change. They stay one press away until somebody types on, and so does the way forward again.
let wordsBack=null;
// draft: a whole change, with its picture, that a photo of one's own took the place of.
const stepsBack=()=>!!wordsBack&&prompt.value===wordsBack.now&&(!!wordsBack.draft||!!wordsBack.text&&wordsBack.text!==wordsBack.now);
// Also after a change by hand or a reload: the sentence that a written text was made from is never lost.
const cameFrom=()=>written?.from&&reviewed()&&written.from!==prompt.value.trim()?written.from:'',canGoBack=()=>stepsBack()||!!cameFrom();
// came: what is to stay out because of these words. It goes with the ones that were there, and comes back with them.
function putWords(text,mark,came=guests){wordsBack={text:prompt.value,mark:written,guests,now:text,undone:false};written=mark;guests=came;prompt.value=text;renderNegative();prompt.dispatchEvent(new Event('input',{bubbles:true}));}
function goBack(){if(!stepsBack()){putWords(cameFrom(),null);wordsBack.undone=true;fitWriting();return;}const {text,mark,undone,draft,write,guests:came}=wordsBack;if(draft)return studio.exchange(draft,!undone);putWords(text,mark,guestsFrom(came));wordsBack.undone=!undone;if(write!==undefined){wordsBack.write=writes.avoid;writes.avoid=write;renderNegative();count();save();}fitWriting();}
// write: whether the writer looked after the words to avoid of a change. A proposal that brings some turns it on, and it goes back with the words.
function replacePrompt(text,message,mark=written,came=guests){
 const old=prompt.value,before=written,had=guests;
 putWords(text,mark,came);toast(message,()=>{if(prompt.value!==text)return toast('提示詞已再次修改，沒有復原。');putWords(old,before,had);wordsBack.undone=true;fitWriting();});
}
{
 // A phone has no key for undo. What is wiped out by hand, or pasted over, comes back the same way.
 let old='',wiped=0,spelling=false,instead=false; // spelling: a word is being put together out of several letters. Only the first of them takes the place of what was marked, and the way back stays until the word is there: instead.
 prompt.addEventListener('compositionstart',()=>{spelling=instead=false;});
 prompt.addEventListener('beforeinput',e=>{old=prompt.value;wiped=e.isComposing&&spelling?0:prompt.selectionEnd-prompt.selectionStart;spelling=e.isComposing;});
 prompt.addEventListener('input',e=>{
  if(!e.isTrusted){wiped=0;return;}
  // The box is empty, or other words stand in place of all that stood there: that sentence is over, and what came with it goes.
  const came=guests,all=!!old.trim()&&wiped>=old.length,over=came!==NO_GUESTS&&!!old.trim()&&(all||!prompt.value.trim());if(over){guests=NO_GUESTS;renderNegative();}
  wordsBack=instead&&e.isComposing&&wordsBack?.now===old?{...wordsBack,now:prompt.value}:Math.max(wiped,old.length-prompt.value.length)>=20||over&&all?{text:old,mark:written,guests:came,now:prompt.value,undone:false}:null;instead=e.isComposing&&!!wordsBack;wiped=0;
 },true);
}
// The settings that a diagnosis proposes, but for the writing, which needs the new words first. Gives what was changed, and what this workbench or this picture does not have.
// chat: they come with a prompt of the conversation.
function takeSettings(set,chat=false){
 const done=new Map(),missed=[],news=usesText(),plain=t=>setWords(t).replace(/[「」『』\s]/g,'').toLowerCase(),steps=pickedSteps(),bold=noctqWays.bold();
 const TAKE={
  steps:v=>{if(v==='turbo'&&!PAGE.turboLora)return false;if(v==='turbo'&&noctqWays.bold())noctqWays.usually();if(news){allSteps=v!=='turbo';fineSteps=v==='fine';}else editSteps=v;},
  way:v=>{noctqWays.take(v==='usual'?{}:{sampler:'er_sde',schedule:'simple'});},
  quality:v=>{const key=Object.keys(presets).find(k=>k===v||plain(presets[k].label)===plain(v));if(!key)return false;wantedPreset=key;renderChoices();},
  style:v=>{const own=ownLooks.find(x=>plain(x.name)===plain(v)),ours=looks.find(x=>plain(x.name)===plain(v)),key=own||plain(GAME_LOOK.name)===plain(v)?'m:'+(own??GAME_LOOK).name:ours?'s:'+ours.id:'';if(!key&&!/^(?:不套用|不指定|無|没有|沒有|不用|none)$/.test(plain(v)))return false;noctqPlan.tap('style');art=key?{key,values:{}}:{...NO_ART};artPicked=true;},
  strength:v=>{if(!artNow()?.lora)return false;const now=artUse();noctqPlan.tap('style');art={...now,strength:Number(v)};artPicked=true;},
  seed:v=>{testSeed.value=v;noctqChain.borrow(false);renderSeed();},
  count:v=>{noctqPlan.tap('count');quantity.value=v;setButton();},
  shape:v=>{const key=Object.keys(ASPECT_NAMES).find(k=>k===v||ASPECT_NAMES[k]===v);if(!key||!news)return false;noctqPlan.tap('shape');wantedAspect=key;renderChoices();},
  // They are for this one sentence. A diagnosis gives the whole list for it, so what he wrote himself rests unless it is named. A prompt of the conversation comes beside his own.
  avoid:v=>{const words=partsOfList(v),named=words.join('\n');bringGuests(words,false,chat?[]:partsOfList(ownList()).filter(w=>!onList(named,w)&&!(news&&onList(negativePrompt,w))));if(!news)writes.avoid=true;},
  write:()=>{},
 };
 // The fast steps put the way back to the usual one, so a way that comes with them is taken after them. The strength is of the style that comes with it.
 const ORDER=['way','style','strength'],at=key=>ORDER.indexOf(key);
 for(const [key,value] of [...set].sort((a,b)=>at(a[0])-at(b[0])))if(TAKE[key]?.(value)===false||!TAKE[key])missed.push(settingName(key,value));else done.set(key,settingName(key,value));
 // The way and the steps change each other, so both are told as they stand now.
 if(done.has('steps')||pickedSteps()!==steps)done.set('steps',settingName('steps',pickedSteps()));
 if(bold&&!noctqWays.bold()&&!done.has('way'))done.set('way',settingName('way','usual'));
 return {done:[...done.values()],missed};
}
// The new words of a diagnosis go into the box with the picture that they are for, see diagnose.js. One press takes all of it back.
// name, id, of, family: which picture. Without an id a new picture is drawn. set: the settings that go along, as [key, value] of settingsOf(). All others stay.
// chat: any prompt of the conversation. here: for the picture that lies in the box, which stays with all that belongs to it. photo: a picture that was attached, when no job is known for it.
async function takeNext(text,{name='',id='',of='',family='',chat=false,here=false,photo=null}={},set=[]){
 if(id&&!data.jobs.some(j=>j.id===id))await wholeFamily(family).catch(()=>{}); // It is older than what is loaded.
 let file=null,job=id&&of==='result'?data.jobs.find(j=>j.id===id&&j.result&&!j.missing&&!j.archived_at):null,gone='';
 if(!job&&photo){file=new File([photo],name+'.png',{type:photo.type});id='';}
 else if(id&&!job)try{if(of==='result')throw Error();file=await priorFile('/'+of+'/'+id,name+'.png');}catch{gone=name;}
 const before=snapshotDraft(),was=studio.current(),wall=studio.onWall(),writing=studio.making();
 const change=!!(job||file||here||gone&&slots[0]&&!studio.home());studio.goFor(change?'change':'new');const other=studio.box(change?'new':'change'),mine=snapshotDraft(),area=!!regionFile;epoch++; // Each kind has its own sentence, and the other one is not touched.
 // The words are written for this one picture. A second picture and a wider format of an older draft would make another edit of it.
 const rest=!id&&!file||gone?[]:[slots[1]&&'參考圖',size.value&&'延伸的範圍'].filter(Boolean);if(rest.length){setSlot(1);el('file2').value='';size.value='';}
 if(job){intent='edit';pin=null;setBase(job,true);studio.show(job);}
 else if(file){
  // The job that brought this picture still has it, so the new one stays in its group. That needs a job without a second picture or an area.
  const from=data.jobs.find(j=>j.id===id);previous=pin=null;intent='edit';setSlot(0,file);slots[0].look=null;if(of==='reference')slots[0].of=from?.options?.previous??from?.options?.copy_of;layAside();
  if(from&&!from.reference2_url&&!from.options?.region_mask)reuse={id,slots:[...slots],region:null};
 }else if(here){if(!studio.making()&&studio.onWall())studio.toBase();}else if(!change&&!chat)intent='edit';
 const wish=Object.fromEntries(set),news=usesText(),looked=writes.avoid,had=guests;
 // Another proposal takes the place of the one before, and of what came with that. A diagnosis that says nothing about it means the words that its picture was drawn with.
 guests=NO_GUESTS;if(!chat&&!('avoid' in wish)&&family)guests=cameWith(data.jobs.find(j=>familyOf(j)===family&&!!j.reference_url===change));
 const {done,missed}=takeSettings(set,chat),came=guests,left=change&&'avoid' in wish?avoidNow().trim():'';guests=had;
 // Its words are finished, so nobody writes more, unless that is what it proposes. What an edit leaves out is in them already.
 // A prompt of the conversation is no more than what somebody typed: the writer does with it, and with what an edit leaves out, what it always does.
 putWords(text,chat||wish.write==='on'?null:{text,...(left?{avoid:left}:{})},came);
 if(wish.write){writes[writeKind()]=wish.write==='on';wroteAs=null;if(change)writes.avoid=wish.write==='on';}if('avoid' in wish&&!news)wordsBack.write=looked;controls(true);renderNegative();count();save();
 studio.library(false);studio.info(false);if(file)studio.source();else studio.make(true);
 if(caret())prompt.setSelectionRange(text.length,text.length);
 if(chat)toast((gone?after(gone)+'已經不在。':'')+(change?here?'已放進輸入框，底圖沒有換。':'已放進輸入框，底圖是'+name+'。':'已放進輸入框，會畫新圖。')+avoidSaid(wish.avoid,change)+'還沒開始畫。'+(rest.length?'原本的'+rest.join('和')+'先拿掉了。':'')+(area&&!regionFile?'舊選區已移除。':''),back);
 else toast((gone?after(gone)+(change?'已經不在，底圖沒有換。文字已放進輸入框。':'已經不在。文字已放進輸入框，會畫新圖。'):name?'已放進輸入框，底圖是'+name+'。還沒開始畫。':'已放進輸入框，會畫新圖。還沒開始畫。')+(rest.length?'原本的'+rest.join('和')+'先拿掉了。':'')+(area&&!regionFile?'舊選區已移除。':'')+(done.length?'設定改了：'+done.join('、')+'。':'')+(missed.length?'沒有改到：'+missed.join('、')+'。':'')+('avoid' in wish?'「不要出現」只用這次。':''),back);
 el('form').addEventListener('submit',()=>{if(undoAction===back)hideToast();},{once:true}); // Now it is drawn.
 // The draft of before, and the screen of before: all pictures, the one that was looked at, or the box.
 // Words that were typed since then stay one press away, in the box that they were typed in.
 function back(){
  const now=writes.avoid,typed=studio.box(mine.kind),aside=studio.box(other.kind),later=(d,now)=>({text:d.text,mark:d.written,guests:d.guests,now,undone:true}),more=typed.text.trim()&&typed.text!==text;
  // No proposal changes his own lists, so what he typed into them since then stays.
  putDraft({...mine,negative:wantedNegative,avoid:wantedAvoid,...(news?{writes:{...mine.writes,avoid:now}}:{})});if(more){wordsBack=later(typed,mine.text);if('avoid' in wish&&!news)wordsBack.write=now;}
  studio.lay(aside.text!==other.text?{...other,back:later(aside,other.text)}:other);
  if(before.kind==='new')studio.goFor('new');else{const j=data.jobs.find(j=>j.id===was);if(wall)studio.toWall();else if(j)studio.show(j);if(writing)studio.make(true);}
  fitWriting();toast('已復原原本的草稿。'+(more?'剛才多寫的字，在'+(studio.kind()===mine.kind?'':mine.kind==='new'?'主頁的':'改圖的')+'輸入框按「重做」就會回來。':''));
 }
}
// Says where the exclusions went, and when they do nothing. Without new ones, those of before still count.
function avoidSaid(words,change){
 const now=change?wantedAvoid.trim():addedOut(wantedNegative,negativePrompt.trim());
 if(!words)return now?'原本寫的「不要出現」還在：'+shorten(now,40)+'。':'';
 const rests=!change?'':!avoidInEdit()?'寫了要改什麼才會用到':avoidWaits()&&!writesDetails()?'補寫關著，這次用不到':noctqPaper.unheard()==='none'?'你改過的字照送，這次用不到':'',notes=[guestsNow().length&&'只用這次',rests].filter(Boolean).join('，');
 return '不要出現：'+shorten(words,60)+(notes?'（'+notes+'）':'')+(change&&!rests?'，由補寫避開':'')+'。';
}
// Exclusions without a prompt: they come to those that are there, and the words in the box stay as they are. They are for that sentence too, or for the one that he writes next.
function moreToAvoid(said){
 if(!studio.home()&&!slots[0])studio.goFor('new');
 const news=usesText(),looked=writes.avoid,had=guests;touchComposer();
 bringGuests(partsOfList(said),true);if(!news){writes.avoid=true;studio.make(true);}renderNegative();count();save();planAhead();
 const back=()=>{guests=had;if(!news)writes.avoid=looked;renderNegative();count();save();planAhead();};toast((news?'畫新圖時':'改這張時')+avoidSaid(said,!news),back);
 el('form').addEventListener('submit',()=>{if(undoAction===back)hideToast();},{once:true});
}
// The body of a job, up to the choices that only matter once a picture is drawn.
const sentPictures=()=>artNow()?.text&&usesText()&&!backdropNow()?artPictures():[];
// encode: what becomes of a picture. Whoever only asks for the words sends a mark in its place.
async function draftBody(text,drawn=true,encode=bytes){
 await looksReady;
 const mode=intent,mask=regionFile,again=reusable(),look=artNow(),seed=testSeed.value,ready=isLook(),examples=drawn?sentPictures():[],copy=slots[0]?.of,negative=negativeNow(),came=guestsNow(),avoided=avoidInEdit()&&(writesDetails()||!avoidWaits())?avoidInEdit():'';
 if(usesText()&&isOwn(aspectNow())&&!ownNow())throw Error(ownRange());
 const body=await makeImageBody({text,mode,style:adoptedStyle,quality:preset.value,extend:extendTo(),backdrop:backdropNow(),ratio:again?'':aspectNow(),source:again?null:previous?.id,files:again?[]:slots.map(s=>s?.file)},encode);
 if(again)body.reference_from=again;
 else if(mask&&mode==='edit'){body.region_mask=await encode(mask);if(mask.pose)body.pose=await encode(mask.pose);}
 if(body.upload&&copy)body.copy_of=copy; // Which finished picture the file is, see baseNow() in paper.js.
 if(mask&&mode==='edit')body.region_exact=!el('regionReach').checked;
 if(look?.gaps)body.style_gaps=true;
 if(look?.text)body.style={name:look.name,text:look.text,...lookWays(look)};
 // The picture is in this style already. With another file of the style and no words, the file is the change.
 if(look?.text&&wearsArt()&&(text||sameFile()))body.kept=true;
 if(!look&&slots[0]?.look)body.plain=true; // the person took the style off
 if(examples.length)body.style_pictures=await Promise.all(examples.map(x=>encode(x)));
 if(ready)body.look=true;
 if((mode==='style'||!slots[0])&&negative!==null&&negative!==negativePrompt)body.negative=negative.trim(); // The writer hears of it too.
 if(mode==='edit'&&slots[0]&&avoided)body.negative=avoided;
 if(body.negative&&came.length)body.negative_guests=came; // Whoever takes the settings back takes them out of his own list again.
 if(usesText()&&mode!=='style'&&noctqPlaces.count())body.places=noctqPlaces.whole(noctqPlaces.now()); // Their sentences stand in the text already. This is for whoever takes the settings back.
 if(seed!=='')body.seed=Number(seed);
 return body;
}
// The pose of a photo. The area, the figure and the words arrive together, and nothing is drawn before the user has seen them.
// The figure belongs to its area: it goes wherever that file goes, so a draft, a redo and an edited area all keep it.
let poseWords='';
el('poseBox').hidden=!PAGE.pose;
el('posePick').onclick=()=>el('poseFile').click();
el('poseFile').onchange=async()=>{
 const input=el('poseFile'),photo=input.files?.[0],base=slots[0],picked=regionFile&&!regionFile.pose?regionFile:null;input.value='';
 if(!photo||!base)return;
 if(!valid(photo)){err('請選 '+limits.upload_mib+' MiB 以下的 PNG、JPG 或 WebP 照片。');return;}
 if(isBusy()){err('請等目前的工作完成，再選姿勢照片。');return;}
 const source=prompt.value,revision=composerRevision,note=el('regionStatus').textContent,png=(text,name)=>new File([Uint8Array.from(atob(text),c=>c.charCodeAt(0))],name,{type:'image/png'});
 assisting=true;setButton();err();el('regionStatus').textContent='正在讀取姿勢，還不會開始畫…';void poll();let done=false;
 try{
  const body={photo:await bytes(photo),told:!!(poseWords?source.replace(poseWords,''):source).trim(),...(previous?{previous:previous.id}:{upload:await bytes(base.file)}),...(picked?{region_mask:await bytes(picked)}:{})};
  const r=await fetch('/api/pose',{method:'POST',signal:AbortSignal.timeout(190000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(body)});
  const j=await r.json();if(!r.ok)throw Error(j.error??'沒有讀到姿勢。');
  if(prompt.value!==source||revision!==composerRevision||slots[0]!==base){toast('草稿已變更，沒有套用姿勢。');return;}
  const text=poseWords&&source.includes(poseWords)?source.replace(poseWords,()=>j.words):source.trim()?source.trim()+'\n'+j.words:j.words;
  if(text.length>limits.prompt)throw Error('加入姿勢後會超過 '+limits.prompt.toLocaleString()+' 字，請先縮短。');
  touchComposer();regionFile=png(j.mask,'pose-area.png');regionFile.pose=png(j.figure,'pose.png');poseWords=j.words;done=true;
  el('regionFile').value='';el('regionClear').hidden=false;el('regionStatus').textContent='已照照片圈好範圍、寫好文字。看過再開始畫。';
  replacePrompt(text,'姿勢準備好了，還沒開始畫。',{text,look:false});
  el('regionPanel').open=false; // The part and the bones show on the picture.
 }catch(e){err(e.name==='TimeoutError'?'讀取姿勢逾時，草稿沒有變更。':reason(e,'沒有讀到姿勢，草稿沒有變更。'));}
 finally{assisting=false;if(!done)el('regionStatus').textContent=note;controls(true);visionControls();void poll();}
};
function renderPromptHelp(busy=false){
 const canUndo=originalPrompt&&prompt.value===originalPrompt.applied;
 el('promptHelp').hidden=!promptEnabled&&!canUndo;
 el('promptTranslate').hidden=!promptEnabled;
 const n=prompt.value.trim().length;
 el('promptTranslate').disabled=busy||!n||n>500;
 el('promptTranslate').textContent=n>500?'中英對照最多 500 字':'產生中英對照'; // a finger sees no title
 el('promptRestore').hidden=!originalPrompt||prompt.value!==originalPrompt.applied;
 if(!promptEnabled||!promptPair||prompt.value!==promptPair.source)el('promptPair').hidden=true;
}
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
  const back=canGoBack(),name=stepsBack()&&wordsBack.undone?'重做':'復原';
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
 el('wideClear').onclick=el('promptClear').onclick=()=>{putWords('',null,NO_GUESTS);noctqShared.flush();caret();};
 el('wideBack').onclick=el('promptBack').onclick=goBack;
 // A long text goes on below its edges, and never ends in the middle of a line.
 // The line that is written in stays clear. While somebody types it may be the first or the last one that is seen.
 const fade=()=>{prompt.classList.toggle('above',prompt.scrollTop>6);prompt.classList.toggle('below',prompt.scrollHeight-prompt.clientHeight-prompt.scrollTop>6);};
 prompt.addEventListener('scroll',fade,{passive:true});
 for(const kind of ['input','keydown'])prompt.addEventListener(kind,()=>prompt.classList.add('typed'));for(const kind of ['wheel','touchmove'])prompt.addEventListener(kind,()=>prompt.classList.remove('typed'),{passive:true});
 narrow.addEventListener('change',fitWriting);
 // The keyboard goes, and the box gets another height. Who wrote at the end still sees the end.
 let mine=null;prompt.addEventListener('input',e=>{if(e.isTrusted)mine=prompt.value;});for(const kind of ['wheel','touchmove'])prompt.addEventListener(kind,()=>{mine=null;},{passive:true});
 new ResizeObserver(()=>{if(mine!==null&&prompt.value===mine&&prompt.selectionEnd===mine.length)prompt.scrollTop=prompt.scrollHeight;fitWriting();}).observe(prompt);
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
prompt.addEventListener('blur',()=>{if(finger.matches)prompt.scrollTop=0;}); // Without the keyboard the sentence is read, from its start.
// The line that is written in stays in sight when the keyboard comes up.
addEventListener('resize',()=>{if(document.activeElement===prompt&&prompt.selectionEnd===prompt.value.length)prompt.scrollTop=prompt.scrollHeight;});
{
 // The drawer stands before its button in the page. So the Tab key is led into it, and back from its first way.
 el('moreOpen').addEventListener('keydown',e=>{const first=e.key==='Tab'&&!e.shiftKey&&[...el('moreBox').querySelectorAll('button:not([disabled]),a[href],summary')].find(x=>x.checkVisibility());if(first){e.preventDefault();first.focus();}});
 // Whatever is chosen in the drawer takes its place.
 el('moreBox').addEventListener('click',e=>{const way=e.target.closest('.way');if(way&&way.localName!=='summary')openMore(false);});
 el('wayPick').onclick=()=>{if(reelStands()&&el('history').hidden)return noctqChoose.start();studio.browse();if(!managing)el('manage').click();};
 el('wayLine').onclick=()=>el('lineOpen').click();
 el('wayFolders').onclick=()=>noctqFolders.browse();
 el('wayStars').onclick=()=>{studio.library(true);switchHistory(false);el('filter').value='starred';el('filter').dispatchEvent(new Event('change'));};
 el('wayFailed').onclick=()=>{failures.read(...failures.unread());studio.library(true);switchHistory(false);el('filter').value='failed';el('filter').dispatchEvent(new Event('change'));};
 el('wayTrash').onclick=()=>{studio.library(true);switchHistory(true);};
 el('wayTrain').onclick=()=>el('trainOpen').click();
 el('wayCard').onclick=()=>island?.open();el('wayFilm').onclick=()=>location.assign('/video');el('wayFilm').hidden=!document.documentElement.dataset.video;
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
  const home=studio?.home(),tight=innerHeight<=500,gap=spacing('s2'),edge=spacing('s4'),sheet=el('setBox').getBoundingClientRect(); // The open settings of a phone lie over the panel. A message stands above them.
  if(home?f.width:r.width)for(const [name,v] of home?[['--say-x',f.left],['--say-w',f.width],['--say-b',innerHeight-(told.height?told.top:f.top)+(tight?spacing('s1'):gap)],['--say-h',44]]:making?[['--say-x',f.left+gap],['--say-w',f.width-2*gap],['--say-b',sheet.height&&sheet.top<f.top+46+gap&&sheet.bottom>f.top?innerHeight-Math.max(sheet.top,46+gap)+gap:innerHeight-f.top-46-gap],['--say-h',46]]:turned.matches&&!el('lost').hidden&&composer.getBoundingClientRect().left>400?[['--say-x',edge],['--say-w',composer.getBoundingClientRect().left-2*edge],['--say-b',edge],['--say-h',48]]:[['--say-x',r.left],['--say-w',el('moreOpen').getBoundingClientRect().right-r.left],['--say-b',innerHeight-Math.min(top-(parseFloat(getComputedStyle(el('desktop')).getPropertyValue('--row'))||0),told.height?told.top:top)+gap],['--say-h',48]])root.setProperty(name,Math.round(v)+'px');
 };
 placeMessage=look;const watch=new ResizeObserver(look);watch.observe(composer);watch.observe(el('form'));watch.observe(el('nextRow'));watch.observe(el('panelHead'));watch.observe(el('setBox'));addEventListener('resize',look);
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
   opener.classList.toggle('warned',!!wrong.length);opener.title=named+(wrong.length?'，'+wrong.length+' 項要看一下':'');opener.setAttribute('aria-description',wrong.join('\n'));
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
const copyPath='M9 9h11v12H9zM5 15H4V3h11v2',stopPath='M6 6h12v12H6z';
for(const [id,label,d] of [
 ['wideCopy','複製提示詞',copyPath],['diagnoseCopy','複製診斷內容',copyPath],
 ['backToDraft','返回草稿','M20 12H4m7-7-7 7 7 7'],['importUp','上一層','M12 20V4m-7 7 7-7 7 7'],
 ['picDrop','移除這張圖','M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5'],
 ['backupStop','停止備份',stopPath],['trainStop','停止訓練',stopPath],
 ['copyStyleZh','複製中文',copyPath],['copyStyle','複製英文',copyPath],
 ['reload','重新整理','M20 10a8 8 0 1 0-1.5 7M20 4v6h-6']
]){
 const action=el(id);action.replaceChildren();action.classList.add('inline-icon');setIcon(action,label,d);
}
// A finger that moves here scrolls nothing. Without this the browser waits for the end of a scroll, and for half a second it hears no press on a button.
// Where the page goes on below the picture, one finger on it moves the page, as everywhere else.
const ridesPage=e=>e.touches.length===1&&!!e.currentTarget.closest('.goes-on:not(.wall,.making) #canvasFrame')&&el('canvasZoom').value==='fit';
function noScroll(e){if(e.cancelable&&!(e.touches.length>1&&pageLarge())&&!ridesPage(e))e.preventDefault();}
// Somebody has enlarged the page itself. Then two fingers belong to the browser, wherever they are, or there would be no way back.
const pageLarge=()=>(window.visualViewport?.scale??1)>1.01;
window.visualViewport?.addEventListener('resize',()=>document.documentElement.classList.toggle('page-large',pageLarge()));
const calmly=()=>matchMedia('(prefers-reduced-motion: reduce)').matches||document.documentElement.classList.contains('motion-off');
// The middle between two fingers, and how far they are apart. One finger is its own middle.
const between=(a,b=a)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2,wide:Math.hypot(a.x-b.x,a.y-b.y)});
// Past its edge a picture gives way less and less. side: how long the window is there. The second one finds the way that the finger went.
const SOFT=.55,fine=n=>+n.toFixed(4);
const soften=(d,far,side)=>{const o=Math.abs(d)-far;return o<=0?d:Math.sign(d)*(far+side*(1-1/(o*SOFT/side+1)));};
const harden=(d,far,side)=>{const o=Math.min(Math.abs(d)-far,side*.95);return o<=0?d:Math.sign(d)*(far+side*(1/(1-o/side)-1)/SOFT);};
// The last press on a small picture. When the second of two presses reaches the large one that the first has opened, it still counts.
let lastPress=null;
// Every picture that can be enlarged: with the wheel, the mouse, the keys, one finger or two. x and y say how far the middle of the picture
// lies from the middle of its frame, in parts of the size it is drawn with, and times how many times larger than all of it it is. null: as the list says.
// A finger only leaves its place behind. Once in a frame all of it is drawn with one transform, and meanwhile nothing on the page is measured.
// alike: every picture fills its frame as the first one does, whatever its own size is. size: how large the picture really is, while a smaller one stands there.
// away: a second finger is somebody else's here. stage: where the sign with the scale stands. grown: hears when it was enlarged, with the pixels of the screen that one of its own takes.
function wireCanvasZoom(frame,image,select,mirrors=[],{alike=false,size=()=>null,away=()=>false,stage=frame,grown=()=>{}}={}){
 const panes=[[frame,image],...mirrors],fingers=new Map(),boxes=new Map(); // fingers: whatever is down on a picture, {x, y, pane}.
 let x=0,y=0,times=null,first=null; // first: how the first picture fits, also while the next one is on its way.
 let held=null,two=false,taken=null,trail=[],tap=null,touched=-1e9,due=0,ride=0,rest=0;
 function boxOf(box){
  if(!boxes.has(box)){const r=box.getBoundingClientRect(),w=box.clientWidth,h=box.clientHeight;boxes.set(box,{w,h,x:r.left+w/2,y:r.top+h/2});}
  return boxes.get(box);
 }
 function sizeOf(picture){
  const own=[picture.naturalWidth,picture.naturalHeight],told=picture===image?size():null;
  return told&&(!own[0]||Math.abs(own[0]/own[1]/(told[0]/told[1])-1)<.02)?told:own;
 }
 // A picture and its larger version move together, so both count in the pixels of the larger one.
 function natural(picture){
  const own=sizeOf(picture);if(alike)return own;
  const shape=own[0]/own[1];
  return panes.map(([,p])=>sizeOf(p)).filter(([a,b])=>Math.abs(a/b/shape-1)<.01).sort((a,b)=>b[0]-a[0])[0]??[0,0];
 }
 function geometry(pane){
  const [box,picture]=pane,{w,h}=boxOf(box),[nw,nh]=natural(picture);
  if(!w||!h||!nw||!nh)return null;
  const fit=Math.min(w/nw,h/nh);
  if(picture===image)first=fit;
  const lead=alike?fit:first??fit; // what times counts from
  const ratio=times!==null?times*lead:select.value==='fit'?fit:Number(select.value)/100*(alike?fit/(first??fit):1);
  return {w,h,nw,nh,fit,lead,ratio,most:Math.max(fit*2,8),dw:nw*ratio,dh:nh*ratio};
 }
 const room=(long,side)=>Math.max(0,(long-side)/2);
 function bound(v,draw,side){const limit=room(draw,side)/draw;return Math.max(-limit,Math.min(limit,v));}
 const larger=(g,ratio=g.ratio)=>ratio>g.fit*1.001;
 function paint(active=panes[0]){
  const g=geometry(active);if(!g)return;
  const ox=(x-bound(x,g.dw,g.w))*g.dw,oy=(y-bound(y,g.dh,g.h))*g.dh; // how far it was pulled past its edge
  for(const pane of panes){
   const v=pane===active?g:geometry(pane);if(!v)continue;
   const to='translate('+fine(bound(x,v.dw,v.w)*v.dw+ox)+'px,'+fine(bound(y,v.dh,v.h)*v.dh+oy)+'px) scale('+fine(v.ratio/v.fit)+')';
   if(pane[1].style.transform!==to)pane[1].style.transform=to;
  }
 }
 // The scale for a finger, which has no list. A press on it shows all of the picture again.
 const sign=document.createElement('button'),says=document.createElement('span'),word=new Text(' ');says.append(word);sign.type='button';sign.className='zoom-sign';sign.hidden=true;sign.append(says);
 sign.insertAdjacentHTML('beforeend','<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4m11-5v5h5M9 20v-5H4m11 5v-5h5"/></svg>');stage.append(sign);
 sign.onclick=()=>{go(null);frame.focus({preventScroll:true});};
 const mark=()=>frame.toggleAttribute('data-fit',select.value==='fit'); // For the styles. A rule that asks the list itself, with :has(), makes the browser look at the whole page after every change of any list.
 mark();
 // moving: the fingers still hold it. Then only the words on the sign follow, for a change in the list makes the browser look at the whole page again.
 function tell(next,value='wheel',moving=false){
  const large=next!==null&&next>1.005,text=large?(next<9.95?next.toFixed(1):Math.round(next))+' 倍':'';
  if(large&&word.data!==text)word.data=text;
  if(moving&&sign.hidden!==large&&select.value==='wheel')return;
  if(sign.hidden===large)sign.hidden=!large;
  if(large)sign.setAttribute('aria-label','放大 '+text+'，按一下看整張');
  if(next===null||value!=='wheel'){select.value=next===null?'fit':value;mark();return;}
  let opt=select.querySelector('[data-wheel]');
  if(!opt){opt=new Option('','wheel');opt.dataset.wheel='';opt.hidden=true;select.add(opt);}
  const share=next*first*100,percent=(share<10?share.toFixed(1):Math.round(share))+'%';
  if(opt.textContent!==percent)opt.textContent=percent;if(select.value!=='wheel')select.value='wheel';mark();
 }
 // large: as times. Never a scale of the pixels, because a better picture with more of them can come while this one moves.
 // A scale out of the list stays what it is while the picture is only moved.
 function put(pane,large,px,py){let g=geometry(pane);if(!g)return;if(times!==null||Math.abs(large*g.lead/g.ratio-1)>1e-9){times=large;g=geometry(pane);}x=px/g.dw;y=py/g.dh;paint(pane);}
 function halt(){if(ride)cancelAnimationFrame(ride);ride=0;}
 // Somewhere else: the frame has another size, or there is another picture. What moves goes on.
 function refresh(pane=panes[0]){
  boxes.clear();if(image.naturalWidth||size())geometry(panes[0]);
  if(held||ride)return paint(held?.pane??pane);
  const g=geometry(pane)??panes.map(geometry).find(Boolean);if(!g)return;
  x=bound(x,g.dw,g.w);y=bound(y,g.dh,g.h);paint(geometry(pane)?pane:panes.find(geometry));
 }
 function reset(){
  halt();fingers.clear();held=taken=tap=null;two=false;x=y=0;times=null;
  select.querySelector('[data-wheel]')?.remove();tell(null);boxes.clear();for(const [,p] of panes)p.style.transform='translate(0px,0px) scale(1)'; // Nothing is measured here, for the frame often opens only after this.
 }
 // It goes to its place in a quarter of a second, or at once for somebody who wants no motion. to: {times, px, py}, or null for all of it.
 function go(to,{value,pane=panes[0],then=()=>{}}={}){
  halt();held=null;boxes.clear();const g=geometry(pane);if(!g)return;
  const from={times:g.ratio/g.lead,px:x*g.dw,py:y*g.dh},end=to??{times:g.fit/g.lead,px:0,py:0};tell(to&&end.times,value);
  const land=()=>{
   put(pane,end.times,end.px,end.py);if(!to){times=null;x=y=0;}else if(value)times=null;
   ride=0;refresh(pane);settled(pane);then();
  };
  if(calmly())return land();
  float();const began=performance.now(),step=now=>{
   const t=Math.min(1,Math.max(0,now-began)/240),e=1-(1-t)**3,at=k=>from[k]+(end[k]-from[k])*e;
   if(t===1)return land();
   put(pane,at('times'),at('px'),at('py'));ride=requestAnimationFrame(step);
  };
  ride=requestAnimationFrame(step);
 }
 // A picture that was pushed goes on for a while, and comes back when it was pulled past its edge.
 function glide(pane,vx,vy){
  const g=geometry(pane);if(!g)return;
  if(calmly()){refresh(pane);return settled(pane);}
  const large=g.ratio/g.lead,px={at:x*g.dw,v:vx,far:room(g.dw,g.w)},py={at:y*g.dh,v:vy,far:room(g.dh,g.h)};
  const over=a=>a.at-Math.max(-a.far,Math.min(a.far,a.at)),still=()=>[px,py].every(a=>Math.abs(a.v)<.02&&Math.abs(over(a))<.4);
  if(still()){refresh(pane);return settled(pane);}
  let last=performance.now();
  const step=now=>{
   for(let left=Math.min(48,Math.max(1,now-last));left>0;left-=4)for(const a of [px,py]){
    const d=Math.min(4,left),o=over(a);
    if(o)a.v+=(-o*.000256-a.v*.032)*d;else a.v*=Math.exp(-d/325); // a spring at the edge, and a slow end in between
    a.at+=a.v*d;
   }
   last=now;
   if(still()){ride=0;refresh(pane);return settled(pane);}
   put(pane,large,px.at,py.at);ride=requestAnimationFrame(step);
  };
  ride=requestAnimationFrame(step);
 }
 // While it moves, the graphics card holds it. After that it is drawn anew, as sharp as it is.
 function float(){clearTimeout(rest);for(const [,p] of panes)p.style.willChange='transform';}
 function settled(pane){
  clearTimeout(rest);rest=setTimeout(()=>{for(const [,p] of panes)p.style.willChange='';},160);
  const g=geometry(pane);if(g&&larger(g))grown(g.ratio*devicePixelRatio);
 }
 // The place below this point of the window stays where it is.
 function zoomAt(pane,ratio,at){
  halt();boxes.clear();const g=geometry(pane),b=boxOf(pane[0]);
  if(Math.abs(ratio/g.fit-1)<.00001||(g.ratio/g.fit-1)*(ratio/g.fit-1)<-1e-12)ratio=g.fit; // It stops at all of it. A scale that only differs in its last digit is all of it too.
  const px=at.x-b.x-(at.x-b.x-x*g.dw)*ratio/g.ratio,py=at.y-b.y-(at.y-b.y-y*g.dh)*ratio/g.ratio;
  put(pane,ratio/g.lead,px,py);if(ratio===g.fit)times=null;tell(times);refresh(pane);settled(pane);
 }
 // Two presses: all of it, or large around the place that was pressed. For a finger that is its own size too, unless that is hardly larger or very much. spot: the place on the picture, when the first press was elsewhere.
 function toggle(pane,at,touch,spot){
  boxes.clear();const g=geometry(pane),b=boxOf(pane[0]);if(!g)return;
  if(select.value!=='fit')return go(null,{pane});
  const own=1/first,next=touch?Math.max(2,Math.min(5,own)):own,ratio=next*g.lead,on=v=>Math.max(-.5,Math.min(.5,v));
  const u=on(spot?.u??(at.x-b.x)/g.dw-x),v=on(spot?.v??(at.y-b.y)/g.dh-y),w=g.nw*ratio,h=g.nh*ratio;
  go({times:ratio/g.lead,px:bound((at.x-b.x)/w-u,w,g.w)*w,py:bound((at.y-b.y)/h-v,h,g.h)*h},{pane,value:next===own?'100':undefined});
 }
 // Two fingers count wherever they are. One alone moves nothing when it lies on something that has a use of its own.
 const active=()=>fingers.size>1?[...fingers.values()]:[...fingers.values()].filter(f=>!f.idle),middle=list=>between(list[0],list.at(-1));
 const gives=(r,g)=>r<g.fit?g.fit*(r/g.fit)**.4:r>g.most?g.most*(r/g.most)**.3:r,gave=(r,g)=>r<g.fit?g.fit*(r/g.fit)**2.5:r>g.most?g.most*(r/g.most)**(1/.3):r;
 // From here on the fingers hold these places of the picture. It is asked again whenever one comes or goes.
 function hold(){
  halt();held=null;trail=[];const list=active(),pane=list[0]?.pane,g=pane&&geometry(pane);
  if(!g||list.length===1&&!larger(g)&&!taken)return;
  const b=boxOf(pane[0]),m=middle(list),free=!!taken,px=x*g.dw,py=y*g.dh;
  held={pane,free,m,times:(free?g.ratio:gave(g.ratio,g))/g.lead,wide:m.wide,u:(m.x-b.x-(free?px:harden(px,room(g.dw,g.w),g.w)))/g.dw,v:(m.y-b.y-(free?py:harden(py,room(g.dh,g.h),g.h)))/g.dh};float();
 }
 function follow(){
  if(due)cancelAnimationFrame(due);due=0;if(!held)return;
  const {pane,free}=held,list=active(),g=geometry(pane);if(!g||!list.length)return;
  const b=boxOf(pane[0]),m=held.m=middle(list),raw=held.times*g.lead*(list.length>1&&held.wide?m.wide/held.wide:1);
  const ratio=free?Math.min(raw,g.most):gives(raw,g),w=g.nw*ratio,h=g.nh*ratio,px=m.x-b.x-held.u*w,py=m.y-b.y-held.v*h;
  put(pane,ratio/g.lead,free?px:soften(px,room(w,g.w),g.w),free?py:soften(py,room(h,g.h),g.h));if(list.length>1)tell(times,'wheel',true);
  // Start loading the sharp picture as the fingers cross fit, even if they stay down.
  if(list.length>1&&!larger(g)&&larger(g,ratio))grown(ratio*devicePixelRatio);
 }
 function down(id,at){fingers.set(id,at);if(fingers.size>1)two=true;hold();}
 function move(id,px,py,t){
  const f=fingers.get(id);if(!f||f.x===px&&f.y===py)return; // The end of a push says once more where the finger was.
  f.x=px;f.y=py;if(f.from&&Math.hypot(px-f.from[0],py-f.from[1])>12)f.gone=true;if(!held)return;
  trail.push({t,...middle(active())});while(trail.length>3&&t-trail[0].t>90)trail.shift();
  if(!due)due=requestAnimationFrame(follow);
 }
 function lift(id,t=performance.now()){
  if(!fingers.has(id))return;
  follow();const was=held,path=trail,pane=held?.pane??panes[0];fingers.delete(id);
  if(active().length)return hold();
  held=null;const g=geometry(pane),start=taken,both=two;if(!fingers.size)two=false;taken=null;
  if(!g||!was&&!both)return;
  if(both)tell(times);
  if(start&&(times??1)<start.times*1.12)return go(start,{pane,then:start.leave});
  if(both&&g.ratio<g.fit*1.02)return go(null,{pane});
  if(both&&g.ratio>g.most*1.0001){const b=boxOf(pane[0]),w=g.nw*g.most,h=g.nh*g.most;return go({times:g.most/g.lead,px:bound(was?(was.m.x-b.x)/w-was.u:x,w,g.w)*w,py:bound(was?(was.m.y-b.y)/h-was.v:y,h,g.h)*h},{pane});}
  const z=path.at(-1),a=path.find(p=>z.t-p.t<130),ms=z?z.t-a.t:0,fast=ms>5&&t-z.t<80,cap=v=>Math.max(-4,Math.min(4,v));
  glide(pane,fast?cap((z.x-a.x)/ms):0,fast?cap((z.y-a.y)/ms):0);
 }
 function drop(){halt();fingers.clear();held=null;two=false;refresh();}
 // A finger that came down on something else goes on here. The frame has it as soon as the other one has let go of it.
 function grab({id,at:[px,py]}){frame.addEventListener('gotpointercapture',()=>{boxes.clear();if(geometry(panes[0]))down(id,{x:px,y:py,pane:panes[0]});},{once:true});frame.setPointerCapture(id);}
 // The fingers bring a picture along that they hold elsewhere on the page. at: where its middle lies and how wide it is there. leave: what follows when they put it back.
 function take(at,points,leave){
  reset();boxes.clear();const g=geometry(panes[0]),b=boxOf(frame);if(!g)return;
  taken={times:at.w/g.nw/g.lead,px:at.x-b.x,py:at.y-b.y,leave};
  put(panes[0],taken.times,taken.px,taken.py);for(const p of points)down(p.id,{x:p.x,y:p.y,pane:panes[0]});
 }
 select.addEventListener('change',()=>{halt();select.querySelector('[data-wheel]')?.remove();times=null;boxes.clear();const g=geometry(panes[0]);if(g)tell(select.value==='fit'?null:g.ratio/g.lead,select.value);mark();refresh();settled(panes[0]);});
 const observer=new ResizeObserver(()=>refresh());
 // idle: something that lies on the picture and has a use of its own. A second finger makes the two of them hold the picture.
 function listen(node,pane,idle=false){
  node.addEventListener('pointerdown',e=>{
   if(e.button!==0||pane[1].hidden||!idle&&e.target.closest('button'))return;
   if(e.isPrimary){fingers.clear();two=false;}
   if(!fingers.size)boxes.clear();
   if(!geometry(pane))return;
   if(fingers.size&&(away()||pageLarge()))return drop();
   if(!idle||fingers.size)node.setPointerCapture(e.pointerId);
   if(!idle){node.focus({preventScroll:true});e.preventDefault();}
   if(fingers.size<2)down(e.pointerId,{x:e.clientX,y:e.clientY,from:[e.clientX,e.clientY],t:e.timeStamp,pane,idle});
  });
  node.addEventListener('pointermove',e=>move(e.pointerId,e.clientX,e.clientY,e.timeStamp));
  node.addEventListener('pointerup',e=>{
   const f=fingers.get(e.pointerId);if(!f)return;
   const press=e.pointerType==='touch'&&!two&&!idle&&!f.gone&&e.timeStamp-f.t<300&&Math.hypot(e.clientX-f.from[0],e.clientY-f.from[1])<12;
   move(e.pointerId,e.clientX,e.clientY,e.timeStamp);lift(e.pointerId,e.timeStamp);
   if(e.pointerType==='touch')touched=e.timeStamp;
   if(!press){tap=null;return;}
   const now={t:e.timeStamp,x:e.clientX,y:e.clientY},before=[tap,lastPress].find(p=>p&&now.t-p.t<320&&Math.hypot(p.x-now.x,p.y-now.y)<40);
   tap=before?null:now;lastPress=null;if(before)toggle(pane,now,true,before);
  });
  for(const type of ['pointercancel','lostpointercapture'])node.addEventListener(type,e=>lift(e.pointerId));
  node.addEventListener('touchmove',noScroll,{passive:false});
 }
 for(const pane of panes){
  const [box,picture]=pane;
  picture.draggable=false;box.tabIndex=0;
  picture.addEventListener('load',()=>refresh());observer.observe(box);listen(box,pane);
  box.addEventListener('wheel',e=>{
   if(e.ctrlKey||e.metaKey||!e.deltaY||picture.hidden||select.disabled)return;
   boxes.clear();const g=geometry(pane);if(!g)return;
   e.preventDefault();
   const delta=e.deltaY*(e.deltaMode===1?32:e.deltaMode===2?g.h:1);
   const ratio=g.ratio*Math.exp(-Math.max(-160,Math.min(160,delta))*.002);
   zoomAt(pane,Math.max(Math.min(g.fit/4,0.1),Math.min(g.most,ratio)),{x:e.clientX,y:e.clientY});
  },{passive:false});
  box.addEventListener('keydown',e=>{
   const v={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
   const g=geometry(pane);if(!v||!g||e.target!==box)return;
   halt();x+=v[0]*24/g.dw;y+=v[1]*24/g.dh;refresh(pane);e.preventDefault();
  });
  box.addEventListener('dblclick',e=>{
   if(picture.hidden||e.target.closest('button')||e.timeStamp-touched<700)return; // A finger was heard above.
   toggle(pane,{x:e.clientX,y:e.clientY},false);e.preventDefault();
  });
 }
 return {reset,refresh,take,move,lift,grab,join:node=>listen(node,panes[0],true),both:()=>fingers.size>1};
}
// Where a whole picture lies in the window, with what its frame cuts off.
function lies(img){
 const r=img.getBoundingClientRect(),style=getComputedStyle(img),k=(style.objectFit==='cover'?Math.max:Math.min)(r.width/img.naturalWidth,r.height/img.naturalHeight);
 const w=style.objectFit==='fill'?r.width:img.naturalWidth*k,h=style.objectFit==='fill'?r.height:img.naturalHeight*k,[px,py]=style.objectPosition.split(' ').map(v=>/%$/.test(v)?parseFloat(v)/100:.5);
 return {x:r.left+(r.width-w)*px+w/2,y:r.top+(r.height-h)*py+h/2,w,h};
}
// What one finger does on a picture that is not enlarged: a wipe turns to the next one, and a touch opens it. A second finger enlarges, so it ends both.
// near: the picture on that side, or null. It comes in beside the one that goes. Where there is none, the picture gives way a little and comes back.
const calm=matchMedia('(prefers-reduced-motion:reduce)'),smallOf=j=>!j.result.alpha&&j.result.thumb_url&&j.id?j.result.thumb_url+'?w=640':j.result.url;
 // ground: where a finger may start, when that is more than the picture itself. along: what lies on the picture and goes with it.
// A wipe to the right brings the earlier picture, which stands at the left and comes in from there. A key and a sign name the side itself, so the right one brings the later picture.
const wayOf=x=>x>0?1:-1; // So 1 goes back in time.
function wireWipe(box,free,turn,{image=null,down=false,touch=null,near=null,ground=box,along=null}={}){
 const GAP=spacing('s4'),warm=[];
 let from=null,side=0,next=null,cover=null,land=null; // cover: the picture that came in lies on its place until the place shows it itself. land: ends the way of the last wipe at once.
 const shift=to=>{here().style.translate=to;if(along)along.style.translate=cover?'':to;},goes=()=>along&&!cover?[image,along]:[here()];
 const here=()=>cover??image,moved=e=>[e.clientX-from.x,e.clientY-from.y];
 const layer=j=>{const x=document.createElement('img');x.dataset.of=j.result.url;x.className='slide';x.alt='';x.draggable=false;if(j.result.size)showClear(x,j.result);x.src=smallOf(j);box.append(x);return x;};
 const ready=()=>{if(near)for(const by of [1,-1]){const j=near(by);if(j){const x=new Image();x.src=smallOf(j);warm.push(x);}}warm.splice(0,warm.length-4);};
 function uncover(){if(cover&&!image.hidden&&!from&&!land){cover.remove();cover=null;}}
 if(image){new MutationObserver(()=>{if(!image.hidden)void image.decode().catch(()=>{}).then(uncover);}).observe(image,{attributes:true,attributeFilter:['hidden']});image.addEventListener('error',()=>{cover?.remove();cover=null;});}
 const glide=(node,to,ms)=>node.animate([{translate:getComputedStyle(node).translate},{translate:to}],{duration:calm.matches?0:ms,easing:'cubic-bezier(.2,.75,.25,1)',fill:'forwards'});
 function back(){
  const away=next,at=here();next=null;side=0;if(!at)return;
  if(at.style.translate){const w=box.clientWidth+GAP,x=parseFloat(at.style.translate)||0,own=goes().map(n=>glide(n,'0px',160)),ways=[...own];if(away)ways.push(glide(away,(x<0?w:-w)+'px',160));shift('');Promise.all(ways.map(a=>a.finished)).catch(()=>{}).then(()=>{for(const a of own)a.cancel();away?.remove();uncover();});}
  else{away?.remove();uncover();}
 }
 function slide(at){
  const by=side,gone=here(),comes=next,w=box.clientWidth+GAP,ways=[...goes().map(n=>glide(n,by*w+'px',200)),glide(comes,'0px',200)];next=null;side=0;
  let done=false;
  land=()=>{
   if(done)return;done=true;land=null;for(const a of ways)a.cancel();
   shift('');comes.style.translate='';if(gone!==image)gone.remove();cover=comes;turn(...at);ready();uncover();
  };
  Promise.all(ways.map(a=>a.finished)).then(()=>land?.(),()=>{});
 }
 ground.addEventListener('pointerdown',e=>{
  land?.();if(from){from=null;back();}
  if(!e.isPrimary||e.pointerType==='mouse'||!free(e))return;
  from={x:e.clientX,y:e.clientY,t:e.timeStamp};ready();
 });
 ground.addEventListener('pointermove',e=>{
  if(!from||!image||!e.isPrimary)return;
  const [x,y]=moved(e);
  if(Math.abs(x)<Math.abs(y)){next?.remove();next=null;side=0;shift(down?'0 '+Math.max(0,y)+'px':'');return;}
  const by=wayOf(x);if(by!==side){next?.remove();side=by;const j=near?.(by);next=j?layer(j):null;}
  const to=next||!near?x:x*.25;shift(to+'px');if(next)next.style.translate=to-by*(box.clientWidth+GAP)+'px';
 });
 ground.addEventListener('pointerup',e=>{
  const at=from&&e.isPrimary&&free(e)?moved(e):null,quick=from&&e.timeStamp-from.t<260;from=null;if(!at)return back();
  const [x,y]=at.map(Math.abs),far=Math.max(x,y)>=48||quick&&x>=24&&x>y*1.5;
  if(far&&image)spent.add(e.pointerId);
  if(far&&next&&x>=y)return slide(at);
  back();if(far)turn(...at);
 });
 ground.addEventListener('pointercancel',()=>{from=null;back();});
 if(ground!==box)ground.addEventListener('touchmove',e=>{if(from&&side&&e.cancelable)e.preventDefault();},{passive:false}); // Else the browser takes the wipe for a push of the page, and swallows the next touch.
 if(touch)box.addEventListener('click',e=>{if(e.pointerType==='touch'&&free(e))touch();});
 const other=src=>{if(cover&&cover.dataset.of!==src){cover.remove();cover=null;}}; // for whoever puts another picture there
 // A finger that came down on something else, and is meant for the picture after all. It counts from where it began.
 other.begin=({id,x,y,t})=>{land?.();if(!free({target:ground}))return;from={x,y,t};ground.setPointerCapture(id);ready();};
 return other;
}
// The canvas is a view. Only a deliberate 改這張 can replace the form's reference.
// Compare only the pair explicitly selected on this canvas. Pixel differences
// cannot verify the requested edit. Do not penalize small but localized changes.
async function compareVisible(base,output,stillSelected,small=null){
 const images=await Promise.all((small??[base,output]).map(async src=>{
  const img=new Image();img.src=src;await img.decode();return img;
 }));
 if(!stillSelected())return;
 const [a,b]=images;
 if(Math.abs((a.naturalWidth/a.naturalHeight)/(b.naturalWidth/b.naturalHeight)-1)>.01)return;
 const scale=Math.min(1,512/Math.max(a.naturalWidth,a.naturalHeight));
 const cv=document.createElement('canvas');cv.width=Math.max(1,Math.round(a.naturalWidth*scale));cv.height=Math.max(1,Math.round(a.naturalHeight*scale));
 const ctx=cv.getContext('2d',{willReadFrequently:true});
 const pixels=images.map(img=>{
  ctx.clearRect(0,0,cv.width,cv.height);ctx.drawImage(img,0,0,cv.width,cv.height);
  return ctx.getImageData(0,0,cv.width,cv.height).data;
 });
 let total=0,peak=0;
 for(let y=0;y<cv.height;y+=12)for(let x=0;x<cv.width;x+=12){
  let sum=0,count=0;
  for(let v=y;v<Math.min(y+12,cv.height);v++)for(let u=x;u<Math.min(x+12,cv.width);u++){
   const i=(v*cv.width+u)*4;
   for(let c=i;c<i+3;c++){sum+=Math.abs(pixels[0][c]-pixels[1][c]);count++}
  }
  peak=Math.max(peak,sum/count);total+=sum;
 }
 const mean=total/(cv.width*cv.height*3);
 if(small&&mean<6&&peak<30&&(mean>2.5||peak>14))return stillSelected()?compareVisible(base,output,stillSelected):undefined; // Close to the line the originals decide.
 if(stillSelected()&&mean<4&&peak<22)el('weakEdit').hidden=el('said').hidden=false;
}
function createStudio(){
 const desktop=el('desktop'),history=el('history'),glow=el('glowImage');
 const frame=el('canvasFrame'),photo=el('canvasPhoto'),zoom=wireCanvasZoom(frame,photo,el('canvasZoom'),[],{away:()=>narrow.matches,size:()=>reduced()?shownOne()?.size:null,grown:()=>void whole()});
 const curtain=noctqCurtain.on(frame,photo,{zoom,yields:f=>{if(el('canvasZoom').value==='fit')wiped.begin(f);else zoom.grab(f);}});
 // of: the picture that stands on the canvas. A phone may show it with fewer pixels, see viewOf().
 const shownOne=()=>resultView?job?.result:job?null:slots[0]?.result,reduced=()=>!!photo.dataset.of&&photo.getAttribute('src')!==photo.dataset.of,trueSize=()=>reduced()&&shownOne()?.size||[photo.naturalWidth,photo.naturalHeight];
 // Enlarged it is the picture itself. The smaller one stays until all of that has come.
 let bringing='';
 async function whole(){
  const src=photo.dataset.of,image=new Image();if(!reduced()||bringing===src)return;
  bringing=src;image.src=src;await image.decode().catch(()=>{});if(bringing===src)bringing='';
  if(image.naturalWidth&&reduced()&&photo.dataset.of===src)photo.src=src;
 }
 const report=el('styleAnswer'),reader=el('reader'),toggle=el('viewReport');
 let job=null,resultView=false,checkedPair=null,landed=null,making=false;
 // home: a new picture is begun, see home.js. coming: the place that a page which was loaded again still waits for.
 const start=noctqHome.start;let coming=start&&!['home','photo'].includes(start.at)?start:null,home=!coming,settled=false;
 // Two sentences can wait, and they never mix: one for a new picture, which home has in its box, and a change, which every other place has there.
 // aside: the one that is not in the box, with all that belongs to it. What is chosen for every picture (ratio, number, quality, writing, seed) is common to both.
 // One that came from another device while it was not in the box brings its own choices (keeps, commons). Whoever goes to it gets them, and gets his own back on the way back. foreign: which of the two it is.
 const EMPTY={text:'',written:null,guests:NO_GUESTS,slots:[null,null],previous:null,pin:null,region:null,regionWaits:null,says:'',reach:true,role:'',size:'',backdrop:'',intent:'edit',adoptedStyle:'',wants:null,back:null,keeps:false,foreign:false,commons:null};
 let foreign=false;
 let aside={...EMPTY,kind:home?'change':'new',revision:0};
 const kind=()=>aside.kind==='new'?'change':'new';
 const pack=()=>({kind:kind(),text:prompt.value,written,guests,slots:[...slots],previous,pin,region:regionFile,regionWaits,says:el('regionStatus').textContent,reach:el('regionReach').checked,role:window.noctqRole?.value??'',size:size.value,backdrop,intent,adoptedStyle,wants:awayBase,back:wordsBack,keeps:false,foreign,commons:null,revision:composerRevision});
 const box=of=>of===undefined||of===aside.kind?aside:pack();
 const common=()=>({art,artPicked,artBefore,preset:wantedPreset,aspect:wantedAspect,allSteps,fineSteps,editSteps,sampling:noctqWays.now(),negative:wantedNegative,avoid:wantedAvoid,places:noctqPlaces.now(),lengths:{...lengths},writes:{...writes},vary:varyWords.checked,seed:testSeed.value,count:quantity.value,usual:usualCount()});
 function setCommon(c){
  art=c.art;artPicked=c.artPicked;artBefore=c.artBefore;wantedPreset=c.preset;wantedAspect=c.aspect;const at=size.value;renderChoices();size.value=at;allSteps=c.allSteps;fineSteps=c.fineSteps;editSteps=c.editSteps??editSteps;noctqWays.put(c.sampling);wantedNegative=c.negative;wantedAvoid=c.avoid??'';noctqPlaces.put(c.places);lengths={...c.lengths};writes={...c.writes};varyWords.checked=c.vary;
  if(testSeed.value!==c.seed){testSeed.value=c.seed;renderSeed();}quantity.value=countOf(c);controls(true);
 }
 const unsent=d=>!!(d.text.trim()||ownPhoto(d.slots[0])||d.region||d.regionWaits||d.size||d.adoptedStyle.trim());
 // Puts one of them into the box. The style of a picture is put on and taken off with it.
 // unsaid: that happened on the way, so it is told when somebody begins to change the picture.
 let unsaid=false;
 function unpack(d){
  const read=reportSlot,from=d.previous?.id??d.wants?.id,j=from&&data.jobs.find(x=>x.id===from&&x.result);reportSlot=null; // An analysis took a while, so it is not thrown away.
  intent='edit';clearRefs(true);intent=d.intent;adoptedStyle=d.adoptedStyle;
  const [base,second]=d.slots;
  if(base){setSlot(0,base.file,base.label,base.url,true,null,base);if(ownPhoto(base))layAside();else if(j)wearLook(j);}else if(j&&!d.wants?.parts&&!quietly)draftBox.base(j,null,d.wants?.shut===undefined?undefined:d.wants.shut&&!!j.folder);
  if(second)setSlot(1,second.file,second.label,second.url,true,null,second);
  if(base)previous=d.previous;pin=d.pin;awayBase=slots[0]?null:d.wants;
  if(d.region||d.regionWaits){regionFile=d.region;regionWaits=d.regionWaits;el('regionClear').hidden=false;}el('regionStatus').textContent=d.says||'只重畫選起來的地方。';el('regionReach').checked=d.reach;
  if(window.noctqRole&&window.noctqRole.value!==d.role){window.noctqRole.value=d.role;window.noctqRefreshRoles?.();}foreign=d.foreign;
  prompt.value=d.text;written=d.written;guests=guestsFrom(d.guests);wordsBack=d.back;backdrop=d.backdrop;controls(true);if(d.size){size.value=d.size;controls(true);}
  reportSlot=read;composerRevision=d.revision||++revisions;count();unsaid=!!slots[0]?.url&&!(d.text.trim()||d.region||d.size||d.backdrop)&&!!(art.key||artBefore);
 }
 function swap(to){
  if(aside.kind!==to)return;const next=aside,lent=next.keeps;draftBox?.look();dropAhead();
  const out=pack();aside={...out,commons:common(),keeps:lent&&(out.kind==='new'||unsent(out))};unpack(next);if(lent)setCommon(next.commons);draftBox?.turned();
 }
 // Does something with a sentence, wherever it is. The one that is not in the box is there for that moment, and nobody sees it: no picture opens, and the cursor stays where it is.
 // came: another device wrote it, so it brings its own choices. over: it was sent or cleared there.
 function inBox(of,job,{came=false,over=false}={}){
  if(of===kind()){if(came)foreign=true;return job();}
  if(quietly)return job();
  const next=aside,own=common(),told=unsaid,area=el('regionStatus').textContent,here=document.activeElement===prompt,from=prompt.selectionStart,to=prompt.selectionEnd,top=prompt.scrollTop;
  quietly=true;aside=pack();const live=aside;
  try{
   unpack(next);if(next.keeps)setCommon(next.commons);
   try{return job();}
   finally{
    const now=pack();aside={...now,...(came?{commons:common(),keeps:true,foreign:true}:over?{commons:next.keeps&&live.foreign?common():null,keeps:next.keeps&&live.foreign,foreign:false}:{commons:next.commons,keeps:next.keeps,foreign:next.foreign})};
    unpack(live);size.value=live.size;setCommon(own);unsaid=told;el('regionStatus').textContent=area;if(here)prompt.setSelectionRange(from,to);prompt.scrollTop=top;
   }
  }finally{quietly=false;count();save();renderNext();renderReel();}
 }
 // The same sentence, with something of it that arrived only now.
 function amend(change){aside={...aside,...change};renderNext();renderReel();noctqShared.touched();}
 // Something else for the one that is not in the box.
 function lay(change){aside={...aside,...change,revision:++revisions};renderNext();renderReel();}
 function leaveHome(){if(!home)return;if(finger.matches)prompt.blur();el('wideDone').click();openSet(false);noctqHome.samples(false);home=false;swap('change');}
 // Home, with its own sentence. focus: somebody pressed for it, so the keyboard of a phone may come.
 function toHome(focus=false){
  coming=null;desktop.classList.remove('coming');openHistory(false);openInfo(false);openMore(false);report.hidden=true;el('deeds').open=false;if(making)el('wideDone').click();openSet(false);
  home=true;making=writing=wall=refsOpen=false;abreast=watched='';job=landed=null;resultView=false;swap('new');planAhead();zoom.reset();paint(false);foldRefs();desktop.scrollTop=0;save();
  if(focus&&(!finger.matches||isField(document.activeElement)))HTMLElement.prototype.focus.call(prompt,{preventScroll:true});else if(finger.matches)prompt.blur();else settle();
  noctqHome.look();
 }
 // Where words of a kind have their box. A change without a picture on the screen begins among the pictures.
 function goFor(to){if(to==='new'){if(!home)toHome();}else if(home){leaveHome();wall=true;job=newest();}}
 // The picture that the change in the box is about.
 function toBase(){const j=previous&&data.jobs.find(x=>x.id===previous.id&&x.result);wall=false;abreast='';job=ownPhoto(slots[0])||slots[0]?.shut?null:j??null;zoom.reset();paint(!!job);}
 // On from home: the picture that a sentence waits for, or the last one. back: the picture that was left, also without a sentence.
 function goOn(back=false){
  if(back&&aside.slots[0]||aside.text.trim()||ownPhoto(aside.slots[0])||aside.slots[0]&&(aside.slots[1]||aside.region||aside.regionWaits)){leaveHome();if(!slots[0]&&awayBase?.gone)return homeless();toBase();caret();return;}
  if(noctqApart.last()){leaveHome();backTo(noctqApart.last()[0]);return;}
  const j=noctqHome.last();if(j){show(j);begin();}
 }
 // The words go along to home. The picture stays aside, unless it was taken away.
 function toNew(drop=false){
  const words=prompt.value,mark=written,came=guests,look=drop&&intent==='style'?adoptedStyle:'';toHome(!drop);
  if(!drop&&words.trim()&&prompt.value.trim()){toast('這句留在那張圖。這裡是還沒送出的新圖。',()=>{aside={...aside,text:'',written:null,guests:NO_GUESTS,back:null};putWords(words,mark,came);renderNext();save();},'改用那句');return;} // Both have their own words, so both stay where they are.
  if(words.trim()&&!prompt.value.trim())draftBox.move('change','new');
  if(drop)aside={...EMPTY,kind:'change',revision:++revisions};
  if(look){intent='style';adoptedStyle=look;controls(true);}
  if(words.trim()){
   const had=prompt.value,hadMark=written,hadCame=guests;if(!drop)aside={...aside,text:'',written:null,guests:NO_GUESTS,back:null};
   putWords(words,mark,came);if(!had.trim())wordsBack=null;
   if(!drop)toast('這句改成畫新的。',()=>{const now=prompt.value,by=written,along=guests;if(!had.trim())draftBox.move('new','change');putWords(had,hadMark,hadCame);wordsBack=null;goOn(true);if(now.trim()){putWords(now,by,along);wordsBack=null;}fitWriting();},'回去改這張');
  }
  fitWriting();renderNext();save();
 }
 // The base picture is gone, so the words are for a new one. What only a base picture can use is told.
 function homeless(){
  const away=awayBase,more=[away?.parts?.pictures?.[1]&&'第二張圖',away?.parts?.area?.mask&&'選區'].filter(Boolean);toNew(true);
  if(away)showNotice('原本的底圖不在了，這句改成畫新的。'+(more.length?more.join('和')+'用不到，先拿掉了。':''));caret();
 }
 // A photo comes in on home: the words go along to it. A change that waited is one press away.
 function carry(){
  if(!home)return false;draftBox.look();const was={...aside,row:draftBox.of('change').shelve()},words=pack();noctqApart.put(was);openSet(false);noctqHome.samples(false);home=false;aside={...EMPTY,kind:'new',revision:++revisions};draftBox.move('new','change');
  if(guests.came.length)writes.avoid=true; // What came with the words stays out of the changed picture too, and there the writer looks after it.
  wordsBack=was.text.trim()||ownPhoto(was.slots[0])?{text:was.text,mark:was.written,now:words.text,undone:false,draft:was}:null;return true;
 }
 // Is what stands in the box about this picture? With a pin, and while only the look is borrowed, it always is.
 const ours=j=>!slots[0]||intent==='style'||pin===true||(ownPhoto(slots[0])?!job||!job.result&&reuse?.id===job.id:previous?.id===j?.id);
 // The words that wait for this picture, wherever they lie. Among all pictures it is the sentence in the box, with the picture it was written for.
 const wordsFor=j=>wall||!j||ours(j)?prompt.value.trim()||(!wall&&j&&noctqApart.at(j.id)?.text.trim())||'':noctqApart.at(j.id)?.text.trim()||'';
 // The sentence in the box is put away for its picture, and another one comes. On the workbench the first one stays open. Without d the box is empty.
 function apart(d,always=true){
  draftBox.look();const kept=noctqApart.put(pack(),!!window.noctqUnapplied?.()),own=draftBox.of('change');if(!always&&!kept)return;
  const row=own.shelve();if(kept)noctqApart.open(kept,row);
  unpack({...EMPTY,kind:'change',...d,revision:0});if(d?.keeps)setCommon(d.commons);own.resume(d?.row);
 }
 // This picture is changed now. What was begun for another one is put away, and what waits for this one comes.
 function turnToThis(j){
  const d=noctqApart.take(j.id);apart(d,!!d);
  if(j===job)resultView=true;if(previous?.id!==j.id)asPrevious(j,true);else{paint(resultView);save();caret();}
 }
 // Back to a sentence that lies apart, in front of its picture.
 function backTo(key){const d=noctqApart.take(key);if(d){apart(d);toBase();save();fitWriting();caret();}}
 // Only its words, for the picture that is changed now.
 function takeHere(){const [key,d]=noctqApart.last()??[];if(!d)return;noctqApart.take(key);noctqApart.put({...d,text:'',written:null,guests:NO_GUESTS,row:null});putWords(d.text,d.written,guestsFrom(d.guests));wordsBack=null;draftBox.of('change').resume(d.row);fitWriting();renderNext();save();caret();}
 el('apartHere').onclick=takeHere;el('apartBack').onclick=()=>backTo(noctqApart.last()[0]);
 function exchange(draft,undone){draftBox.look();const own=draftBox.of(kind()),mine={...pack(),back:null,row:own.shelve()};unpack(draft);noctqApart.forget(draft);if(draft.keeps)setCommon(draft.commons);own.resume(draft.row);wordsBack={text:mine.text,mark:mine.written,now:prompt.value,undone,draft:mine};toBase();save();fitWriting();}
 // The draft of the last visit. other: the sentence that was not in the box then. A draft of an older version has only one.
 function wake(saved){
  const other=saved.aside,was=other?other.kind==='new'?'change':'new':saved.previous?'change':'new',wants=x=>typeof x?.previous==='string'?{id:x.previous,shut:x.shut===true,since:0}:null;
  // The pictures of a style for once are kept for the box only.
  const look=v=>{const a=savedArt(v);if(a.once?.waits){delete a.once.waits;a.once.pictures=[];}return a;},c=other?.keeps&&other.commons;
  const {text,written,pin,size,backdrop,intent,adoptedStyle}={...EMPTY,...other};
  aside={...EMPTY,text,written,guests:guestsFrom(other?.guests),pin,size,backdrop,intent,adoptedStyle,wants:wants(other),kind:was==='new'?'change':'new',revision:++revisions,foreign:other?.foreign===true,...(c?{keeps:true,commons:{...c,art:look(c.art),artBefore:c.artBefore&&{art:look(c.artBefore.art)}}}:{})};
  foreign=saved.foreign===true;awayBase=was==='change'?wants(saved):null;swap(home?'new':'change');
 }
 // The page knows its pictures now. A change finds its own again, or its words go on for a new one.
 function rebase(){
  const d=box('change'),away=d.wants;if(!away||d.slots[0])return;
  if(data.jobs.some(j=>j.id===away.id&&j.result&&!j.archived_at&&!j.missing)){draftBox.of('change').first();return;}
  away.gone=true;const words=d.text;if(!words.trim()||box('new').text.trim())return; // Home has a sentence of its own. This one waits, and goes there when somebody goes on with it.
  draftBox.move('change','new');
  if(home){aside={...EMPTY,kind:'change',revision:++revisions};prompt.value=words;written=d.written;guests=guestsFrom(d.guests);}
  else{aside={...aside,text:words,written:d.written,guests:d.guests,revision:++revisions};prompt.value='';written=null;guests=NO_GUESTS;awayBase=null;}
  controls(true);count();save();renderReel();showNotice('原本的底圖不在了，這句改成畫新的。提示詞與設定都還在。');
 }
 const place=()=>coming?null:home?{at:'home'}:{few:!hasWall(),...(wall?{at:'wall'}:job?{at:'one',id:job.id}:ownPhoto(slots[0])?{at:'photo'}:previous&&!slots[0]?.shut?{at:'one',id:previous.id}:{at:'wall'})};
 // The way back, and the way forward again, as the browser asks for it. What lies over the place goes with it. A window that has something to say about that stays.
 function goTo(to){
  for(const d of [...document.querySelectorAll('dialog[open]')].reverse())if(d.dispatchEvent(new Event('cancel',{cancelable:true})))d.close();
  window.noctqGroup.close();island?.close();for(const p of pops)p.open=false;if(narrow.matches&&!el('talk').hidden)el('talkClose').click();
  if(to.at==='home')return toHome();
  const j=to.at==='one'&&data.jobs.find(x=>x.id===to.id&&!x.archived_at&&!x.missing);if(j)return show(j);
  if(to.at==='photo'&&ownPhoto(box('change').slots[0])){leaveHome();make(false);return toBase();}
  mark=to.top??mark;toWall();
 }
 // wall: the person is among all pictures, and the newest one is the current one. mark: where the wall stood when a picture was opened. followed: the picture that was drawn meanwhile, so a failure can be read.
 let wall=true,mark=0,watched='';
 const finished=()=>noctqChoose.tilesOf(data.jobs.filter(j=>j.result&&!j.missing&&!j.archived_at&&!j.folder)),hasWall=()=>finished().length>=WALL_LEAST;
 const newest=()=>data.jobs.find(j=>j.id===data.active&&j.id!==data.redrawing)??finished()[0]?.shown??null;
 const onWall=()=>desktop.classList.contains('wall'),staysOnWall=()=>wall&&!making&&!!job&&hasWall();
 // Where the picture lies on the screen, without the empty room beside it.
 function lying(){const r=el('canvasSurface').getBoundingClientRect(),s=Number(desktop.style.getPropertyValue('--shape'))||1.5,w=Math.min(r.width,r.height*s),h=w/s;return {left:r.left+(r.width-w)/2,top:r.top+(r.height-h)/2,width:w,height:h};}
 // The wall, the editing stage or home. The place in the list is kept.
 const sheetNow=()=>desktop.toggleAttribute('data-sheet',desktop.dataset.view==='home'||narrow.matches&&making); // The settings are a sheet from below: on home, and on a phone for a change too.
 narrow.addEventListener('change',sheetNow);
 function arrange(){
  const was=onWall(),now=staysOnWall();
  if(was&&!now)mark=desktop.scrollTop;if(!now)noctqChoose.end();
  desktop.classList.toggle('wall',now);desktop.classList.toggle('making',making);sheetNow();
  // A wide window gives the words, what can be done, and the box a column beside the picture. So nothing lies on it, however much is written. Else there may be room at its right for the others of its group.
  const s=Number(desktop.style.getPropertyValue('--shape'))||1.5,high=el('canvasSurface').clientHeight,column=!now&&!narrow.matches&&desktop.dataset.view==='stage'&&desktop.offsetWidth>=1000&&innerHeight>500;desktop.classList.toggle('column',column);
  desktop.classList.toggle('roomy',!now&&!column&&!narrow.matches&&(desktop.clientWidth-high*s)/2>=250);
  const beside_=!now&&innerHeight<=500,pic=el('canvasSurface');if((pic.dataset.keep==='soft')!==beside_){if(beside_)pic.dataset.keep='soft';else delete pic.dataset.keep;island?.look();} // On a phone that is turned the words stand beside the picture, and the island above them.
  el('toWall').hidden=home||now||making&&!column||!hasWall();for(const id of ['bigOpen','reelAll','reelTop'])el(id).hidden=!now;el('bigDrop').hidden=!now||!job?.result||!eligible(job);const kept=now&&!!job?.starred;el('canvasSurface').classList.toggle('starred',kept);el('bigOpen').setAttribute('aria-label',(kept?'收藏：':'')+'打開這張圖');
  if(was!==now){if(now){desktop.classList.add('still');renderReel();desktop.scrollTop=mark;requestAnimationFrame(()=>requestAnimationFrame(()=>desktop.classList.remove('still')));}else desktop.scrollTop=0;desktop.classList.toggle('far',now&&desktop.scrollTop>90);}
  setOut();
 }
 desktop.addEventListener('scroll',()=>{desktop.classList.toggle('far',onWall()&&desktop.scrollTop>90);wallAsks();},{passive:true});
 new ResizeObserver(()=>{if(onWall()){if(asWhole())shaped(1.5);renderReel();}else{arrange();if(job&&(resultView||!job.result))about.show(job);}}).observe(desktop);
 function shaped(value){const s=staysOnWall()?asWhole():null,few=s&&noctqFour.fit('place',Math.min(s.total,4),setShape(s),desktop.clientWidth*(narrow.matches?1:.6),innerHeight-(narrow.matches?300:240),spacing('s2')),v=String(few?few.width/few.height:value>0?value:1.5);if(desktop.style.getPropertyValue('--shape')===v)return;desktop.style.setProperty('--shape',v);if(onWall())renderReel();else arrange();}
 // Only the live series has cells on the canvas. The full group always opens in its sheet.
 let abreast='',batchOf=null;
 const cells=el('canvasSet'),asWhole=()=>job&&!making&&!home&&data.batch?.total>1&&(wall||data.batch.id===abreast)&&data.batch.ids.includes(job.id)?seriesOf(job):null;
 const setShape=s=>{const size=s.jobs.find(x=>x.result?.size)?.result.size;return size?size[0]/size[1]:waitShape(job);};
 function setOut(){
  const s=asWhole(),was=desktop.classList.contains('abreast');desktop.classList.toggle('abreast',!!s&&!onWall());cells.hidden=!s;el('setMore').hidden=!s;
  if(!s){if(cells.childElementCount)cells.replaceChildren();if(was)renderNext();return;}
  const n=s.total,all=Array.from({length:n},(_,i)=>s.ids[i]&&data.jobs.find(x=>x.id===s.ids[i]&&!x.archived_at&&!x.missing));
  const upright=!onWall()&&narrow.matches&&innerHeight>500,surface=el('canvasSurface'),W=surface.clientWidth;
  const H=upright?innerHeight-parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--foot'))-parseFloat(getComputedStyle(desktop).paddingTop)-140:surface.clientHeight;
  const few=noctqFour.fit(onWall()?'wall':'canvas',Math.min(n,4),setShape(s),W,H,spacing('s2')),left=Math.round((W-few.width)/2),top=upright?0:Math.round((H-few.height)/2);
  if(upright)desktop.style.setProperty('--set-h',few.height+'px');
  noctqFour.rest(el('setMore'),n,few,left,top); // It takes room from the words in the fourth cell, so it comes first.
  noctqFour.fill(cells,fourOf(n,noctqFour.at(all)).map(i=>({i,job:all[i]})),(cell,{job:j,i})=>{
   cell.onclick=()=>j?pick(j.id,cell):noctqRead.open(Array.from({length:n},(_,k)=>data.batch?.ids[k]??''),'',i);
  },few,left,top);
  if(!was&&!onWall())renderNext();
 }
 new ResizeObserver(()=>{if(!cells.hidden)setOut();}).observe(el('canvasSurface'));
 // One of them, large. The way back leads to the others.
 function pick(id,cell){
  const now=data.jobs.find(j=>j.id===id);
  if(now)openImagePreview(now,cell,()=>seriesOf(data.jobs.find(j=>j.id===now.id)??now)?.jobs??[now]);
 }
 function gather(j,trigger,focusIndex){
  const s=seriesOf(j);if(!s||s.total<2)return;
  const view=[data.batch,data.last_batch].find(b=>b?.id===s.key)??{id:s.key,ids:s.ids,total:s.total};
  window.noctqBatchView.openBatch({...view,place:placeOf(j)},trigger,focusIndex);
 }
 const pictures=(place=job?placeOf(job):'')=>families(data.jobs.filter(j=>j.result&&!j.missing&&!j.archived_at&&placeOf(j)===place)).flatMap(f=>f.all); // in the order of the strip, group by group. A folder has its own order.
 // by: 1 is the picture at the right, the later one, as in the large view.
 function turnTo(by){
  const next=beside(by);if(!next)return;
  wall=false;abreast='';follow(next);if(desktop.classList.contains('few'))bringAside(reel,tiles.get(familyOf(next)));
 }
 const beside=by=>{const all=pictures(),at=all.findIndex(j=>j.id===job?.id);return at<0?null:all[at-by]??null;}; // The list begins with the newest.
 // Is there more than the screen shows? Then a finger on the picture moves the page along, up and down.
 const goesOn=()=>desktop.scrollHeight-desktop.clientHeight>2,tellOn=()=>desktop.classList.toggle('goes-on',goesOn());
 {const ends=new ResizeObserver(tellOn);for(const e of [desktop,...desktop.children,...el('stage').children])ends.observe(e);}
 let peeked=false; // The picture before was looked at: this touch does nothing else.
 // A finger may also start on the words below the picture, where the thumb is.
 const wiped=wireWipe(frame,e=>!noctqCurtain.has(e.target)&&(frame.contains(e.target)||e.target===desktop||!onWall()&&!making&&!!e.target.closest('#canvasSurface,#canvasToolbar,#said,#about')&&!e.target.closest('#aboutMates,.sheet'))&&!peeked&&cells.hidden&&(!photo.hidden||!!frame.querySelector('.slide'))&&el('canvasZoom').value==='fit',(x,y)=>{
  if(Math.abs(x)>Math.abs(y))return turnTo(-wayOf(x));
  // Upwards goes on below the picture, as everywhere, and the browser does that itself, see goesOn(). Where all of it is on the screen, a wipe opens the group.
  if(y<0&&!goesOn()&&resultView&&groupAll(familyOf(job),placeOf(job))>1)window.noctqGroup.open(job.id,frame);
 },{image:photo,along:curtain.layer,near:by=>beside(-by),touch:()=>el('canvasLarge').click(),ground:desktop});
 // Held down, a changed picture shows what it was before. Let go, and it is itself again.
 {
  const peek=el('beforePeek');let wait=0,at=null;
  const end=()=>{clearTimeout(wait);at=null;peek.hidden=true;};
  frame.addEventListener('pointerdown',e=>{
   end();peeked=false;if(!e.isPrimary||e.button||noctqCurtain.has(e.target)||!resultView||!job.reference_url||noctqChange.lost(job.id)||making||el('canvasZoom').value!=='fit')return;
   const j=job,mine=at=[e.clientX,e.clientY];
   wait=setTimeout(()=>{peeked=true;noctqChange.lay(peek,j,()=>at===mine);},320);
  },true);
  frame.addEventListener('pointermove',e=>{if(peeked&&at)e.stopImmediatePropagation();else if(at&&Math.hypot(e.clientX-at[0],e.clientY-at[1])>10)end();},true);
  for(const kind of ['pointerup','pointercancel'])frame.addEventListener(kind,end,true);
 }
 // The canvas shows the base picture: the draft, or the finished picture that was taken for it.
 const atBase=()=>!job||resultView&&!!slots[0]&&intent==='edit'&&previous?.id===job.id;
 const expand='M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5';
 // The library and the picture report share the right edge.
 function openHistory(open){
  const was=!history.hidden;history.hidden=!open;el('historyToggle').setAttribute('aria-expanded',String(open));
  if(open){openMore(false);report.hidden=true;openInfo(false);}
  else if(was){chosenBefore=null;if(managing&&!history.classList.contains('for-talk')){managing=false;selected.clear();draw();}}
 }
 function openInfo(open){
  if(!open)return detailsSheet.close();
  if(!job)return;
  el('deeds').open=false;
  if(!imagePreview.open)openImagePreview(job,el('canvasLarge'),pictures);
  showDetails();
 }
 // Its own button leads to all pictures. What was searched or filtered last time would look as if the others were gone.
 function browseAll(){if(showTrash)switchHistory(false);if(el('filter').value!=='all'||el('search').value){el('filter').value='all';el('search').value='';maxRows=PAGE_ROWS;history.scrollTop=0;draw();}openHistory(true);}
 el('historyToggle').onclick=()=>{if(history.hidden)browseAll();else openHistory(false);if(!history.hidden)caret(el('search'),el('historyClose'))};
 // Where a new picture is written a stroke to the right leads to what was drawn before, and in the library one to the left leads back.
 {
  const own='input,select,#homeLow,[data-pulls],dialog,#isle',inside=(box,node)=>{const at=node.closest(own);return !!at&&at!==box;},slides=n=>{for(;n&&n!==desktop&&n!==history;n=n.parentElement)if(n.scrollWidth>n.clientWidth+1&&/auto|scroll/.test(getComputedStyle(n).overflowX))return true;return false;};
  for(const [box,way,free,go] of [[desktop,1,()=>home&&history.hidden,()=>{browseAll();caret(el('search'),el('historyClose'));}],[history,-1,()=>!history.hidden,()=>el('historyClose').click()]]){
   let from=null; // One for each: the library lies in the page, so both hear of a finger in it.
   box.addEventListener('touchstart',e=>{const t=e.touches[0];from=e.touches.length===1&&narrow.matches&&free()&&!inside(box,e.target)&&!slides(e.target)?{x:t.clientX,y:t.clientY}:null;},{passive:true});
   box.addEventListener('touchend',e=>{if(!from||!e.changedTouches.length)return;const x=(e.changedTouches[0].clientX-from.x)*way,y=Math.abs(e.changedTouches[0].clientY-from.y);from=null;if(x>=72&&x>2*y&&getSelection().isCollapsed&&free())go();},{passive:true});
  }
 }
 setIcon(el('reelAll'),'圖庫',SEEK);el('reelAll').onclick=()=>{browseAll();caret(el('search'),el('historyClose'));};
 el('historyClose').onclick=()=>{openHistory(false);el('moreOpen').focus({preventScroll:true});};
 function toWall(top=false){
  if(!newest())return toHome();
  if(top)mark=0;const from=lying(),src=resultView&&job?photo.currentSrc||photo.src:'',group=resultView&&job&&familyOf(job);leaveHome();
  openHistory(false);openInfo(false);openMore(false);report.hidden=true;prompt.blur();making=writing=false;wall=true;abreast=watched='';job=newest();zoom.reset();paint(true);
  if(!onWall()||top){desktop.scrollTop=0;if(!onWall())return;}
  const tile=tiles.get(group)?.parentElement.isConnected?tiles.get(group):group===familyOf(job??{})?el('canvasSurface'):null;
  // Whoever went on from one picture to the next finds the last one there, not the place where the first one was.
  if(tile&&!top){const r=tile.getBoundingClientRect(),low=innerHeight-(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--foot'))||0);if(r.top<0&&r.bottom<r.height*.5||r.top>low-Math.min(60,r.height*.5))desktop.scrollTop+=r.top-Math.max(0,(low-r.height)/2);}
  const to=tile?.getBoundingClientRect();
  if(src&&to&&to.bottom>0&&to.top<innerHeight)noctqWall.fly(src,from,tile===el('canvasSurface')?lying():to,tile===el('canvasSurface')?frame:tile);
 }
 el('setMore').onclick=e=>gather(job,e.currentTarget,e.detail?undefined:cells.children.length);
 const stepBack=()=>noctqHome.back();
 // All of them, from the beginning. When every picture lies in a folder, the library has them.
 const toAll=()=>{if(newest())toWall(true);else{browseAll();caret(el('search'),el('historyClose'));}};
 el('home').onclick=e=>{e.preventDefault();toAll();};el('toWall').onclick=()=>toWall();
 setIcon(el('reelTop'),'回到最上面','M12 19V5m-6 6 6-6 6 6');el('reelTop').onclick=()=>{desktop.scrollTo({top:0,behavior:calm.matches||desktop.scrollTop>innerHeight*6?'auto':'smooth'});el('moreOpen').focus({preventScroll:true});};
 // The wall and its scroll position stay under the picture.
 function open(j,tile=el('bigOpen')){
  const place=placeOf(j),list=()=>data.jobs.filter(x=>!x.missing&&!x.archived_at&&placeOf(x)===place);
  openImagePreview(j,tile,list,tile===el('bigOpen')?photo:tile.querySelector('img'));
 }
 el('bigOpen').onclick=()=>open(job);el('bigOpen').after(starSign());
 // A short strip has no wall overlay. Leave a double click to the editor's zoom.
 let frameClick=0;
 frame.addEventListener('click',e=>{
  clearTimeout(frameClick);
  if(e.pointerType!=='mouse'||e.detail!==1||peeked||making||onWall()||!resultView||e.target.closest('button'))return;
  const id=job.id;
  frameClick=setTimeout(()=>{
   if(job?.id===id&&resultView&&!making&&!onWall()&&el('canvasZoom').value==='fit'&&!document.querySelector('dialog[open]'))el('canvasLarge').click();
  },320);
 });
 // The large picture of the wall goes away like every other one there: with its group, and it can come back.
 el('bigCount').onclick=e=>{if(!samePress(e)&&job)window.noctqBatchView.openVersions(job.id,el('bigCount'));};
 el('bigDrop').onclick=e=>{if(!samePress(e)&&job)void trashFamily(familyOf(job),el('bigDrop'),()=>el('bigOpen'));};
 document.addEventListener('pointerdown',e=>{
  if(!history.hidden&&!history.contains(e.target)&&!el('historyToggle').contains(e.target)&&!e.target.closest('[data-way=historyToggle]')&&!el('reelAll').contains(e.target)&&!el('toast').contains(e.target)&&!e.target.closest('.context-menu')&&!document.querySelector('dialog[open]'))openHistory(false); // The menu of a picture belongs to where it was opened.
 });
 // A press in the free strip above the conversation closes it on a phone.
 document.addEventListener('click',e=>{
  if(!narrow.matches||!ofPage(e)||e.target.closest('button,a,summary,img,input,textarea,select,label')||document.querySelector('dialog[open]'))return;
  if(!el('talk').hidden&&history.hidden)el('talkClose').click();
 });
 document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||e.key!=='Escape'||document.querySelector('dialog[open]')||!home&&pops.some(p=>p.open))return;
  if(pops.some(p=>p.open))for(const p of pops)p.open=false;
  else if(!el('samples').hidden)noctqHome.samples(false);
  else if(!el('moreBox').hidden){openMore(false);el('moreOpen').focus({preventScroll:true});}
  else if(!report.hidden)el('dismissStyle').click();
  else if(!history.hidden)el('historyClose').click();
  else if(!el('talk').hidden)el('talkClose').click();
  else if(!el('setBox').hidden){openSet(false);el('setOpen').focus({preventScroll:true});}
  else if(!el('wideBar').hidden)el('wideDone').click();
  else if(making)el('backToLook').click();
  else if(!home&&!onWall()&&!coming&&job?.result&&!resultView)el('viewResult').click(); // From what it was before to what became of it.
  else if(!home&&!coming)stepBack();
  else return;
  e.preventDefault(); // Else a phone with a keyboard goes back one step more.
 });
 // The arrows turn to the earlier and to the later picture.
 document.addEventListener('keydown',e=>{
  const by={ArrowLeft:-1,ArrowRight:1}[e.key];if(!by||e.defaultPrevented||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||making||home||onWall()||!resultView||el('canvasZoom').value!=='fit'||e.isComposing||document.querySelector('dialog[open]')||!noctqDesk.free(e.target))return;
  e.preventDefault();turnTo(by);
 });
 function dock(large){
  const positions=[el('styleZh'),el('styleText')].map(p=>p.scrollTop);
  if(large){reader.append(report);reader.showModal()}
  else{reader.close();desktop.append(report)}
  const button=el('expandReport');button.replaceChildren();
  setIcon(button,large?'返回側欄閱讀':'放大閱讀',large?'M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5':expand);
  [el('styleZh'),el('styleText')].forEach((p,i)=>p.scrollTop=positions[i]);
  if(!report.hidden)button.focus({preventScroll:true});
 }
 dock(false);
 el('expandReport').onclick=()=>dock(!reader.open);
 reader.oncancel=e=>{e.preventDefault();dock(false)};
 toggle.onclick=()=>{el('insight').open=false;report.hidden=!report.hidden};
 function refreshReport(){
  toggle.hidden=!styleText;toggle.setAttribute('aria-pressed',String(!report.hidden));
  if(!report.hidden){history.hidden=true;el('historyToggle').setAttribute('aria-expanded','false');}
  if(reader.open&&report.hidden){dock(false);caret()}
 }
 new MutationObserver(refreshReport).observe(report,{attributes:true,attributeFilter:['hidden']});
 // The mask covers the base image with the same zoom and position.
 const veil=el('canvasVeil');
 new MutationObserver(()=>{veil.style.transform=photo.style.transform}).observe(photo,{attributes:true,attributeFilter:['style']});
 function maskState(){
  const draft=atBase()&&!!slots[0]&&intent==='edit';
  el('canvasMask').hidden=!draft||!regionFile;
  if(regionView?.file!==regionFile){
   if(regionView?.url)URL.revokeObjectURL(regionView.url);
   regionView=regionFile?{file:regionFile,url:null}:null;veil.removeAttribute('src');
   if(regionFile)void tintMask(regionView).then(()=>maskState(),()=>{});
  }
  if(regionView?.url&&veil.getAttribute('src')!==regionView.url)veil.src=regionView.url;
  veil.hidden=!draft||!regionView?.url;
 }
 async function tintMask(view){
  const bitmap=await createImageBitmap(view.file),cv=document.createElement('canvas');
  cv.width=bitmap.width;cv.height=bitmap.height;
  const ctx=cv.getContext('2d');ctx.drawImage(bitmap,0,0);bitmap.close();
  const img=ctx.getImageData(0,0,cv.width,cv.height),d=img.data;
  for(let i=0;i<d.length;i+=4){const on=d[i]>=128;d[i]=255;d[i+1]=90;d[i+2]=65;d[i+3]=on?115:0;}
  if(view.file.pose){ // The new pose, on top of the area.
   const figure=await createImageBitmap(view.file.pose);ctx.drawImage(figure,0,0,cv.width,cv.height);figure.close();
   const bones=ctx.getImageData(0,0,cv.width,cv.height).data;
   for(let i=0;i<d.length;i+=4)if(bones[i]+bones[i+1]+bones[i+2]>90){d[i]=bones[i];d[i+1]=bones[i+1];d[i+2]=bones[i+2];d[i+3]=255;}
  }
  ctx.putImageData(img,0,0);
  const blob=await new Promise(ok=>cv.toBlob(ok,'image/png'));
  if(regionView===view&&blob)view.url=URL.createObjectURL(blob);
 }
 const status=el('canvasStatus');
 function message(text){
  status.hidden=!text;status.textContent=text;
 }
 let seenId='';
 function paint(useResult){
  if(home)job=null;noctqHome.note();
  const base=job?job.reference_url:slots[0]?.url,output=job?.result?.url;
  resultView=!!output&&(useResult||!base);
  const src=resultView?output:base;
  const pair=resultView&&base?job.id:null;
  desktop.dataset.view=home?'home':'stage';sheetNow();el('home').hidden=el('canvasEdit').parentElement.inert=home;if(resultView&&!wall&&seenId!==job.id){seenId=job.id;noctqWall.open(job);}
  if(onWall()&&!staysOnWall())arrange(); // First of all, or the wall is laid out without the picture that was pressed, and its place is lost.
  const own_=job?.result?.size;shaped(resultView&&own_?own_[0]/own_[1]:src&&photo.dataset.of===src&&photo.naturalWidth?photo.naturalWidth/photo.naturalHeight:own_?own_[0]/own_[1]:job?waitShape(job):0);
  arrange();el('canvasToolbar').hidden=!src&&!job;
  const light=src&&(resultView?job.result.thumb_url||src:(job?job.reference_thumb_url:slots[0].result?.thumb_url)||src);
  if(light&&glow.getAttribute('src')!==light)glow.src=light;
  glow.hidden=!light;if(!reelFollows)renderReel();
  if(pair!==checkedPair){
   checkedPair=pair;el('weakEdit').hidden=true;
   // The check of the server may have said it already. Then only the way to see it is left to say.
   el('weakEdit').textContent=(job?.result?.checks?.items?.some?.(x=>x?.code==='unchanged')?'':'前後畫面差異很小，')+'拉圖上的圓鈕，可以看改之前。';
   if(pair&&!job.options?.refine&&!job.result.alpha)void compareVisible(base,output,()=>checkedPair===pair,job.reference_thumb_url&&job.result.thumb_url?[job.reference_thumb_url+'&w=640',job.result.thumb_url+'?w=640']:null).catch(()=>{});
  }
  maskState();about.show(job&&(resultView||!output)?job:null);
  el('viewBase').hidden=!base||!resultView;el('viewResult').hidden=resultView||!output; // The base picture has a way back to what became of it.
  el('viewBase').setAttribute('aria-pressed',String(!resultView&&!!base));
  el('viewResult').setAttribute('aria-pressed',String(resultView));
  el('canvasCompare').hidden=!(output&&base);
  renderNext();showChecks(el('canvasChecks'),resultView?{result:{checks:job.result.checks}}:null);showSaid(resultView?job:null);
  const own=resultView&&!job.archived_at,related=own?groupAt(familyOf(job),placeOf(job)):0,everywhere=own?groupAll(familyOf(job),placeOf(job)):0;el('canvasVersions').hidden=el('bigCount').hidden=everywhere<2;const turn=own?turnOf(job):null,count=turn?turn.join(' / '):String(everywhere);if(el('bigCount').textContent!==count){el('bigCount').textContent=count;el('bigCount').setAttribute('aria-label',(turn?'這組第 '+turn[0]+' 張，共 '+turn[1]+' 張':'這組 '+everywhere+' 張')+'，看整組');}if(el('canvasVersions').textContent!=='這組 '+everywhere+' 張')named(el('canvasVersions'),'看整組 '+everywhere+' 張','M8 8h12v12H8zM5 16H4V4h12v1','這組 '+everywhere+' 張');
  noctqRepair.draw(resultView?job:null);
  // One that did not come out says why, and what can be done now: in its place, or below the picture that it was to change.
  const lost=job?.status==='failed'&&!resultView,why=lost&&!wasStopped(job)?job.error||'':'',below=lost&&!!src;
  if(lost&&!onWall())failures.read(job);
  el('lost').hidden=!below;(below?el('lost'):status.parentElement).append(el('canvasNext'));el('canvasNext').hidden=!lost;if(below)el('lostWhy').textContent=wasStopped(job)?'已停止，沒有成品。':why||'沒畫成。';
  if(job)el('canvasRetry').textContent=redoLabel(job,'帶回設定');
  showClear(photo,resultView?job.result:null);
  // File actions belong here until the local photo has a job of its own.
  const local=!job&&!!slots[0]&&!isTile(slots[0]);
  el('deeds').hidden=!src;if(job)el('deeds').firstElementChild.setAttribute('aria-haspopup','menu');else el('deeds').firstElementChild.removeAttribute('aria-haspopup');
  el('deedMake').hidden=el('extendDeed').hidden=!local;
  el('canvasLarge').hidden=!src;
  el('bigDrop').title=related>1?groupToTrash(related):'移到垃圾桶';el('bigDrop').ariaLabel=related>1?allToTrash(related):'移到垃圾桶';
  wiped(src);
  const view=src&&shownOne()?viewOf(shownOne()):src,line=resultView&&!making&&!home&&!onWall()?curtainOf(job):null;
  if(src&&photo.dataset.of===src&&!photo.hidden){curtain.show(line);if(reduced()&&photo.getAttribute('src')!==view)photo.src=view;return;}
  el('canvasSize').textContent='';photo.hidden=true;curtain.show(line); // Not while the picture of a moment ago still stands there.
  el('canvasZoom').disabled=el('canvasLarge').disabled=true;
  // Something of it is there at once, also far from the computer: what was on the screen when it is the same picture, or the small one.
  const same=!resultView&&(job?lastSeen.id&&job.options?.previous===lastSeen.id||base&&lastSeen.of===slots[0]?.url&&reuse?.id===job.id:false),clear=resultView?job.result.alpha:same&&lastSeen.alpha;
  const quick=src&&!clear&&el('canvasZoom').value==='fit'?same?lastSeen.src:resultView?job.result.thumb_url&&job.result.thumb_url+'?w=640':job?.reference_thumb_url||'':'';
  el('canvasSurface').style.backgroundImage=quick?'url("'+quick+'")':'';
  if(!src){
   photo.removeAttribute('src');delete photo.dataset.of;if(data.active)showRuntime();message(!job||job.id===data.active?'':lost?(wasStopped(job)?'已停止，沒有成品':'沒畫成')+(why?'\n'+why:''):'排隊中，輪到後會自動開始。');return;
  }
  photo.alt=resultView?'目前成品':'目前底圖';message(quick?'':'載入圖片中…');photo.dataset.of=src;photo.src=view;if(!el('canvasWaiting').hidden)showRuntime();
  if(photo.complete&&photo.naturalWidth)photo.onload(); // It was seen before and is still in the memory. So it stands there at once, and nobody presses on an empty place.
 }
 let lastSeen={}; // the picture that was on the screen last, and whose it is
 photo.onload=()=>{
  lastSeen={id:resultView?job.id:null,of:photo.dataset.of,src:photo.currentSrc||photo.src,alpha:!!(resultView&&job.result.alpha)};
  delete photo.dataset.lost;photo.hidden=false;message('');shaped(photo.naturalWidth/photo.naturalHeight);zoom.refresh();el('canvasSurface').style.backgroundImage='';
  el('canvasSize').textContent=trueSize().join(' × ');renderDeeds();holdView(photo.getAttribute('src'));if(resultView)keepBeside(beside);
  el('canvasZoom').disabled=el('canvasLarge').disabled=false;
  if(resultView&&!job.archived_at)void firstCover(job.options?.style?.name,photo);
 };
 photo.onerror=()=>{if(reduced())photo.src=photo.dataset.of;else if(photo.hasAttribute('src')){photo.dataset.lost='';message(pollingError?'連不上工作台，接上後會自己顯示。':'圖片無法載入，請確認檔案是否存在。')}}; // Without the smaller one it is the picture itself.
 // Refinement, cutout and extension also work on a local file before it has a job.
 function renderDeeds(){
  if(job||el('deedMake').hidden)return;
  const [w,h]=trueSize(),larger=refineSize(limits.refine,w,h),p=presets[preset.value];
  el('refineNow').hidden=!larger;el('refineNote').textContent=larger?refineTells(larger):'';
  el('extendRatios').replaceChildren(...Object.keys(ASPECT_NAMES).filter(ratio=>extendSize(p,w,h,ratio)).map(ratio=>btn(ratio,()=>act({extend:ratio}),'button direct')));
  el('extendRatios').parentElement.hidden=!el('extendRatios').children.length;setButton();
 }
 // A picture of the history has one menu everywhere. A file of one's own has only what can be done without a job.
 el('deeds').firstElementChild.onclick=e=>{if(!job)return;e.preventDefault();noctqDesk.dots(e.currentTarget);};
 const act=body=>{el('deeds').open=false;void sendNow({...(previous?.id?{previous:previous.id}:{file:slots[0].file}),...body});};
 el('deeds').addEventListener('toggle',()=>{if(!el('deeds').open)return;renderDeeds();if(el('undoArchive').hidden&&el('toastClose').hidden)hideToast();}); // A message that was only told lies on the last deed.
 // The words of a new picture describe it. An instruction for an edit does not.
 el('refineNow').onclick=()=>act({refine:true,prompt:''});
 el('cutoutNow').onclick=()=>act({backdrop:'none'});
 // The page shows a picture, or the panel to write in over it. The person goes from one to the other, and a picture that lands leaves an open panel alone.
 function make(on){
  if(on&&!home&&!slots[0])return prompt.value.trim()&&(!awayBase||awayBase.gone)?homeless():toHome(); // Only a picture has the panel. A new one is written on home.
  if(home||making===on)return;making=on;if(!on){openSet(false);refsOpen=false;el('wideDone').click();}else{openMore(false);if(desktop.classList.contains('column'))openInfo(false);} // It would lie on the box.
  if(!on&&!job&&!slots[0]){wall=true;job=newest();}
  (on?el('insight').querySelector('.sheet'):el('deedRow')).append(toggle); // The last analysis is found where the next one is asked for, and else among the ways of the picture.
  paint(resultView||!!job?.result&&!slots[0]);foldRefs();if(!on)settle();
 }
 // With a mouse the cursor waits in the box, also while nobody sees it. The first key, or the first stroke of a Chinese keyboard, opens the panel and is not lost.
 const settle=()=>{if(hasKeys.matches&&!finger.matches&&!making&&(document.activeElement===document.body||!document.activeElement?.checkVisibility())&&!document.querySelector('dialog[open]')&&history.hidden&&el('talk').hidden)HTMLElement.prototype.focus.call(prompt,{preventScroll:true});};
 for(const kind of ['beforeinput','compositionstart'])prompt.addEventListener(kind,()=>{if(!making&&!home)write();});
 prompt.addEventListener('keydown',e=>{
  if(making||home||e.isComposing||e.ctrlKey||e.altKey||e.metaKey)return;
  if(e.key==='Process')return write(); // A Chinese keyboard starts with the next event, and the box has to hold the right sentence by then.
  const by={ArrowUp:-90,ArrowDown:90,PageUp:-innerHeight*.8,PageDown:innerHeight*.8,Home:-1e6,End:1e6}[e.key],to={ArrowLeft:-1,ArrowRight:1}[e.key];
  if(by===undefined&&!to&&e.key!=='Enter')return;
  e.preventDefault();e.stopImmediatePropagation();
  if(e.key==='Enter')write();else if(by)desktop.scrollBy({top:by,behavior:calm.matches?'auto':'smooth'});else if(!onWall()&&resultView)turnTo(to);
 },true);
 setIcon(el('backToLook'),'收起','M6 9.500l6 6 6-6');el('backToLook').onclick=()=>{if(finger.matches)prompt.blur();make(false);};
 narrow.addEventListener('change',()=>paint(resultView));
 for(const turned of [narrow,screen.orientation])turned?.addEventListener('change',()=>{if(reduced())paint(resultView);if(imagePreview.open&&previewJob?.result&&!previewJob.wide&&!previewPhoto.dataset.whole)bringIn(previewPhoto,[previewPhoto.currentSrc,viewOf(previewJob.result)]);}); // Held the other way it needs other pixels.
 // The picture that the left half of the bar means: the one on the screen, or the one that is being changed.
 // Where the one before a change is looked at, it means that one, and never the changed one behind it.
 const editable=()=>resultView?job.archived_at?null:job:job?data.jobs.find(j=>j.id===job.options?.previous&&j.result&&!j.missing&&!j.archived_at)??(job.result&&!job.archived_at?job:null):null;
 // A base picture that was fixed by hand, or that work belongs to, is the one that the bar means, whatever is looked at.
 const keptBase=()=>!!slots[0]&&intent==='edit'&&(pinned()||!!tied());
 const thumb=j=>j.result.thumb_url||j.result.url,put=(img,src)=>{img.hidden=!src;if(src&&img.getAttribute('src')!==src)img.src=src;};
 // To the words: on with the sentence that waits, for the picture it was written for, or a new one about this picture.
 function begin(){
  if(home)return caret();
  const words=prompt.value.trim(),j=editable();
  if(j&&!wall&&!making&&(!ours(j)||!words&&noctqApart.at(j.id)))return turnToThis(j);
  if(words){
   const base=previous&&slots[0]&&!slots[0].file&&data.jobs.find(x=>x.id===previous.id&&x.result);
   if(slots[0]?.shut){if(resultView&&job?.id===previous?.id)draftBox.openBase();else{job=null;resultView=false;}} // Its sign is shown until he opens it himself.
   else if(base&&base.id!==job?.id&&!pinned()){job=base;resultView=true;zoom.reset();}else if(ownPhoto(slots[0])&&job&&reuse?.id!==job.id){job=null;resultView=false;}
  }else if(j&&!(slots[0]&&intent==='edit'&&(previous?.id===j.id&&!unsaid||keptBase()))&&!(ownPhoto(slots[0])&&!job)){if(unsaid)takeOffLook();unsaid=false;if(j===job)resultView=true;asPrevious(j,true);return;}
  else if(j&&!resultView&&j===job)resultView=true;
  caret();
 }
 // Where the bar leads, for a press and for the first letter: to the picture on the screen, or to the next sentence while that one is drawn.
 function write(){if(!onward)return begin();toHome();prompt.focus({preventScroll:true});}
 // The one press that also opens the keyboard: it asks for a place to write.
 el('canvasEdit').onclick=from=>{const next=onward;write();if(!next)return;
  // Home has pictures in the same place. The second half of a quick double press opens none of them, and the keyboard stays.
  const over=performance.now()+400,rest=e=>{if(performance.now()<over){if(Math.hypot(e.clientX-from.clientX,e.clientY-from.clientY)<24){e.preventDefault();e.stopPropagation();}}else for(const kind of ['mousedown','click'])removeEventListener(kind,rest,true);};for(const kind of ['mousedown','click'])addEventListener(kind,rest,true);};document.querySelector('.skip').onclick=e=>{e.preventDefault();begin();};
 // The switch is the only thing that turns a sentence from one picture to a new one.
 el('modeNew').onclick=()=>toNew();el('modeEdit').onclick=begin;
 el('circleOpen').onclick=()=>el('drawOpen').click();el('circleOpen').title='只改圈起來的地方';
 // The bar, and what stands above the words. While a picture is edited, the box itself says when it would change another one.
 let onward=false; // The picture is still drawn, so the bar leads to the next sentence.
 function renderNext(){
  talk?.aim();
  const on=resultView&&!job.archived_at,j=editable(),words=shorten(wordsFor(j),120),here=wall||!j||ours(j);
  desktop.classList.toggle('looking',on&&!making);el('backToLook').hidden=!making;
  const editing=!!slots[0]&&intent==='edit',other=editing&&on&&previous?.id!==job.id,why=other&&!pinned()?tied():'';
  el('baseBox').hidden=!editing;el('drop1').classList.toggle('other',other);
  el('basePin').setAttribute('aria-pressed',String(pin===true));el('basePinText').textContent=pin===true?'已固定':'固定底圖';
  el('basePin').title=pin===true?'不再固定':'固定底圖';
  const note=!other?'':why==='area'?'有選區，先不換':why==='size'?'要延伸，先不換':'和畫面的圖不同';if(el('baseNote').textContent!==note)el('baseNote').textContent=note;
  el('baseUse').hidden=!other;
  el('backToDraft').hidden=atBase()||!slots[0]||reuse?.id===job.id; // its draft is this same base picture
  // The switch: the picture that is changed, or a new one.
  const base=slots[0],small=base&&(base.result?.thumb_url||base.url);put(el('modePicture'),small??(j?thumb(j):''));el('modeEdit').setAttribute('aria-pressed',String(!!base));el('modeNew').setAttribute('aria-pressed',String(!base));
  el('modeEdit').lastChild.textContent=base&&other?'改別張':base||j?'改這張':'改照片';el('circleOpen').hidden=!editing;el('circleOpen').lastChild.textContent=regionFile?'改選區':'圈一塊';el('circleOpen').classList.toggle('on',!!regionFile);
  // The bar: a sentence that waits says what it is for. Else its left half means this picture. Of a series one is chosen first.
  noctqApart.draw(making&&!prompt.value.trim());el('modeNew').classList.toggle('waits',!!base&&!!aside.text.trim());
  const bar=el('canvasEdit'),drawn=!resultView&&job&&!job.result&&job.status!=='failed',again=onward=!words&&(drawn&&!j||!onWall()&&!!asWhole()),kept=!words&&here&&keptBase()&&job&&(!previous||previous.id!==j?.id),told=words||(again?'再寫一句':kept?'改固定的底圖':!resultView&&job?.result&&j?j===job?'接著改新的那張':'改這張原圖':'想改哪裡？');
  desktop.classList.toggle('drafted',!!words);put(el('barPicture'),here&&(words||keptBase())?small??'':!job&&base?small:j?thumb(j):'');
  bar.hidden=!words&&!again&&!j&&!base;el('barMark').hidden=again;if(el('barWords').textContent!==told)el('barWords').textContent=told;el('barOn').hidden=!words;
  bar.setAttribute('aria-label',words?(base||!here?'接著寫要改的地方：':'接著寫新的圖：')+words:told);
  const unsent=!home&&!!aside.text.trim(),way='回主頁'+(unsent?'，有一句還沒送出':'');el('newPicture').classList.toggle('waits',unsent);if(el('newPicture').title!==way){el('newPicture').title=way;el('newPicture').setAttribute('aria-label',way);}foldRefs();
  if(batchOf!==job?.id){batchOf=job?.id;window.noctqBatchView?.sync();} // 只留這張 always means the picture that is looked at.
 }
 el('newPicture').onclick=()=>toHome();
 // keep: the picture that is changed next stays the same. Says whether there was one beside it.
 function makeWay(goes,all=pictures(),keep=false){
  const at=all.findIndex(j=>j.id===job?.id);if(at<0||!goes(job))return;
  const next=all.slice(at+1).find(j=>!goes(j))??all.slice(0,at).reverse().find(j=>!goes(j));if(next)follow(data.jobs.find(j=>j.id===next.id)??next,true,false,keep);
  return !!next;
 }
 setIcon(el('bigDrop'),'移到垃圾桶','M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5');
 {const sign=(id,name,path,word)=>named(el(id),name,path,word);
  sign('canvasCompare','和前一張對照','M12 4v16M4 6h5v12H4zM15 6h5v12h-5z','對照');sign('viewBase','看改之前的圖','M4 12a8 8 0 1 0 2.300-5.600L4 8.500M4 4v4.500h4.500M12 8v4.500l3 2','改之前');sign('viewResult','回到改好的圖','M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3','看改好的圖');setIcon(el('canvasLarge'),'看圖',expand);
  sign('canvasMask','修改選區','M8.500 19c-3.500-1-5-3.600-5-6.500C3.500 7.700 7.300 4.500 12 4.500s8.500 3.200 8.500 7.500-3.800 7-8 7c-1.200 0-1.500 1.500-.500 2.200','修改選區');sign('viewReport','中英分析','M5 5h14M5 10h14M5 15h9M5 20h6','中英分析');}
 el('deedRow').addEventListener('click',e=>{if(e.target.closest('.way'))el('deeds').open=false;});
 // Without a base picture there is nothing of its own to show, so the person is back among the pictures.
 function source(){openInfo(false);zoom.reset();if(slots[0]){home=false;job=null;wall=false;paint(false);}else if(home)paint(false);else{wall=true;watched='';job=newest();if(!job&&!making)return toHome();paint(true);}}
 let writing=false;for(const kind of ['focus','pointerdown','input'])prompt.addEventListener(kind,()=>{writing=true;}); // The cursor may still stand there from the words that were sent.
 function show(j,output=true,hold=false,live=false){leaveHome();openHistory(false);openMore(false);if(making)el('wideDone').click();making=writing=wall=false;abreast=live?data.batch?.id??'':'';openSet(false);refsOpen=false;follow(j,output,hold);foldRefs();settle();}
 // The canvas moves on by itself. Somebody who looks through the library stays there.
 function follow(j,output=true,hold=false,keep=false){
  if(!hold&&job?.id!==j.id)zoom.reset();
  job=j;report.hidden=true;if(slots[0]?.shut&&output&&previous?.id===j.id)draftBox.openBase();paint(output);if(resultView&&!keep)followBase(j);
 }
 // A page that is loaded again is at the same place.
 if(start?.seed){testSeed.value=start.seed;noctqChain.borrow(!!start.lent);}if(start?.count)quantity.value=countOf(start);
 function sync(next){
  noctqWall.visit(next.jobs.filter(j=>j.result));el('firstWait')?.remove();
  if(coming){
   const {at,id,from,top=0,set}=coming,j=at==='one'&&next.jobs.find(j=>j.id===id&&!j.archived_at&&!j.missing);coming=null;desktop.classList.remove('coming');
   if(j)show(j,true,false,set);else if(at==='one'&&from!=='wall')toHome();else{mark=top;wall=true;job=newest();if(job){paint(true);void noctqHome.seek(top);}}
  }
  if(!settled){settled=true;if(start){noctqFolders.at(start.folder);if(start.library)openHistory(true);}}
  if(home){paint(false);settle();return;} // Home never opens a picture by itself.
  // Among all pictures the newest one is the current one, and so is one that is being drawn. A failure stays until it was read.
  // With a few pictures the one that is looked at stays: the page is a view of that one, not a wall.
  if(wall&&!making&&(hasWall()||!next.jobs.find(j=>j.id===job?.id)?.result)){const j=newest();if(j&&!j.result)watched=j.id;if(j&&j.id!==job?.id&&(hasWall()||!(watched===job?.id&&next.jobs.some(x=>x.id===job.id&&x.status==='failed'))))follow(j);}
  if(!job){if(!slots[0]&&!making)return toHome();settle();return;}
  const updated=next.jobs.find(j=>j.id===job.id);
  if(!updated||updated.archived_at||updated.missing){leaveBase();source();return}
  const lands=!job.result&&!!updated.result;
  job=updated;paint(lands||resultView);
  if(lands)landed=job.id;
  if(landed&&!candidates){if(landed===job.id)followBase(job,true);landed=null;} // A series goes on from its last picture, not from each one that passes.
 }
 el('viewBase').onclick=()=>paint(false);
 el('viewResult').onclick=()=>paint(true);
 el('backToDraft').onclick=source;
 el('canvasCompare').onclick=()=>openCompare(job,el('canvasCompare'));
 el('canvasVersions').onclick=()=>window.noctqBatchView.openVersions(job.id,el('canvasVersions'));
 // What the large view needs to show the same as the canvas.
 const large=(place=job?placeOf(job):'')=>[resultView?job:{result:{...shownOne(),url:new URL(photo.dataset.of,location.href).href,size:trueSize()}},el('canvasLarge'),()=>pictures(place),photo];
 el('canvasLarge').onclick=()=>openImagePreview(...large());
 el('baseUse').onclick=()=>asPrevious(job,true);
 function useHere(j){show(j);if(prompt.value.trim())return asPrevious(job,true);if(!ours(job))asPrevious(job,true);takeHere();}
 // The words of a finished picture, to go on from: with its picture when they change one, and for a new one when they describe it.
 // Into the panel when it is open. Else home has the box for a new one, and a change goes to its picture.
 function toBox(j){
  if(making||home&&j?.reference_url===undefined)return;if(!j?.reference_url)return goFor('new');
  const there=x=>x?.result&&!x.missing&&!x.archived_at,from=data.jobs.find(x=>x.id===j.options?.previous&&there(x))??data.jobs.find(x=>x.id===j.id&&there(x));if(!from)return goFor('new');
  leaveHome();if(previous?.id!==from.id){epoch++;pin=null;intent='edit';setBase(from,true);controls(true);}job=from;wall=false;abreast='';paint(true);make(true);
 }
 function reuse_(j){if(!j)return;toBox(j);sayAgain(j);caret();}
 noctqChain.wire();noctqRepair.wire();noctqHow.wire();noctqPaper.wire();noctqTake.wire();el('basePin').onclick=()=>{pin=pin!==true;if(resultView)followBase(job);renderNext();save();};
 el('canvasRetry').onclick=()=>redo(job);
 el('canvasWhy').onclick=()=>{openInfo(true);el('infoClose').focus({preventScroll:true})};
 el('canvasMask').onclick=()=>{if(atBase()&&!el('drawOpen').disabled)el('drawOpen').click()};
 // The base picture, or the sentence, is another one than a moment ago, and nobody here did that.
 function refresh(){if(quietly)return;if(making&&!slots[0])make(false);if(home||!job&&(slots[0]||making))paint(false);else if(!job&&!wall)source();else renderNext();}
 if(home)paint(false);else{desktop.dataset.view='stage';desktop.classList.add('coming');}
 // A picture from somewhere else is changed now: the library, or the large view.
 function change(j){show(j);begin();}
 // The picture that an arrow would turn to, or nothing where none turns.
 const next=by=>making||home||onWall()||!resultView||!cells.hidden||el('canvasZoom').value!=='fit'?null:beside(by);
 // Whether a second picture has one to help: the base of the open panel, and else the picture that the bar means.
 const changes=()=>!home&&!onWall()&&(making||!job?!!slots[0]&&intent==='edit':!!editable());
 return {line:curtain.along,change,changes,begin,useHere,refresh,next,turn:turnTo,home:()=>home,place,top:()=>onWall()?desktop.scrollTop:mark,goTo,goFor,goOn,toNew,toAll,toBox,toBase,carry,exchange,lay,amend,inBox,common,setCommon,wake,rebase,kind,box,waiting:()=>shorten(aside.text,60)||(ownPhoto(aside.slots[0])?'你加入的圖':'')||(d=>d?shorten(d.text,60)||'還沒送出的修改':'')(noctqApart.last()?.[1]),stepBack,show,open,make,gather,browse:browseAll,setOut,making:()=>making,reuse:reuse_,toWall,rest:settle,onWall,makeWay,awaits:()=>coming?.id,source,sync,refreshReport,large,pictures,picture:()=>resultView&&photo.complete&&photo.naturalWidth?photo:null,info:openInfo,library:openHistory,current:()=>job?.id??null,waitsFor:id=>!job||job.id===id||id===data.redrawing&&!!data.jobs.find(j=>j.id===id&&j.options?.redraw_of===job.id),onDraft:atBase,maskState,renderNext,advance:(old,j)=>{if(old===job?.id)follow(j)},whole:()=>!!abreast&&!!asWhole()};
}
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
for(const [panel,button] of [['history','historyClose'],['styleAnswer','dismissStyle'],['talk','talkClose']])backCloses(el(panel),()=>!el(panel).hidden,()=>el(button).click());
// A page of the settings covers the row that opened it, so it has a way back of its own.
for(const id of ['artMenu','writeMenu','exampleMenu']){const p=el(id),b=btn('',()=>{p.open=false;p.querySelector('summary').focus({preventScroll:true});},'ghost sheet-back');setIcon(b,'回到設定','M15 5l-7 7 7 7');p.querySelector('.sheet .with-tip').prepend(b);}
for(const p of pops)backCloses(p,()=>p.open,()=>{p.open=false;});
backCloses(el('samples'),()=>!el('samples').hidden,()=>noctqHome.samples(false));
backCloses(el('backToLook'),()=>!el('backToLook').hidden,()=>el('backToLook').click());
backCloses(el('moreBox'),()=>!el('moreBox').hidden,()=>openMore(false));backCloses(el('setBox'),()=>!el('setBox').hidden&&(studio.making()||studio.home()),()=>openSet(false));
backCloses(el('wideBar'),()=>!el('wideBar').hidden,()=>el('wideDone').click());
// What a new load of the page does not keep, in words. Empty when nothing gets lost.
const lostByLoading=()=>reading||assisting?'進行中的分析會中斷':styleText?'分析結果不會留著':draftBox.unsafe()||noctqApart.unsafe()||trainingAdds()?'加入的圖要再選一次':window.noctqUnapplied?.()?'沒套用的選區不會留著':'';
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
  if(e.touches.length!==1||managing||noctqChoose.on()||document.querySelector('dialog[open]')||e.target.closest('input[type=range],textarea:not(:placeholder-shown),[data-pulls],#isle'+(studio.home()?'':',#form'))||!atTop(e.target)||e.target.closest('#canvasFrame')&&el('canvasZoom').value!=='fit')return;
  from={x:e.touches[0].clientX,y:e.touches[0].clientY,on:false};
 },{passive:true});
 document.addEventListener('touchmove',e=>{
  if(!from||busy)return;if(e.touches.length!==1)return rest();
  const x=e.touches[0].clientX-from.x,y=e.touches[0].clientY-from.y;
  if(!from.on){if(Math.max(Math.abs(x),y)<14&&y>-8)return;if(y<14||y<Math.abs(x)*1.4)return rest();from.on=true;from.y+=14;return;}
  far=Math.max(0,Math.min(88,y*.5));sign.hidden=!far;sign.style.translate='-50% '+far+'px';icon.style.rotate=far*4+'deg';
  const due=far>=FULL,atHome=studio.home(),lost=atHome?lostByLoading():'',said=!due?'':atHome?'放開就重新載入'+(lost&&'，'+lost):noctqHome.from()==='wall'?'放開就回全部圖片':'放開就回主頁';if(words.textContent!==said)words.textContent=said;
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
const startDraft={images:noctqShared.older()&&Number(saved.images)||0};varyWords.checked=saved.vary!==false;{const kept=saved.writes??{new:saved.writeDetails,look:saved.writeDetails};for(const kind in writes)if(typeof kept[kind]==='boolean')writes[kind]=kept[kind];}for(const kind in lengths){const kept=saved.lengths?.[kind]??saved.writeLength;if(knownLength(kept)&&(saved.defaults===DEFAULTS||kept!=='usual'))lengths[kind]=kept;}if(typeof saved.written?.text==='string'||typeof saved.written?.sheet==='string')written=typeof saved.written.text!=='string'?{...saved.written}:{...saved.written,text:saved.written.text,look:saved.written.look===true,...(Number.isInteger(saved.written.own)?{own:saved.written.own}:{}),...(typeof saved.written.from==='string'?{from:saved.written.from}:{}),...(typeof saved.written.avoid==='string'?{avoid:saved.written.avoid}:{})};promptEnabled=saved.promptEnabled===true;el('promptToggle').checked=promptEnabled;if(saved.intent==='style'&&typeof saved.adoptedStyle==='string'&&saved.adoptedStyle.trim()){intent='style';adoptedStyle=saved.adoptedStyle.slice(0,4000);}if(typeof saved.prompt==='string')prompt.value=saved.prompt;if(typeof saved.preset==='string')wantedPreset=saved.preset;if(typeof saved.negative==='string')wantedNegative=saved.negative;if(typeof saved.avoid==='string')wantedAvoid=saved.avoid;guests=guestsFrom(saved.guests);if(Object.hasOwn(ASPECT_NAMES,saved.aspect??'')||isOwn(saved.aspect))wantedAspect=saved.aspect;renderChoices();if([...size.options].some(o=>o.value===saved.size))size.value=saved.size;if(Object.hasOwn(BACKDROPS,saved.backdrop??''))backdrop=saved.backdrop;allSteps=saved.defaults!==DEFAULTS||saved.allSteps!==false;fineSteps=saved.fineSteps===true;if(STEP_KINDS.includes(saved.editSteps))editSteps=saved.editSteps;noctqWays.put(saved.sampling);
noctqPlaces.wire();noctqPlaces.put(saved.places);studio.wake(saved);noctqHome.wire();
controls(true);count();studio.rest();poll();




/* Local hand-drawn selection. Export an 8-bit grayscale PNG for the existing mask path. */
(function initRegionDraw(){
 const dialog=el('drawDialog'), view=el('drawCanvas'), base=el('drawBase'), cursor=el('drawCursor');
 const paint=document.createElement('canvas'), pc=paint.getContext('2d',{willReadFrequently:true}), vc=view.getContext('2d');
 let chosen=null, path=null; // chosen: the sides of what is selected
 let source=null, mode='paint', drawing=false, ready=false, encoding=false, last=null, keypoint={x:0,y:0}, serial=0;
 const say=text=>{el('drawMessage').textContent=text};
 const back=[],forward=[];
 // The part that the model gets: the circle and what is around it. A part that is small or long takes more of the picture along, as widened() in noctq_large_region.py.
 function cutOut(l,t,r,b,w,h){
  const grow=(low,high,goal,limit)=>{goal=Math.min(limit,Math.max(high-low,goal));low=Math.min(Math.max(0,low-Math.floor((goal-(high-low))/2)),limit-goal);return [low,low+goal];};
  [l,r]=grow(l,r,Math.max(128,Math.ceil(Math.max(b-t,128)*2/5)),w);[t,b]=grow(t,b,Math.max(128,Math.ceil((r-l)*2/5)),h);return [l,t,r,b];
 }
 let referenceRGB=null,dirty=false,badShape=false; // referenceRGB: the pixels of the picture itself. Until they are there nothing can be applied.
 const draws=on=>{ready=on;dialog.toggleAttribute('data-draws',on);};
 function historyButtons(){
  el('maskUndo').disabled=!back.length||encoding;
  el('maskRedo').disabled=!forward.length||encoding;
 }
 function snapshot(){
  const rgba=pc.getImageData(0,0,paint.width,paint.height).data,alpha=new Uint8Array(rgba.length/4);
  for(let k=0,at=3;k<alpha.length;k++,at+=4)alpha[k]=rgba[at];
  return alpha;
 }
 function remember(){
  if(back.length>=8)back.shift();
  dirty=true;back.push(snapshot());forward.length=0;historyButtons();
 }
 function travel(from,to){
  if(!ready||drawing||encoding||!from.length)return;
  to.push(snapshot());const alpha=from.pop(),v=pc.createImageData(paint.width,paint.height);
  for(let i=0;i<alpha.length;i++)v.data[i*4+3]=alpha[i];
  pc.putImageData(v,0,0);redraw();historyButtons();showBounds();
 }
 function showBounds(){
  if(!ready)return;
  const w=paint.width,h=paint.height,mask=snapshot(),box=el('maskBox');
  let l=w,t=h,r=0,b=0,count=0;
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++)if(mask[i]>=128){if(x<l)l=x;if(x>=r)r=x+1;if(y<t)t=y;b=y+1;count++;}
  box.hidden=!count||Math.max(w,h)<=1024;chosen=count?{l,t,r,b}:null;nearer();
  badShape=false;el('drawApply').disabled=encoding||!referenceRGB;
  if(!count){el('maskStats').textContent='尚未選取';return}
  let summary='可修改 '+(100*count/(w*h)).toFixed(1)+'%';const brief=summary;
  if(!box.hidden){
   [l,t,r,b]=cutOut(Math.max(0,l-90),Math.max(0,t-90),Math.min(w,r+90),Math.min(h,b+90),w,h);
   Object.assign(box.style,{left:l*100/w+'%',top:t*100/h+'%',width:(r-l)*100/w+'%',height:(b-t)*100/h+'%'});
   const ratio=(r-l)/(b-t);
   summary+=' · 虛線裁切 '+(r-l)+' × '+(b-t)+'';
   badShape=Math.min(r-l,b-t)<128||ratio<.4||ratio>2.5;
   if(badShape)summary+=' · 這張圖太'+(ratio>1?'扁':'窄')+'，不能圈一塊改'; // Only a picture that is so itself.
   el('drawApply').disabled=badShape||encoding||!referenceRGB;
  }else summary+=' · 整張推論，僅回貼選區';
  if(narrow.matches){el('maskStats').textContent=badShape?summary.split(' · ').at(-1):brief;return;}
  el('maskStats').textContent=summary+' · 邊緣依選區大小自動羽化 0–6 px'; // the server picks the width
 }
 function pickColor(p){
  const w=paint.width,h=paint.height,px=referenceRGB;
  if(!px){say('底圖還在載入，載完就能點選同色區。');return;}
  const seed=Math.floor(p.y)*w+Math.floor(p.x),limit=Number(el('pickTolerance').value);
  const used=new Uint8Array(w*h),queue=new Uint32Array(w*h);
  let read=0,n=0;
  function add(i){
   if(used[i])return;
   used[i]=1;
   const j=i*4,k=seed*4;
   if(Math.max(Math.abs(px[j]-px[k]),Math.abs(px[j+1]-px[k+1]),Math.abs(px[j+2]-px[k+2]))<=limit)queue[n++]=i;
  }
  add(seed);
  while(read<n){
   if(n>w*h*.65){say('相近顏色範圍太大，已保留原選區。請降低容差或手繪。');return}
   const i=queue[read++];
   if(i%w)add(i-1);if(i%w<w-1)add(i+1);if(i>=w)add(i-w);if(i+w<w*h)add(i+w);
  }
  if(n<9){say('區域太小，已保留原選區。請提高容差或手繪。');return}
  remember();
  const v=pc.getImageData(0,0,w,h);
  for(let i=0;i<n;i++)v.data[queue[i]*4+3]=255;
  pc.putImageData(v,0,0);redraw();showBounds();say('已預覽連續色塊。可繼續點選、手繪或擦除，按「套用選區」才生效。');
 }
 el('pickColor').onclick=()=>setMode('color');
 el('maskUndo').onclick=()=>travel(back,forward);
 el('maskRedo').onclick=()=>travel(forward,back);
 el('maskOpacity').oninput=()=>view.style.opacity=el('maskOpacity').value/100;
 const wrap=el('maskViewport'),work=wrap.querySelector('.draw-work'),whole=el('maskWhole');let wide=1; // wide: how many times larger than the whole picture in its window
 function enlarge(factor){
  wide=factor;base.style.maxWidth='none';base.style.maxHeight='none';
  base.style.width=Math.round(Math.min(wrap.clientWidth/view.width,(narrow.matches?wrap.clientHeight:innerHeight*.5)/view.height,1)*view.width*factor)+'px';
  nearer();whole.hidden=wide<1.005;whole.firstChild.textContent=wide.toFixed(1)+' 倍';whole.setAttribute('aria-label','放大 '+wide.toFixed(1)+' 倍，按一下看整張');
 }
 el('maskZoom').onchange=()=>enlarge(Number(el('maskZoom').value));
 new ResizeObserver(()=>{if(ready&&narrow.matches&&wide<1.005&&!touches.size)enlarge(1);}).observe(wrap);
 whole.onclick=()=>{el('maskZoom').value='1';enlarge(1);};
 // One press leads to what is chosen, and the next one back to the whole picture.
 const near=el('maskNear');
 const nearest=()=>{const fit=Math.min(wrap.clientWidth/view.width,wrap.clientHeight/view.height,1);return chosen?Math.max(1,Math.min(8,.7*Math.min(wrap.clientWidth/((chosen.r-chosen.l)*fit),wrap.clientHeight/((chosen.b-chosen.t)*fit)))):1;};
 function nearer(){near.hidden=!chosen||wide>=1.005||nearest()<1.3;}
 near.onclick=()=>{const {l,t,r,b}=chosen;enlarge(nearest());wrap.scrollLeft=(l+r)/2/view.width*work.offsetWidth-wrap.clientWidth/2;wrap.scrollTop=(t+b)/2/view.height*work.offsetHeight-wrap.clientHeight/2;};
 function zoomAt(factor,x,y){
  const r=work.getBoundingClientRect(),w=wrap.getBoundingClientRect(),at=[(x-r.left)/r.width,(y-r.top)/r.height];
  enlarge(factor);wrap.scrollLeft=at[0]*work.offsetWidth-(x-w.left);wrap.scrollTop=at[1]*work.offsetHeight-(y-w.top);
 }
 // Two fingers move and enlarge it, as on every other picture. What the first one drew until the second came is taken back.
 // While they hold it, it only looks larger. The page is laid out once, when one of them leaves.
 const touches=new Map();let pinched=null,due=0;
 function pinch(){
  const m=between(...touches.values()),r=work.getBoundingClientRect(),w=wrap.getBoundingClientRect();
  pinched={m,r,w,wide,at:[(m.x-r.left)/r.width,(m.y-r.top)/r.height],by:1,left:r.left,top:r.top};work.style.transformOrigin='0 0';work.style.willChange='transform';
 }
 function spread(){
  due=0;if(!pinched||touches.size!==2)return;
  const {m,r,w,at}=pinched,now=between(...touches.values()),by=pinched.by=m.wide?Math.max(1,Math.min(8,pinched.wide*now.wide/m.wide))/pinched.wide:1;
  const place=(middle,share,long,from,side)=>long<=side?from+(side-long)/2:Math.max(from+side-long,Math.min(from,middle-share*long));
  pinched.left=place(now.x,at[0],r.width*by,w.left,w.width);pinched.top=place(now.y,at[1],r.height*by,w.top,w.height);
  work.style.transform='translate('+(pinched.left-r.left)+'px,'+(pinched.top-r.top)+'px) scale('+by+')';
 }
 function lay(){
  if(due)cancelAnimationFrame(due);if(!pinched)return;spread();
  const {w,by,left,top}=pinched;work.style.transform=work.style.willChange='';enlarge(pinched.wide*by);wrap.scrollLeft=w.left-left;wrap.scrollTop=w.top-top;
 }
 dialog.addEventListener('keydown',e=>{
  if(!ready||encoding||drawing||e.repeat||e.isComposing)return;
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){
   e.preventDefault();el(e.shiftKey?'maskRedo':'maskUndo').click();
  }
  if(e.key.toLowerCase()==='v'&&!e.ctrlKey&&!e.altKey&&!e.metaKey)dialog.classList.add('plain');
 });
 dialog.addEventListener('keyup',e=>{if(e.key.toLowerCase()==='v')dialog.classList.remove('plain')});
 window.addEventListener('blur',()=>dialog.classList.remove('plain'));
 dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  referenceRGB=null;back.length=forward.length=0;historyButtons();dialog.classList.remove('plain');
  el('maskStats').textContent='';el('maskBox').hidden=true;base.style.width=base.style.maxWidth=base.style.maxHeight='';
 });

 const TOOLS={loop:['drawLoop','把要改的地方圈起來，裡面會自動填滿。兩指可以放大。'],box:['drawFrame','從一角拉到另一角。兩指可以放大。'],paint:['drawPaint','塗在要改的地方。放大之後，筆刷會跟著變細。'],erase:['drawErase','擦掉不想改的部分。放大之後，會擦得更細。'],
  move:['drawMove','一指拖動畫面。點兩下放大，再點兩下看整張。'],color:['pickColor','點一下圖，選起顏色相近的一整塊。']};
 function setMode(next){
  mode=next;path=null;dialog.dataset.mode=next;for(const name in TOOLS)el(TOOLS[name][0]).setAttribute('aria-pressed',String(name===next));el('toleranceWrap').hidden=next!=='color';
  if(ready){redraw();if(narrow.matches)say(TOOLS[next][1]);}
 }
 // On a phone the brush keeps its size on the screen, so it gets finer when the picture is enlarged.
 const brush=()=>Number(el('drawSize').value)/(narrow.matches?wide:1),perDot=()=>view.width/view.getBoundingClientRect().width;
 // An outline: what is inside gets chosen when the finger leaves. path: its points so far, in pixels of the picture.
 const isShape=()=>mode==='loop'||mode==='box';
 const corners=()=>mode!=='box'?path:path.length<2?[]:[path[0],{x:path[1].x,y:path[0].y},path[1],{x:path[0].x,y:path[1].y}];
 const trace=(c,points)=>{c.beginPath();points.forEach((q,i)=>i?c.lineTo(q.x,q.y):c.moveTo(q.x,q.y));};
 const around=(q,by)=>{const x=q.map(p=>p.x),y=q.map(p=>p.y),l=Math.floor(Math.min(...x)-by),t=Math.floor(Math.min(...y)-by);return [l,t,Math.ceil(Math.max(...x)+by)-l,Math.ceil(Math.max(...y)+by)-t];};let drawn=null; // drawn: where the last outline lies
 function outline(){
  const points=corners(),k=perDot(),now=points.length<2?null:around(points,6*k);redraw(path.length>2||mode==='box'?drawn??now:null);drawn=now;if(points.length<2)return;
  vc.save();vc.lineJoin=vc.lineCap='round';trace(vc,points);vc.closePath();vc.fillStyle='rgba(255,90,65,.45)';vc.fill();
  if(mode==='loop')trace(vc,points);vc.strokeStyle='#111';vc.lineWidth=5*k;vc.stroke();vc.strokeStyle='#fff';vc.lineWidth=2.5*k;vc.stroke();vc.restore();
 }
 function enclose(){
  const points=corners();path=null;let area=0,long=0;
  points.forEach((a,i)=>{const b=points[(i+1)%points.length];area+=a.x*b.y-b.x*a.y;long+=Math.hypot(b.x-a.x,b.y-a.y);});
  if(long<20*perDot()){redraw();return;} // a tap
  const line=mode==='loop'&&Math.abs(area)/2<.012*long*long;remember();pc.globalCompositeOperation='source-over';pc.strokeStyle=pc.fillStyle='white';trace(pc,points);
  // Somebody who draws across a thing and not around it means the thing as well.
  if(line){pc.lineCap=pc.lineJoin='round';pc.lineWidth=brush();pc.stroke();}else{pc.closePath();pc.fill();}
  redraw();if(!narrow.matches)say('已修改選區；套用前不會變更原遮罩。');
 }
 // The finger hides what it draws on. This shows it beside the finger.
 const loupe=el('maskLoupe'),glass=loupe.getContext('2d');let side='left';
 function magnify(e){
  const p=position(e),w=wrap.getBoundingClientRect(),k=perDot(),size=116,span=size*k/2,x=p.x-span/2,y=p.y-span/2,n=loupe.width;
  const f=base.naturalWidth/view.width;glass.fillStyle='#0b0d13';glass.fillRect(0,0,n,n);glass.drawImage(base,x*f,y*f,span*f,span*f,0,0,n,n);glass.globalAlpha=Number(view.style.opacity)||1;glass.drawImage(view,x,y,span,span,0,0,n,n);glass.globalAlpha=1;
  const round=isShape()?7:Math.max(4,brush()/2/span*n);glass.beginPath();glass.arc(n/2,n/2,round,0,Math.PI*2);glass.lineWidth=5;glass.strokeStyle='#111';glass.stroke();glass.lineWidth=2.5;glass.strokeStyle='#fff';glass.stroke();
  if(e.clientY<w.top+size+50){if(e.clientX<w.left+size+50)side='right';else if(e.clientX>w.right-size-50)side='left';}
  const edge=spacing('s2');loupe.style.top=w.top+edge+'px';loupe.style.left=(side==='left'?w.left+edge:w.right-size-edge)+'px';loupe.hidden=false;
 }
 // at: only this part has changed.
 function redraw(at=null){
  vc.save();if(at){vc.beginPath();vc.rect(...at);vc.clip();}
  vc.clearRect(0,0,view.width,view.height);vc.globalCompositeOperation='source-over';vc.drawImage(paint,0,0);
  vc.globalCompositeOperation='source-in';vc.fillStyle='rgb(255,90,65)';vc.fillRect(0,0,view.width,view.height);vc.globalCompositeOperation='source-over';vc.restore();
 }
 function position(e){const r=view.getBoundingClientRect();return {x:Math.max(0,Math.min(view.width-1,(e.clientX-r.left)*view.width/r.width)),y:Math.max(0,Math.min(view.height-1,(e.clientY-r.top)*view.height/r.height))};}
 function mark(a,b){
  if(!ready||encoding)return;
  pc.globalCompositeOperation=mode==='paint'?'source-over':'destination-out';pc.strokeStyle='white';pc.fillStyle='white';pc.lineCap=pc.lineJoin='round';pc.lineWidth=brush();
  pc.beginPath();pc.moveTo(a.x,a.y);pc.lineTo(b.x,b.y);pc.stroke();pc.beginPath();pc.arc(b.x,b.y,pc.lineWidth/2,0,Math.PI*2);pc.fill();pc.globalCompositeOperation='source-over';redraw(around([a,b],pc.lineWidth));if(!narrow.matches)say('已修改選區；套用前不會變更原遮罩。');
 }
 function keyCursor(){cursor.hidden=false;cursor.style.left=(100*keypoint.x/view.width)+'%';cursor.style.top=(100*keypoint.y/view.height)+'%';}
 function u32(n){const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,n>>>0);return b;}
 function crc32(data){let c=0xffffffff;for(const v of data){c^=v;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
 function chunk(name,data){const t=new TextEncoder().encode(name),crc=new Uint8Array(t.length+data.length);crc.set(t);crc.set(data,t.length);return new Blob([u32(data.length),t,data,u32(crc32(crc))]);}
 async function decodePlainGrayPng(file,w,h){
  const bad='原遮罩無法安全解碼；原遮罩未變更，請改用無附加資料的灰階 PNG。';
  if(typeof DecompressionStream!=='function')throw Error('此瀏覽器不支援安全讀取遮罩；原遮罩未變更。');
  if(file.size>4*1024*1024)throw Error(bad);
  const bytes=new Uint8Array(await file.arrayBuffer()),sig=[137,80,78,71,13,10,26,10];
  if(bytes.length<8||!sig.every((v,i)=>bytes[i]===v))throw Error(bad);
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),idat=[];
  let pos=8,seenHeader=false,seenEnd=false,depth=0,totalCompressed=0;
  while(pos<bytes.length){
   if(bytes.length-pos<12)throw Error(bad);
   const len=dv.getUint32(pos),start=pos+8,end=start+len;
   if(len>bytes.length-pos-12)throw Error(bad);
   const name=String.fromCharCode(...bytes.subarray(pos+4,pos+8));
   if(crc32(bytes.subarray(pos+4,end))!==dv.getUint32(end))throw Error(bad);
   if(name==='IHDR'){
    if(seenHeader||pos!==8||len!==13||dv.getUint32(start)!==w||dv.getUint32(start+4)!==h)throw Error(bad);
    depth=bytes[start+8];if(![1,8].includes(depth)||bytes[start+9]!==0||bytes[start+10]!==0||bytes[start+11]!==0||bytes[start+12]!==0)throw Error(bad);
    seenHeader=true;
   }else if(name==='IDAT'){
    if(!seenHeader||seenEnd)throw Error(bad);idat.push(bytes.subarray(start,end));totalCompressed+=len;
   }else if(name==='IEND'){
    if(!seenHeader||!idat.length||!totalCompressed||len!==0||end+4!==bytes.length)throw Error(bad);
    seenEnd=true;
   }else throw Error('原遮罩含不支援的附加或色彩資料；原遮罩未變更。');
   pos=end+4;if(seenEnd)break;
  }
  if(!seenEnd||pos!==bytes.length)throw Error(bad);
  const rowBytes=Math.ceil(w*depth/8),expected=(rowBytes+1)*h;
  const reader=new Blob(idat).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const packed=new Uint8Array(expected);let used=0;
  try{
   while(true){const {value,done}=await reader.read();if(done)break;
    if(value.length>expected-used){await reader.cancel();throw Error(bad);}
    packed.set(value,used);used+=value.length;
   }
  }catch(_){throw Error(bad);}finally{reader.releaseLock();}
  if(used!==expected)throw Error(bad);
  const pixels=pc.createImageData(w,h),prev=new Uint8Array(rowBytes),current=new Uint8Array(rowBytes);
  const paeth=(a,b,c)=>{const p=a+b-c,da=Math.abs(p-a),db=Math.abs(p-b),dc=Math.abs(p-c);return da<=db&&da<=dc?a:db<=dc?b:c;};
  for(let y=0;y<h;y++){
   const offset=y*(rowBytes+1),filter=packed[offset];if(filter>4)throw Error(bad);
   for(let x=0;x<rowBytes;x++){
    const v=packed[offset+1+x],left=x?current[x-1]:0,up=prev[x],upperLeft=x?prev[x-1]:0;
    current[x]=(v+(filter===0?0:filter===1?left:filter===2?up:filter===3?Math.floor((left+up)/2):paeth(left,up,upperLeft)))&255;
   }
   for(let x=0;x<w;x++){
    const level=depth===8?current[x]:((current[x>>3]>>(7-(x&7)))&1)*255,i=(y*w+x)*4;
    pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=255;pixels.data[i+3]=level>=128?255:0;
   }
   prev.set(current);
  }
  return pixels;
 }
 async function maskPng(){
  if(typeof CompressionStream!=='function')throw Error('此瀏覽器不支援產生遮罩；請上傳灰階 PNG。');
  const w=paint.width,h=paint.height,rgba=pc.getImageData(0,0,w,h).data,rows=new Uint8Array((w+1)*h);let white=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const v=rgba[(y*w+x)*4+3]>=128?255:0;rows[y*(w+1)+1+x]=v;if(v)white++;}
  if(!white||white===w*h)throw Error('請選取部分區域，並保留未修改區域。');
  const stream=new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'));
  const zipped=new Uint8Array(await new Response(stream).arrayBuffer()),header=new Uint8Array(13),dv=new DataView(header.buffer);dv.setUint32(0,w);dv.setUint32(4,h);header[8]=8;header[9]=0;
  return new Blob([new Uint8Array([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',zipped),chunk('IEND',new Uint8Array())],{type:'image/png'});
 }
 let liked=null;for(const name of ['loop','box','paint','erase','move'])el(TOOLS[name][0]).onclick=()=>{if(name!=='erase'&&name!=='move')liked=name;setMode(name);};
 const more=el('maskMore'),showMore=on=>{dialog.classList.toggle('more',on);more.setAttribute('aria-expanded',String(on));more.textContent=on?'收起':'更多';};
 more.onclick=()=>{showMore(!dialog.classList.contains('more'));if(wide<1.005)enlarge(1);};
 let sized=false;el('drawSize').oninput=e=>{sized||=!!e;el('drawSizeValue').textContent=el('drawSize').value};
 el('drawClear').onclick=()=>{if(!ready||encoding)return;remember();pc.clearRect(0,0,paint.width,paint.height);redraw();showBounds();say('已清除畫布選區，尚未套用。');};
 el('drawClose').onclick=()=>dialog.close();
 // A finger draws as soon as it moves or has lain there for a moment. Until then it may be the first of two.
 let coming=null;
 const forget=()=>{clearTimeout(coming?.timer);coming=null;};
 function takeBack(){if(!drawing)return;if(path){path=null;drawing=false;last=null;redraw();return;}stop();travel(back,forward);forward.pop();historyButtons();}
 function start(at){drawing=true;last=at;if(isShape()){path=[at];return;}remember();mark(at,at);}
 function begin(){const from=coming?.at;forget();if(!from||!ready||encoding)return;start(from);}
 // held: one finger or the mouse moves the enlarged picture. tapped: the last short touch, for two of them make it large or small.
 let held=null,tapped=null,pressed=null;
 const hold=e=>{held={x:e.clientX,y:e.clientY,left:wrap.scrollLeft,top:wrap.scrollTop};};
 function tap(e){
  const now=performance.now(),spot={x:e.clientX,y:e.clientY,at:now};
  if(!pressed||pinched||now-pressed.at>280||Math.hypot(spot.x-pressed.x,spot.y-pressed.y)>12||!isShape()&&mode!=='move'){tapped=null;return;}
  if(tapped&&now-tapped.at<360&&Math.hypot(spot.x-tapped.x,spot.y-tapped.y)<36){tapped=null;if(wide<1.005)zoomAt(2.5,spot.x,spot.y);else enlarge(1);}else tapped=spot;
 }
 view.onpointerdown=e=>{if(!ready||encoding||e.button!==0)return;e.preventDefault();cursor.hidden=true;
  if(e.pointerType==='touch'){
   if(e.isPrimary)touches.clear();if(touches.size<2)touches.set(e.pointerId,{x:e.clientX,y:e.clientY});view.setPointerCapture(e.pointerId);
   if(touches.size===2){forget();takeBack();held=null;loupe.hidden=true;if(pageLarge())touches.clear();else pinch();return;}
   pressed={x:e.clientX,y:e.clientY,at:performance.now()};if(mode==='move'){hold(e);return;}
   if(mode==='color')return; // It picks when the finger leaves, for a second one may still come.
   coming={at:position(e),x:e.clientX,y:e.clientY,timer:setTimeout(begin,90)};return;
  }
  if(mode==='color'){pickColor(position(e));return}view.setPointerCapture(e.pointerId);if(mode==='move'){hold(e);return;}start(position(e));};
 view.onpointermove=e=>{if(touches.has(e.pointerId)){touches.set(e.pointerId,{x:e.clientX,y:e.clientY});if(pinched&&touches.size===2){if(!due)due=requestAnimationFrame(spread);return;}}if(held){wrap.scrollLeft=held.left-(e.clientX-held.x);wrap.scrollTop=held.top-(e.clientY-held.y);return;}if(coming&&Math.hypot(e.clientX-coming.x,e.clientY-coming.y)>8)begin();if(!drawing)return;e.preventDefault();const p=position(e);if(path){if(mode==='box')path[1]=p;else path.push(p);outline();}else mark(last,p);last=p;if(e.pointerType==='touch')magnify(e);};
 const stop=()=>{if(drawing){if(path)enclose();showBounds();}drawing=false;last=null};
 const lift=e=>{held=null;loupe.hidden=true;if(e.type==='pointercancel'&&path)takeBack();if(e.type==='pointerup'&&e.pointerType==='touch'&&touches.size===1)tap(e);if(coming&&e.type==='pointerup')begin();forget();if(e.type==='pointercancel'&&pageLarge())takeBack();stop();if(touches.size===2&&touches.has(e.pointerId))lay();if(!touches.delete(e.pointerId))return;if(!touches.size){if(!pinched&&mode==='color'&&e.type==='pointerup')pickColor(position(e));pinched=null;}};
 view.onpointerup=lift;view.onpointercancel=lift;view.onlostpointercapture=lift;
 view.onkeydown=e=>{if(!ready||encoding)return;const step=e.ctrlKey?1:10,delta={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]}[e.key];
  if(delta){e.preventDefault();keypoint.x=Math.max(0,Math.min(view.width-1,keypoint.x+delta[0]));keypoint.y=Math.max(0,Math.min(view.height-1,keypoint.y+delta[1]));keyCursor();}
  else if(e.key===' '||e.key==='Enter'){e.preventDefault();keyCursor();if(mode==='color')pickColor(keypoint);else{if(mode!=='erase')setMode('paint');remember();mark(keypoint,keypoint);showBounds()}}
 };
 let address=''; // the one of the base picture while the window is open
 // What was drawn and not applied, for each base picture by itself. It goes away with its picture.
 const unapplied=new WeakMap(),layBy=()=>unapplied.set(source,{alpha:snapshot(),w:paint.width,h:paint.height});
 el('drawOpen').onclick=async()=>{
  if(slots[0]?.shut)draftBox.openBase();if(!slots[0]||slots[0].waits||intent!=='edit'||dialog.open)return;
  touchComposer();const token=++serial;source=slots[0];draws(false);encoding=false;dirty=false;badShape=false;chosen=null;showMore(false);setMode(liked??(narrow.matches?'loop':'paint'));cursor.hidden=true;base.removeAttribute('src');el('drawApply').disabled=true;say('正在載入底圖…');dialog.showModal();
  const {thumb_url,size,alpha}=source.result??{},here=()=>token===serial&&dialog.open&&source===slots[0];let again=false,came=false;
  const lay=(w,h)=>{view.width=paint.width=w;view.height=paint.height=h;el('maskZoom').value='1';enlarge(1);};
  const begin=async()=>{ // From here on somebody can draw.
   const w=paint.width,h=paint.height;
   if(regionFile){
    const maskFile=regionFile,v=await decodePlainGrayPng(maskFile,w,h);
    if(!here())return;
    if(maskFile!==regionFile)throw Error('遮罩已變更，請重新開啟畫布。');pc.putImageData(v,0,0);
   }
   keypoint={x:w/2,y:h/2};
   const left=unapplied.get(source);again=left?.w===w&&left.h===h;if(again){const v=pc.createImageData(w,h);for(let i=0;i<left.alpha.length;i++)v.data[i*4+3]=left.alpha[i];pc.putImageData(v,0,0);dirty=true;}unapplied.delete(source);
   redraw();draws(true);el('maskOpacity').oninput();enlarge(1);
   if(finger.matches&&!sized){el('drawSize').value=Math.round(30*w/view.getBoundingClientRect().width);el('drawSize').oninput();} // as wide as a finger, however small the picture is on the screen
   showBounds();view.focus();
  };
  try{
   if(thumb_url)base.src=viewOf(source.result); // It is seen while all of it is on its way, and its size is known, so somebody can draw on it.
   const all=source.file?Promise.resolve(source.file):fetch(source.url,{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.blob();}).catch(()=>{throw Error('無法讀取底圖。');});all.catch(()=>{});
   if(thumb_url&&size&&!alpha&&Math.max(...size)<=limits.region_side){
    lay(...size);await Promise.race([base.decode().catch(()=>all),all]);if(!here())return;
    if(base.naturalWidth){await begin();if(!here())return;say('可以先畫。底圖載完就能套用。');}
   }
   const file=await all;if(!here())return;
   if(address)URL.revokeObjectURL(address);address=URL.createObjectURL(file);const image=new Image();image.src=address;await image.decode();if(!here())return;came=true;
   const w=image.naturalWidth,h=image.naturalHeight;if(!w||!h||Math.max(w,h)>limits.region_side)throw Error('畫選支援長邊 '+limits.region_side+' 像素以下的底圖。');
   let header;
   try{
    header=new Uint8Array(await file.slice(0,26).arrayBuffer());
   }catch(_){throw Error('無法安全檢查底圖透明度；原遮罩未變更。');}
   const png=[137,80,78,71,13,10,26,10];
   if(header.length>=26&&png.every((v,i)=>header[i]===v)&&header[24]===16)
    throw Error('16 位元 PNG 暫不支援手繪透明度檢查；原遮罩未變更。');
   let clear=false;
   try{
    const check=document.createElement('canvas');check.width=w;check.height=h;
    const cx=check.getContext('2d',{willReadFrequently:true});if(!cx)throw Error();
    cx.drawImage(image,0,0);const alpha=cx.getImageData(0,0,w,h).data;
    for(let i=3;i<alpha.length;i+=4)if(alpha[i]!==255){clear=true;break;}
    if(!here())return;if(!clear)referenceRGB=alpha;
   }catch(_){throw Error('讀不到這張圖，請關掉再開一次。');}
   if(clear)throw Error('這張圖的背景是透明的，還不能圈選。可以關掉這裡，直接寫要改什麼。');
   base.src=address;
   if(!ready||paint.width!==w||paint.height!==h){draws(false);lay(w,h);await begin();if(!here())return;}
   showBounds();say(again?'已帶回上次沒有套用的選區。':dirty?'底圖載好了，可以套用選區。':narrow.matches?TOOLS[mode][1]:'畫錯可以擦掉或復原。');
  }catch(e){if(token===serial&&dialog.open){
   const keeps=ready&&dirty&&!came;if(keeps)layBy(); // The line was gone. What was drawn is there again the next time.
   draws(false);drawing=false;path=null;el('drawApply').disabled=true;say((e.message||'無法讀取底圖。')+(keeps?'畫好的選區留著，再開一次畫布就會帶回。':''));
  }}
 };
 window.noctqUnapplied=()=>dialog.open||unapplied.has(slots[0]);
 dialog.addEventListener('close',()=>{if(dialog.open)return;if(ready&&dirty){layBy();toast('選區沒有套用。再開一次畫布就會帶回。');}el('restoreCancelNotice')?.remove();serial++;draws(false);encoding=false;drawing=false;source=null;base.removeAttribute('src');if(address)URL.revokeObjectURL(address);address='';cursor.hidden=true;});
 el('drawApply').onclick=async()=>{
  if(!ready||!referenceRGB||encoding||badShape||source!==slots[0])return;
  if(!chosen&&regionFile){clearRegion();dirty=false;dialog.close();controls(true);toast('已拿掉選區，會改整張圖。');return;} // Cleared, so that the whole picture is changed again.
  const token=serial;encoding=true;el('drawApply').disabled=true;say('正在建立遮罩…');
  try{const blob=await maskPng();if(token!==serial||!dialog.open||source!==slots[0])return;if(blob.size>4*1024*1024)throw Error('遮罩超過 4 MiB，請縮小畫選範圍或改用灰階 PNG。');
   const figure=regionFile?.pose;touchComposer();regionFile=new File([blob],'drawn-selection.png',{type:'image/png'});if(figure)regionFile.pose=figure;el('regionFile').value='';el('regionClear').hidden=false;el('regionStatus').textContent='已套用選區。';err();dirty=false;dialog.close();controls(true);
  }catch(e){if(token===serial&&dialog.open)say(e.message||'無法建立遮罩，請重試。');}
  finally{if(token===serial){encoding=false;el('drawApply').disabled=!ready;}}
 };
})();



// ---------- a style as one file ----------
// Bring a file in. A LoRA alone is known from then on, also before ComfyUI lists it.
// Only an XMLHttpRequest tells how much is on its way already. progress gets that part, from 0 to 1.
function sendStyle(file,progress=()=>{},signal){
 return new Promise((ok,bad)=>{
  const x=new XMLHttpRequest();x.open('POST','/api/style-import?file='+encodeURIComponent(file.name));x.responseType='json';
  x.setRequestHeader('Content-Type','application/octet-stream');x.setRequestHeader('X-NoctQ-Board','1');
  x.upload.onprogress=e=>progress(e.loaded/e.total);x.upload.onload=()=>progress(1);
  x.onload=()=>{const out=x.response??{};if(x.status!==200)return bad(Error(out.error||'沒有匯入，請再試一次。'));if(out.kind==='lora')knowLora(out);ok(out);};
  x.onerror=()=>bad(new TypeError('network'));x.onabort=()=>bad(new DOMException('','AbortError'));
  signal?.addEventListener('abort',()=>x.abort());x.send(file);
 });
}
// The same for a file that lies on the computer of the workbench, and a look into its folders.
async function onComputer(what,path){
 const r=await fetch('/api/style-'+what,{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({path})});
 const out=await r.json().catch(()=>({}));if(!r.ok)throw Error(out.error||'沒有讀到，請再試一次。');
 if(out.kind==='lora')knowLora(out);
 return out;
}
const knowLora=({file,name,text})=>{trainedFiles=[...trainedFiles.filter(x=>x.file!==file),{file,name,text}];};
// A style from a file joins the looks of one's own. The same look only gets the files it lacks, and another one of the same name stands beside it.
async function takeLook(out){
 await readOwnLooks();
 const had=ownLooks.find(x=>x.name===out.name&&x.text===out.text&&!!x.soft===out.soft);
 if(had)return (await changeLook(had.name,look=>({...look,loras:[...(look.loras??[]),...out.loras.filter(x=>!look.loras?.some(y=>y.file===x.file))],lora:look.loras?look.lora:out.lora}))).name;
 return (await addLook({...out,taken:[GAME_LOOK,...looks].map(x=>x.name)})).name;
}
// The window that asked for a style is closed by now. The style is kept all the same, and a line says where.
async function keepStyle(out){
 if(out.kind==='training')return toast('已匯入「'+out.name+'」，在「畫風」選單的「訓練」裡。');
 if(out.kind==='lora'&&!out.text)return toast('「'+loraName(out.file)+'」已存到本機。編輯畫風時，用「加入 LoRA」就能選。');
 toast('已匯入「'+await (out.kind==='style'?takeLook(out):addTrained(out.name,out.text,out.file))+'」，在「畫風」選單就能選。');
}
// One window to bring a style in, from this device or from the disks of the workbench. The work goes on when it is closed, and is there again when it opens.
const importStyle=(()=>{
 const dialog=el('importDialog'),list=el('importList'),place=el('importPath'),note=el('importNote'),bar=el('importBar'),part=el('importPart'),stop=el('importStop'),KEPT='noctq.importFolder';
 let take=null,going=null,turn=0,above=null;
 const say=(text,failed=false)=>{note.textContent=text;note.className=failed?'error':'quiet';};
 const FOLDER='M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z',FILE='M7 3.5h6.5L19 9v9.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2ZM13 4v5.5h5.5';
 const when=time=>new Date(time*1000).toLocaleString('zh-TW',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
 function row(name,icon,told,press){
  const line=document.createElement('li'),button=document.createElement('button'),said=document.createElement('span'),more=document.createElement('small');
  button.type='button';setIcon(button,name,icon);button.removeAttribute('aria-label');button.removeAttribute('title');said.textContent=name;more.textContent=told;if(told)said.append(more);
  button.append(said);button.onclick=press;line.append(button);return line;
 }
 // at: a path, '' for the downloads, or null for the computer itself. again: the folder of the last time, which may be gone. said: what the window has to say when the list is there.
 async function look(at,again=false,said=null){
  const typed=place.value; // What somebody writes while the folder is read stays.
  const mine=++turn;say('正在讀資料夾…');
  let out;try{out=await onComputer('folder',at);}
  catch(e){if(mine!==turn)return;if(again&&at)return look('',false,said??['上次的資料夾現在讀不到，先打開「下載」。']);return say(reason(e,'請再試一次。'),true);}
  if(mine!==turn)return;
  if(out.file)return read(out.file);
  above=out.up;if(place.value===typed)place.value='';el('importUp').disabled=out.path===null;el('importAt').textContent=out.path??'這台電腦';
  if(out.path!==null)try{localStorage.setItem(KEPT,out.path)}catch{}
  list.replaceChildren(...out.files.map(f=>row(f.name,FILE,weight(f.bytes)+' · '+when(f.time)+(f.away?' · 還在雲端':''),()=>{place.value='';void read(f.path);})),...out.folders.map(f=>row(f.name,FOLDER,'',()=>look(f.path))));
  list.scrollTop=0;say(...said??[out.files.length||out.path===null?'':'這個資料夾裡沒有 .zip 或 .safetensors。']);
 }
 // One at a time, whichever window asked. The answer goes to the one that did.
 async function run(words,work,hint='請再試一次。'){
  if(going)return;
  const done=take;going=new AbortController();turn++;say('');dialog.toggleAttribute('data-busy',true);el('importDoing').textContent=words;
  let out;
  try{out=await work(going.signal);}
  catch(e){
   const off=e.name==='AbortError',said=[off?'已取消，沒有匯入。':reason(e,hint),!off];
   if(dialog.open)say(...said);else toastError(said[0]);
  }finally{going=null;dialog.toggleAttribute('data-busy',false);bar.hidden=stop.hidden=true;part.textContent='';}
  if(!out)return;
  dialog.close();
  try{await done(out);}catch(e){toastError(reason(e,'請再試一次。'));}
 }
 const read=path=>run('正在從電腦讀「'+path.split(/[\\/]/).pop()+'」。雲端硬碟的檔案要等它下載。',()=>onComputer('file',path));
 const send=file=>run('正在上傳「'+file.name+'」。螢幕請保持亮著。',signal=>{
  bar.hidden=stop.hidden=false;bar.value=0;part.textContent='0%';
  return sendStyle(file,n=>{
   bar.value=n;part.textContent=Math.floor(n*100)+'%，'+weight(file.size*n)+'／'+weight(file.size);
   if(n===1){stop.hidden=true;el('importDoing').textContent='「'+file.name+'」傳好了，正在放進工作台。';} // From here on it lands, also when nobody waits for it.
  },signal);
 },'請再試一次。從手機上傳時，螢幕要一直亮著。');
 const kept=()=>{try{return localStorage.getItem(KEPT)??''}catch{return ''}};
 stop.onclick=()=>going?.abort();
 // First from where: this device, or the computer of the workbench. Its folders are only read when somebody wants them.
 const folders=on=>{turn++;say('');dialog.toggleAttribute('data-look',on);if(on)void look(kept(),true);};
 el('importPc').onclick=()=>folders(true);el('importBack').onclick=()=>{folders(false);el('importPc').focus({preventScroll:true});};
 el('importPick').onclick=()=>el('importFile').click();
 el('importFile').onchange=()=>{const [file]=el('importFile').files;el('importFile').value='';if(file)void send(file);};
 el('importUp').onclick=()=>void look(above);el('importTop').onclick=()=>void look(null);
 el('importForm').onsubmit=e=>{e.preventDefault();if(going)return;if(place.value.trim())void look(place.value);else place.focus();};
 el('importClose').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{turn++;});
 dialog.addEventListener('dragover',e=>{if(e.dataTransfer?.types?.includes('Files'))e.preventDefault();});
 dialog.addEventListener('drop',e=>{const [file]=e.dataTransfer?.files??[];if(file){e.preventDefault();void send(file);}});
 // done: what to do with the style. file: one that is here already.
 return (done,file)=>{
  dialog.showModal();if(going)return;
  take=done;place.value='';folders(false);if(file)void send(file);
 };
})();
// From the list of styles the new one is chosen at once.
el('artImport').onclick=()=>importStyle(async out=>{
 if(out.kind==='training'||out.kind==='lora'&&!out.text)return keepStyle(out);
 const name=await (out.kind==='style'?takeLook(out):addTrained(out.name,out.text,out.file));
 setArt({key:'m:'+name,values:{}});artMenu.open=false;toast('已匯入並選用畫風「'+name+'」。');
});
// What goes into the file: always the words and the pictures of the look, then the LoRA files and the training that are ticked.
const openPack=(()=>{
 const dialog=el('packDialog'),list=el('packLoras'),whole=el('packTraining'),go=el('packGo'),note=el('packNote');
 let look=null,training=null,files=[],turn=0;
 const size=n=>n>=1e8?Math.round(n/1e6)+' MB':n>=1e6?(n/1e6).toFixed(1)+' MB':n?Math.ceil(n/1e3)+' KB':'';
 const ticked=()=>files.filter(x=>x.box.checked);
 function count(){
  const full=whole.checked&&training,sum=ticked().reduce((n,x)=>n+(x.bytes||0),0)+(full?training.bytes:0);
  go.disabled=!look&&!full;go.textContent='匯出'+(sum?' · 約 '+size(sum):'');note.textContent='';
 }
 whole.onchange=count;
 el('packClose').onclick=()=>dialog.close();
 el('packForm').onsubmit=async e=>{
  e.preventDefault();if(go.disabled)return;
  const mine=turn,loras=ticked().map(x=>x.row);go.disabled=true;note.className='quiet';note.textContent='準備中…';
  try{
   const r=await fetch('/api/style-pack',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({
    ...(look?{name:look.name,text:look.text,soft:!!look.soft,lora:look.lora??null,loras}:{}),training:whole.checked&&training?training.name:null})});
   const out=await r.json().catch(()=>({}));if(!r.ok)throw Error(out.error||'沒有匯出，請再試一次。');
   if(mine!==turn||!dialog.open)return;
   const link=document.createElement('a');link.href=out.url;link.download='';link.click();
   dialog.close();toast('開始下載「'+(look?.name??training.name)+'」。');
  }catch(x){if(mine===turn){count();note.className='error';note.textContent=reason(x,'請再試一次。');}}
 };
 // look: a look of one's own, or null for a training without a result. from: the training to offer, and to tick.
 return async(chosen,from='')=>{
  turn++;look=chosen;training=null;whole.checked=!!from;
  const mine=turn,learned=from?Promise.resolve():readTrained(),asked=fetch('/api/training',{cache:'no-store',signal:AbortSignal.timeout(8000)}).then(r=>r.ok?r.json():{styles:[]}).catch(()=>({styles:[]}));
  const {styles}=await asked;await learned;if(mine!==turn)return;
  files=(look?loraOffers(look):[]).map(file=>{
   const known=trainedFiles.find(x=>x.file===file),away=loraLost(file)||known?.bytes===null,had=look.loras?.find(x=>x.file===file);
   const row=had??withLora({...look,loras:[]},file,{words:known?.text}).loras[0],label=document.createElement('label'),box=document.createElement('input'),name=document.createElement('span'),more=document.createElement('small');
   box.type='checkbox';box.checked=!!had&&!away;box.disabled=away;box.onchange=count;name.textContent=loraName(file,look.name);
   more.className='quiet';more.textContent=away?'不在工作台的資料夾，帶不走':[file===look.lora?'使用中':'',size(known?.bytes)].filter(Boolean).join(' · ');
   label.className='pack-row';label.append(box,name,more);if(!away)sample(label,file,look);return {box,label,bytes:known?.bytes,row:{file,strength:row.strength,text:row.text??'',soft:!!row.soft}};
  });
  list.replaceChildren(...files.map(x=>x.label));el('packLoraBox').hidden=!files.length;
  const names=[from,madeBy(look?.lora??'')?.name,look?.name,...(look?.loras??[]).map(x=>madeBy(x.file)?.name)];
  training=names.map(n=>styles.find(s=>s.name===n&&s.pictures)).find(Boolean)??null;
  el('packTrainingRow').hidden=!training;el('packPictures').textContent=training?training.pictures+' 張 · '+size(training.bytes):'';
  el('packTitle').textContent='匯出「'+(look?.name??from)+'」';el('packAlways').hidden=!look;
  count();dialog.showModal();
 };
})();

// ---------- training a style ----------
let trainingOpen=()=>{},trainingLook=()=>{},trainingAdds=()=>false;let trainingRuns=async()=>''; // The name of the training that runs. Called while the graphics card trains, also when the window of the training is closed.
// The workbench keeps the pictures and runs the training. This page only shows its state, so it can be closed at any time.
(()=>{
 fitNames(el('trainChoice'),24);
 const dialog=el('trainDialog'),choice=el('trainChoice'),grid=el('trainGrid'),go=el('trainGo'),note=el('trainNote'),bar=el('trainBar'),stop=el('trainStop');
 const lookInput=el('trainLook'),fields=[...dialog.querySelectorAll('[data-key]')],cards=new Map();
 let now=null,version,timer=0,turn=0,read='',armed='',kept=null,told=null; // kept: pictures that came before their training had a name. told: how adding or checking went, until the person does something else.
 let sweep='';try{sweep=sessionStorage.getItem('noctq.sweep')??'';}catch{} // The style whose pictures are all being described or checked, not one of them alone.
 const setSweep=name=>{sweep=name;try{sessionStorage.setItem('noctq.sweep',name)}catch{}};
 // What is typed about a picture stays in this browser until the workbench has it. what: 'words', 'told', or 'aside' for words that wait behind the arrow. was: what the workbench had then, or was about to have. made, size: of the picture, because another one may get its name. An empty field is nothing to keep.
 const TYPED='noctq.trainTyped',typedKey=(...at)=>JSON.stringify(at),allTyped=()=>{try{const v=JSON.parse(localStorage.getItem(TYPED));return v&&typeof v==='object'?v:{};}catch{return {};}};
 const storeTyped=all=>{try{localStorage.setItem(TYPED,JSON.stringify(all));}catch{}},typedOf=(...at)=>allTyped()[typedKey(...at)];
 const keepTyped=(name,p,what,text,was,done=false)=>{if(!text.trim())return arrivedTyped(name,p.file,what);const all=allTyped();all[typedKey(name,p.file,what)]={text,was,made:p.made,size:p.size.join(),done};storeTyped(all);};
 const asideOf=(name,file)=>Object.keys(allTyped()).map(key=>JSON.parse(key)).filter(([n,f,what])=>n===name&&f===file&&what==='aside').map(at=>at[3]);
 const dropTyped=gone=>{const all=allTyped(),kept=Object.entries(all).filter(([key])=>!gone(...JSON.parse(key)));if(kept.length<Object.keys(all).length)storeTyped(Object.fromEntries(kept));};
 const arrivedTyped=(name,file,what,text)=>{if(text===undefined||typedOf(name,file,what)?.text.trim()===text)dropTyped((...at)=>typedKey(...at)===typedKey(name,file,what));}; // Not what was typed after it.
 const stillTyped=(name,file,key,what)=>{if(typedOf(name,file,key)&&(!dialog.open||choice.value!==name))toastError('「'+name+'」有'+what+'還沒送到工作台。字留在這個瀏覽器，再打開這個訓練就會送出。');};
 const adds=[],addsTo=name=>adds.find(a=>a.name===name&&!a.gone),adding=()=>addsTo(now?.name)?.says??''; // What still goes in, for every training by itself. It goes on when the window is closed.
 const address=(name,rest='')=>'/api/training/'+encodeURIComponent(name)+rest;
 const pictureAt=(file,trial=false)=>address(now.name,'/picture/'+encodeURIComponent(file))+(trial?'?of=trial':'');
 const cutAt=(p,more='')=>pictureAt(p.file)+'?of=cutout&v='+p.cut.made+more;
 async function ask(path,body){
  const r=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(60000),...(body?{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(body)}:{})});
  const out=await r.json().catch(()=>({}));if(!r.ok)throw Error(out.error||'沒有完成，請再試一次。');return out;
 }
 const say=(text,failed=false)=>{note.textContent=text;note.className=failed?'error':'quiet';};
 note.onclick=()=>note.classList.toggle('whole'); // a phone shows two lines of it
 // One after the other in each training: words that were just typed arrive before the training that needs them. Every answer is the whole state.
 // To stop waits for nothing but a start of the same training that is still on its way.
 const lines=new Map(),starts=new Map();
 function act(what,body={},name=now.name){
  const here=()=>dialog.open&&choice.value===name; // The pictures of another training may still go in.
  if(here()){turn++;told=null;}
  const before=lines.get(name),done=Promise.resolve(what==='stop'?starts.get(name):before).then(async()=>{
   try{const next=await ask(address(name,'/'+what),typeof body==='function'?body():body);if(what!=='run'&&what!=='stop')read=next.run?.text??'';if(here())show(next);return next;}
   catch(e){const why=reason(e,'請再試一次。');if(here())say(why,true);else if(!addsTo(name))toastError(why);if(shown){toastError(why);if(now)fillPic();}return null;} // The large view lies over the note.
  });
  lines.set(name,Promise.all([before,done]));if(what==='run')starts.set(name,done);return done;
 }
 async function look(name){
  clearTimeout(timer);const at=turn;
  try{const next=await ask(address(name));if(at===turn&&dialog.open&&choice.value===name){show(next);if(kept){const {files,folder}=kept;kept=null;void add(files,folder);}}}
  catch(e){if(dialog.open&&choice.value===name){el('trainWaits').hidden=true;say(reason(e,'稍後會再試。'),true);}}
  if(dialog.open&&choice.value===name){clearTimeout(timer);timer=setTimeout(()=>look(name),document.hidden?60000:now?.run?.stopping?400:now?.run?.going?2000:8000);}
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
 const askedOf=file=>{const name=now.name;noctqAsked.open(name,file,of=>address(name,'/picture/'+encodeURIComponent(of)));}; // What the models were asked about it.
 function card(p){
  const node=(tag,more={},...kids)=>{const n=Object.assign(document.createElement(tag),more);n.append(...kids);return n;};
  const file=p.file,name=now.name;let unsent=null,tries=0,saved=p.words,wordings=[...new Set([...p.older,saved])],at=wordings.indexOf(saved),sending=0,seen=p,had=[saved],aside=[],resent=''; // had: what the workbench has, or gets in a moment.
  const cut=node('img',{className:'clear',alt:''}),pair=node('button',{type:'button',className:'train-pair',title:'點一下放大',ariaLabel:'放大 '+file},node('img',{loading:'lazy',alt:file,src:pictureAt(file)}),cut);
  const shot=node('div',{className:'train-shot'},pair),away=node('button',{type:'button',className:'icon',textContent:'×',title:'移除這張圖',ariaLabel:'移除 '+file});
  const sheet=node('div',{className:'sheet deeds'}),menu=node('details',{className:'pop down train-menu'},node('summary',{className:'icon',textContent:'⋯',title:'調整這張圖',ariaLabel:'調整 '+file}),sheet);
  const words=node('textarea',{rows:8,placeholder:'留空讓模型寫。自己寫時，只寫畫面裡有什麼，不用寫畫風。',ariaLabel:file+' 的描述',value:saved});
  const about=node('small',{className:'quiet'}),long=node('small',{className:'quiet',hidden:true}),why=node('button',{type:'button',className:'tip',ariaLabel:'說明：模型這次沒有寫出定稿，所以留下第 1 份初稿，也自動修正過。',hidden:true}),weak=node('small',{className:'train-small'}),weakTip=node('button',{type:'button',className:'tip',hidden:true});
  // An answer to an earlier change still holds the words from before the last one.
  const send=(keep=false)=>{const text=saved;sending++;keepTyped(name,seen,'words',text,had);had=[...had,text];void act('words',{file,words:text,keep},name).then(out=>{sending--;unsent=out?null:{keep};if(out)arrivedTyped(name,file,'words',text);else stillTyped(name,file,'words','描述');});};
  const turnTo=step=>{at+=step;words.value=saved=wordings[at];which();send(true);};
  const back=node('button',{type:'button',className:'quiet',textContent:'‹',title:'上一版描述',ariaLabel:file+' 的上一版描述',onclick:()=>turnTo(-1)}),count=node('small',{className:'quiet'});
  const on=node('button',{type:'button',className:'quiet',textContent:'›',title:'下一版描述',ariaLabel:file+' 的下一版描述',onclick:()=>turnTo(1)}),line=node('span',{className:'train-turn',hidden:true},back,count,on);
  const which=()=>{line.hidden=wordings.length<2;back.disabled=!at;on.disabled=at===wordings.length-1;count.textContent=(at+1)+'/'+wordings.length;};which();
  const wrong=node('div',{className:'train-doubts',hidden:true}),better=node('details',{className:'train-fixes more',hidden:true},node('summary'),node('div'));
  const doing=node('button',{type:'button',className:'train-doing',title:'問模型的過程',ariaHasPopup:'dialog',hidden:true,onclick:()=>askedOf(file)},node('i',{className:'spin'}),node('span'));
  const full=node('button',{type:'button',className:'icon train-full',onclick:()=>openPic(file)});setIcon(full,'看 '+file+' 的大圖和全部的描述','M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7').title='看大圖和全部的描述';
  const row=node('div',{className:'row'},line,long,about,why,weak,weakTip,full),desk=node('div',{className:'train-desk'},words,row,wrong,better),item=node('div',{className:'train-card'},shot,away,menu,doing,desk);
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
  const rewrite=said=>{hints.delete(file);return single('describe',{hint:said}).then(out=>{if(out){arrivedTyped(name,file,'words');arrivedTyped(name,file,'told',said);}if(!out&&said&&now?.name===name&&!hints.get(file))hints.set(file,said);return out;});};
  const write=deed(()=>rewrite((hints.get(file)??seen.told).trim())),compare=deed(()=>single('check')),empty=deed(()=>void clearWords([file]));
  const recut=deed(()=>single('cut')),whole=deed(()=>flip('不去背')),kept=deed(()=>flip('考題'),'考題不拿去訓練。訓練後照它的描述畫一張，和它並排比。'),course=deed(()=>askedOf(file));
  words.onchange=()=>{saved=wordings[at]=words.value.trim();tries=0;send();};
  words.oninput=()=>{const text=words.value;if(text.trim()===seen.words&&!sending)arrivedTyped(name,file,'words');else keepTyped(name,seen,'words',text,had);};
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
  // Typed before, and the workbench does not have it. It goes there while this is the same picture with the same words, and those stay behind the arrow.
  // Otherwise the workbench keeps what it has, and what was typed waits behind the arrow.
  const left=typedOf(name,file,'words'),own=left?.text.trim();if(left&&own!==p.words){
   if(left.made===p.made&&left.was.includes(p.words)){resent=p.words?'over':'new';words.value=saved=own;send(true);}
   else{const all=allTyped();all[typedKey(name,file,'aside',own)]={text:own};storeTyped(all);arrivedTyped(name,file,'words');}
  }else if(left)arrivedTyped(name,file,'words');
  aside=asideOf(name,file);if(left||aside.length){wordings=[...new Set([...p.older,...aside,p.words].filter(w=>w&&w!==saved)),saved];at=wordings.length-1;which();}
  const deeds={picWrite:rewrite,picCheck:()=>single('check'),picClear:()=>void clearWords([file]),picRecut:()=>single('cut'),picOnly:()=>flip('不去背',!el('picOnly').checked),picExam:()=>flip('考題',el('picExam').checked),picDrop:()=>away.onclick()};
  return {item,file,pair,lend,home,deeds,resent,waits:()=>waits,aside:()=>aside.length>0,fill(p){
   if(!p.words&&!p.older.length&&(seen.words||seen.older.length))aside=[];
   const still=aside.filter(w=>w!==p.words&&!p.older.includes(w));if(still.length<aside.length){dropTyped((n,f,what,w)=>n===name&&f===file&&what==='aside'&&!still.includes(w));aside=still;}
   if(!sending)had=[p.words];
   if(seen.older.length&&!p.older.length&&!p.words)wordings=[saved],at=0,which(); // Emptied, and what stood there before too.
   seen=p;const size=narrow.matches?words.value.length:0,told=size?size.toLocaleString()+' 字':'';if(long.textContent!==told){long.textContent=told;long.hidden=!told;}
   const run=now.run,going=!!run?.going,mine=isInWork(file);if(!asking)waits=going&&['describe','cut','check'].includes(run.step)&&(run.file?!mine&&!!run.waits?.includes(file):waits);
   const exam=now.settings['考題'].includes(file),all=now.settings['不去背'].includes(file),cuts=now.settings['去背']&&!exam,busy=!!now.elsewhere||going&&!['describe','cut','check'].includes(run.step);
   // Writing the same into a hundred cards every two seconds makes the page stutter. Words that are not kept yet are looked after below.
   const said=(hints.get(file)??p.told).trim(),talked=now.asked.includes(file),next=JSON.stringify([p,mine,waits,exam,all,cuts,busy,said,aside,talked]);if(next===drawn&&p.words===saved&&!unsent)return;drawn=next;
   item.classList.toggle('doing',mine);doing.classList.toggle('waits',waits);doing.hidden=!mine&&!waits;doing.disabled=!mine&&!talked;if(waits)doing.lastChild.textContent='排隊中';
   const src=p.cut?.found?cutAt(p):'';cut.hidden=!src;
   if((cut.getAttribute('src')??'')!==src){if(src)cut.src=src;else cut.removeAttribute('src');}
   if(p.words===saved)unsent=null;else if(unsent&&!sending&&tries++<3)send(unsent.keep); // They did not arrive. The words on the screen are the ones that count.
   if(p.words!==saved&&!sending&&!unsent&&document.activeElement!==words){ // Written by the model meanwhile.
    wordings=p.words||p.older.length?[...new Set([...wordings.filter(w=>w&&!p.older.includes(w)),...p.older,p.words])]:[''];at=wordings.indexOf(p.words);words.value=saved=p.words;which();
   }
   if(p.words===saved&&wordings.length<2&&p.older.some(w=>w!==saved)){wordings=[...new Set([...p.older,saved])];at=wordings.indexOf(saved);which();}
   write(!anew(p,said)?'照提示'+(p.words?'重寫':'寫'):p.words?'重寫描述':'替這張寫描述',busy||mine||waits);compare(p.words?'檢查描述':'',busy||mine||waits);empty(p.words||p.older.length?'清空描述':'',busy||mine||waits);doubt(p.doubts.filter(([said])=>saved.includes(said)));if(p.words===saved)fix(p.fixes); // Not below older words than those it is about.
   recut(!cuts||all?'':p.cut?'重做去背':'替這張去背',busy);whole(!cuts?'':all?'這張也去背':'這張不去背');kept(exam?'拿來訓練':'留作考題');course(talked?'過程':'');
   about.textContent=[exam?'考題':cuts&&all?'不去背':'',said?'有提示':'',aside.length?'有沒送出的描述':'',origin(p)].filter(Boolean).join(' · ');why.hidden=!corrected(p);weak.textContent=p.half?'描述沒寫完':p.odd?.length?'提示和圖不同':p.cut?.found===false?'找不到主體':p.small?'偏小':'';
   weakTip.hidden=!weak.textContent;weakTip.ariaLabel=TIP+(p.half?'模型寫到一次回答的上限就停了。可以自己補完，或按 ⋯ 重寫。':p.odd?.length?'你說「'+p.odd.join('、')+'」，模型看到的不一樣。描述照你的寫了。':p.cut?.found===false?'這張會整張都學。也可以按 ⋯ 重做去背。':'短邊不到 512，學到的線條和皮膚會偏糊。有大圖請換掉。');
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
  if(await act('clear',{files},name)){dropTyped((n,f,what)=>n===name&&what!=='told'&&files.includes(f));wayBack(n>1?'已清空 '+n+' 張的描述。':'已清空這張的描述。',()=>act('clear',{files,back:true},name));}
 }
 function showPictures(){
  const keys=now.pictures.map(p=>JSON.stringify([now.name,p.file,p.size]));
  for(const [key,c] of cards)if(!keys.includes(key)){c.item.remove();cards.delete(key);if(JSON.parse(key)[0]===now.name&&!now.pictures.some(p=>p.file===c.file))dropTyped((n,f)=>n===now.name&&f===c.file);}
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
 function keepHint(file=shown?.file){
  const p=now?.pictures.find(p=>p.file===file),name=now?.name;if(!p||!hints.has(file))return;
  const text=hints.get(file).trim();if(text===p.told){arrivedTyped(name,file,'told',text);return void hints.delete(file);}
  keepTyped(name,p,'told',hints.get(file),p.told,true);
  void act('tell',{file,text}).then(out=>{if(!out)return stillTyped(name,file,'told','提示');arrivedTyped(name,file,'told',text);if(now?.name===name&&hints.get(file)?.trim()===text){hints.delete(file);if(shown)fillPic();}});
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
   b.dataset.state=state;b.dataset.count=n;b.title=brief(file);b.setAttribute('aria-label',file+{doing:'，正在處理',empty:'，還沒有描述',doubt:'，'+n+' 句可能寫錯','':''}[state]);
   if(file===shown.file)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');
  });
 }
 const stepPic=by=>{const next=shown&&order[order.indexOf(shown.file)+by];if(next)turnPic(next);};
 photo.onload=()=>{el('picState').hidden=true;photo.hidden=false;picZoom.refresh();};
 photo.onerror=()=>{if(pic.open){photo.hidden=true;el('picState').hidden=false;el('picState').textContent='無法載入圖片，檔案可能已移動。';}};
 el('picBack').onclick=()=>stepPic(-1);el('picNext').onclick=()=>stepPic(1);
 wireWipe(photo.parentElement,()=>el('picZoom').value==='fit',(x,y)=>{if(Math.abs(x)>Math.abs(y))stepPic(-wayOf(x));}); // To the right is the one before, as everywhere.
 for(const [id,on] of [['picWhole',false],['picCut',true]])el(id).onclick=()=>{cutToo=on;if(shown)fillPic();};
 hint.oninput=()=>{if(shown){hints.set(shown.file,hint.value);const p=now.pictures.find(p=>p.file===shown.file);if(p)keepTyped(now.name,p,'told',hint.value,p.told);fillPic();}};
 hint.onchange=()=>keepHint();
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
 // The question of a trial picture, and the longer words that a model made of it. Both can be cut short, and a press shows all of them.
 const sceneSays=scene=>scene.words+(scene.text&&scene.text!==scene.words?'\n補寫成：'+scene.text:'');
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
  put('trialTitle','第 '+(n+1)+' 題 · '+name);put('trialWords',(scene.file?'考題：':'')+sceneSays(scene));put('trialName',name);put('trialAt',(n+1)+' / '+scenes.length);
  el('trialStage').dataset.way=way;el('trialWays').hidden=!scene.file;for(const b of el('trialWays').children)b.setAttribute('aria-pressed',b.value===viewed.way);
  el('trialBack').disabled=!n;el('trialNext').disabled=n===scenes.length-1;
  const box=el('trialSteps'),listed=JSON.stringify(results.map(r=>r.file));
  if(box.dataset.now!==listed){
   const held=box.contains(document.activeElement)?document.activeElement.value:null;box.dataset.now=listed;
   box.replaceChildren(...results.map(r=>{const b=document.createElement('button');b.type='button';b.value=r.file??'';b.textContent=stepsOf(r);b.onclick=()=>turnTrial({row:now.results.find(x=>x.file===r.file)??r});return b;}));
   if(held!==null)[...box.children].find(b=>b.value===held)?.focus({preventScroll:true});
  }
  results.forEach((r,i)=>{const b=box.children[i],why=note(r);b.setAttribute('aria-pressed',r.file===row.file);b.classList.toggle('waits',!!why);b.setAttribute('aria-label',stepsOf(r)+(why&&'（'+why+'）'));});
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
 wireWipe(el('trialStage'),e=>e.target!==trialCut&&el('trialZoom').value==='fit',(x,y)=>{if(Math.abs(x)>Math.abs(y))stepScene(-wayOf(x));else stepResult(y<0?1:-1);});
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
 // The error of the training that made these results. It stays when the training is over.
 function showPast(){
  const points=now.curve??[],open=el('trainCurve');open.hidden=points.length<2;if(open.hidden)return;
  open.querySelector('path').setAttribute('d',curveOf(points,points.at(-1)[0]).line);open.querySelector('span').textContent='誤差 '+points[0][1].toFixed(3)+' → '+points.at(-1)[1].toFixed(3);
 }
 el('trainCurve').onclick=()=>{const points=now?.curve;if(points?.length>1)noctqCurve.open({curve:points,going:false},now.results.map(r=>r.steps).filter(Boolean),false);};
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
  showPast();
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
    said.textContent=(scene.file?'考題：左邊是你的圖。':'')+sceneSays(scene);item.append(view,unfolds(said));return item;
   }));
  }
  const row=rows.find(r=>r.file===version),missing=trialNote(now.run,now.next,row);
  el('trainScenes').querySelectorAll('.drawn').forEach((img,i)=>{
   const file=row.pictures[i],src=file?pictureAt(file,true):'',view=img.parentElement,note=file?'':missing;view.classList.toggle('waits',!file);
   if(img.nextSibling.textContent!==note)img.nextSibling.textContent=note;
   view.setAttribute('aria-label','放大：'+now.scenes[i].words+(note&&'（'+note+'）'));
   if(img.getAttribute('src')!==src){if(src)img.src=src;else img.removeAttribute('src');}
  });
  const use=el('trainUse');use.textContent=version?'用 '+row.steps+' 步這份':'選一份';use.disabled=!version;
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
  el('trainStraight').checked=straight();el('trainFix').checked=now.settings['自動修正'];el('trainPointsRow').hidden=!now.settings['自動修正']&&!several()||now.settings['描述長度']!=='rich';el('trainPhrasesRow').hidden=now.settings['描述長度']!=='rich';el('trainExtra').hidden=el('trainPointsRow').hidden&&el('trainPhrasesRow').hidden;el('trainFixNote').hidden=!now.settings['自動修正']||now.measured;el('trainUnfixed').hidden=!straight()||now.settings['自動修正']||several();
  el('trainFixRow').hidden=several();const plain=now.settings['純提示'];el('trainDraftsNote').hidden=plain?!(now.settings['寫幾份']>1):!several()||now.measured;el('trainDraftsNote').textContent=plain?'用「純 prompt」時只寫一份':'這個檢查模型沒測過，合成時可能選錯'; // Making one out of several puts them right anyway.
  drawEfforts();
  if(document.activeElement!==el('trainPoints'))el('trainPoints').value=now.points;
  again.hidden=!some.length;again.disabled=busy;again.textContent=armed==='*'?'再按一次，'+now.pictures.length+' 張都重寫'+(straight()?'，然後訓練':''):'全部重寫';
  const clear=el('trainClear');clear.hidden=!full.length;clear.disabled=busy;clear.textContent=armed==='**'?'再按一次，'+full.length+' 張的描述都清空':'全部清空';
  const none=el('trainEmpty');none.hidden=!now.pictures.length;none.disabled=busy;none.textContent=armed==='***'?'再按一次，'+now.pictures.length+' 張都移除':'全部移除';
  showHarness();
  compare.hidden=busy||!left;if(left)compare.textContent='檢查有沒有寫錯 · '+left+' 張'; // In the line at the bottom, which speaks of it.
  el('trainAll').hidden=!now.pictures.length;
  if(!bad)grid.classList.remove('doubted');const on=grid.classList.contains('doubted');
  const drop=el('trainDrop'),n=now.pictures.reduce((sum,p)=>sum+p.doubts.length,0);drop.hidden=!n;drop.disabled=busy;drop.textContent='可能寫錯的都拿掉 · '+n+' 句';
  only.hidden=!bad;only.setAttribute('aria-pressed',on);only.textContent=on?'顯示全部圖片':'只看可能寫錯的 · '+bad+' 張';
 }
 // What the model is told in every step. It can be read here, and some of the steps can be left out.
 function showHarness(){
  const pure=now.settings['純提示'],all=el('trainSent');el('trainPlain').checked=pure;all.hidden=!pure;if(all.lastChild.textContent!==now.sent)all.lastChild.textContent=now.sent;
  el('trainAsked').inert=pure;el('trainFix').disabled=pure;el('trainFixRow').title=pure?'用「純 prompt」時不會自動修正':'';el('trainDrafts').disabled=pure;
  const box=el('trainAsked'),next=JSON.stringify([now.name,now.harness]),off=now.harness.filter(s=>!s.on).length;
  el('trainOff').textContent=pure?'純 prompt':off?'略過 '+off+' 步':'';if(box.dataset.now===next)return;
  const open=new Set([...box.querySelectorAll('details[open]')].map(d=>d.dataset.key)),focus=box.contains(document.activeElement)?document.activeElement.dataset.key:'';box.dataset.now=next;
  box.replaceChildren(...now.harness.map(s=>{
   const make=(tag,more,...kids)=>{const n=Object.assign(document.createElement(tag),more);n.append(...kids);return n;};
   const tick=make('input',{type:'checkbox',className:'toggle',checked:s.on,disabled:!s.optional,ariaLabel:s.name});tick.dataset.key=s.key;tick.setAttribute('role','switch');
   tick.onchange=()=>void act('settings',()=>({'略過的指示':now.harness.filter(x=>x.key===s.key?!tick.checked:!x.on).map(x=>x.key)}));
   const text=make('details',{className:'more',open:open.has(s.key)},make('summary',{textContent:'看內容'}),make('pre',{textContent:s.text}));text.dataset.key=s.key;
   return make('div',{className:'train-step'},make('label',{className:'on-off'},make('span',{},make('span',{textContent:s.name}),...(s.optional?[]:[make('small',{className:'quiet',textContent:'一定會做'})])),tick),make('small',{className:'quiet',textContent:s.note}),text);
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
  stop.hidden=!going&&!adding();bar.hidden=!going||trains()&&dialog.dataset.tab==='run';el('trainSpin').hidden=bar.hidden;el('trainClock').hidden=bar.hidden||!run.file&&!(trains()&&held);go.hidden=going||!!adding()&&!addsTo(now.name).left;el('trainOnward').hidden=true;
  el('trainRestart').hidden=go.hidden||now.next==='open'||!el('trainRestart').textContent; // It only tells. The button works.
  showNeeds();
  first.hidden=go.hidden||now.next!=='describe'||!bare;first.textContent='先去背 · '+bare+' 張';first.disabled=!!now.elsewhere;
  const waits=going?run.waits?.length??0:0;el('trainLine').hidden=!waits;el('trainLine').textContent='排隊 '+waits+' 張';el('trainCourse').hidden=!going&&!now.asked.length;
  if(going){
   if(trains()){bar.max=1;if(held)bar.value=most;else bar.removeAttribute('value');}else if(run.total){bar.max=run.total;bar.value=run.done+portion();}else bar.removeAttribute('value');
   stopping(!!run.stopping);
   if(bar.hidden)return say('要生圖就照常送出，訓練會先讓你畫。可以關掉網頁，它會繼續。'+(canTell()?'網頁開著的話，做完會跳通知。':''));
   return say(run.text+(run.total?'，做完 '+run.done+' / '+run.total:'')+(run.step==='describe'&&run.whole&&!run.stopping&&straight()?'。寫完會接著訓練。':''));
  }
  go.textContent={open:'加入圖片',describe:(straight()?'寫描述並訓練 · ':'讓模型寫描述 · ')+empty+' 張',cut:'去背 · '+bare+' 張',train:'開始訓練 · 約 '+long(now.minutes),try:'試畫比較',pick:'重新訓練 · 約 '+long(now.minutes)}[now.next];
  const rest=now.rest,onward=el('trainOnward'),on=!!rest?.same&&!['open','describe','cut'].includes(now.next);onward.hidden=!on;onward.disabled=!!now.elsewhere;
  if(on){onward.textContent='從第 '+rest.step+' 步接著練 · 約 '+long(rest.minutes);if(now.next==='train')go.textContent='重新訓練 · 約 '+long(now.minutes);}
  go.className=on||now.next==='pick'?'text-action button':'primary';go.disabled=!!now.elsewhere&&now.next!=='open';
  const picking=dialog.dataset.tab==='pick'&&!['pick','try'].includes(now.next); // That tab has one thing to do.
  dialog.toggleAttribute('data-picking',picking);if(picking){go.hidden=onward.hidden=true;el('trainRestart').hidden=true;}
  el('trainUse').className=now.next==='pick'||picking?'primary':'button';
  if(adding()){stopping(!!addsTo(now.name).ending);return say(adding());}
  if(now.elsewhere)return say('「'+now.elsewhere+'」正在處理，做完才能開始。');
  const own=run&&run.text!==read&&(run.failed||run.tells||run.text.startsWith('已停止'));
  if(told&&!own)return say(told.text,told.failed);
  if(!own&&rest&&now.next!=='open')return say(rest.same?'上次練到第 '+rest.step+' / '+rest.steps+' 步。接著練，前面的不用重來。':'圖片、描述或設定改過了，所以不能從第 '+rest.step+' 步接著練。要重新訓練。');
  const whole=now.pictures.every(p=>p.merged&&!p.merged.waits&&!p.doubts.length); // Nothing is left to look at.
  if(picking&&!own)return say('');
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
 const enlarge=()=>{const run=now?.run;if(run?.curve?.length>1)noctqCurve.open(run,now.results.filter(r=>r.steps&&r.file?.includes('-v'+run.version+'-')).map(r=>r.steps));};
 const lookAt=step=>{looked=step;if(now?.run?.curve?.length>1)showCurve();};
 let put=null; // Where it was pressed: whoever only reads the steps does not open the large one.
 el('liveCurveOpen').onclick=enlarge;curve.onclick=e=>{if(put&&Math.hypot(e.clientX-put.x,e.clientY-put.y)<8&&e.timeStamp-put.at<500)enlarge();};
 curve.onpointerdown=curve.onpointermove=e=>{
  if(e.type==='pointerdown')put={x:e.clientX,y:e.clientY,at:e.timeStamp};
  const points=now?.run?.curve,box=curve.getBoundingClientRect();if(e.isPrimary&&points?.length>1)lookAt(points[nearestPoint(points,(e.clientX-box.left)/box.width*lastStep(now.run))][0]);
 };
 curve.onpointerleave=curve.onblur=()=>lookAt(null); // A finger that is lifted leaves as well.
 curve.onfocus=()=>{if(looked===null&&curve.matches(':focus-visible'))lookAt(now?.run?.curve?.at(-1)?.[0]??null);};
 curve.onkeydown=e=>{
  if(e.key==='Enter'||e.key===' '){e.preventDefault();return enlarge();}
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
    name.textContent=steps?steps+' 步':'沒有訓練';img.src=pictureAt(file,true);view.title=name.textContent;img.alt=name.textContent+'：'+(now.scenes[scene]?.words??'');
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
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&dialog.open&&choice.value)void look(choice.value);}); // Behind another page it hardly looks, see look().
 trainingAdds=()=>adds.length>0;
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
 // What became of the words that did not arrive the last time.
 function tellTyped(){
  const all=[...cards.values()],back=all.filter(c=>c.resent),aside=all.filter(c=>c.aside()).length;
  if(back.length||aside)told={text:(back.length?'上次沒送出的描述，已經放回 '+back.length+' 張。'+(back.some(c=>c.resent==='over')?'要拿回原本的，按 ‹。':''):'')+(aside?'有 '+aside+' 張在別處改過，所以沒有換成你上次沒送出的描述。要換就按 ‹。':'')};
 }
 function show(state){
  sift(state);now=state;
  // A hint that was typed before and did not arrive is in its field again. It goes by itself when it was finished or takes the place of nothing: a hint has no arrow.
  if(placed!==state.name)for(const p of state.pictures){
   const left=typedOf(state.name,p.file,'told');if(!left)continue;
   if(left.size!==p.size.join())arrivedTyped(state.name,p.file,'told');else{hints.set(p.file,left.text);if(left.made===p.made&&p.told===left.was&&(left.done||!p.told))keepHint(p.file);}
  }
  if(state.run?.going)watch(state.name);el('trainNew').hidden=el('trainWaits').hidden=true;el('trainPictures').hidden=false;
  const before=trains();still(()=>{showLive();showPictures();showSettings();showWriting();showResults();showKeep();});showTabs();
  const fresh=placed!==state.name;if(fresh)tellTyped();
  const turns=fresh||trains()!==before&&(before?dialog.dataset.tab==='run':!typing());placed=state.name;if(turns)turnTab(fitting());else showFoot();
  if(shown)fillPic();if(viewed)fillTrial();tick();if(!state.run?.going&&!state.elsewhere&&!adding())void seek();
  if(state.run?.going)warned='';else if(shown&&state.run?.failed&&state.run.text!==read&&state.run.text!==warned)toastError(warned=state.run.text);
 }
 function choose(name){
  for(const a of adds)a.left=true; // Whoever comes back need not wait for the rest of them.
  leavePic();pic.close();trial.close();hints.clear();clearTimeout(timer);turn++;now=told=needs=kept=null;version=undefined;read=armed='';choice.value=name;grid.classList.remove('doubted');el('trainKeep').hidden=tabs.hidden=true;el('trainKeep').open=el('trainAll').open=el('trainNeeds').open=false;placed='';
  el('trainNew').hidden=!!name;el('trainPictures').hidden=el('trainResults').hidden=el('trainLive').hidden=el('trainUse').hidden=bar.hidden=stop.hidden=go.hidden=el('trainOnward').hidden=el('trainRestart').hidden=el('trainNeeds').hidden=true;
  el('trainCheck').hidden=el('trainCourse').hidden=el('trainLine').hidden=true;
  dialog.dataset.tab='prep';el('trainWaits').hidden=!name; // What was open belongs to the training before. Which tab fits is known when this one has come.
  if(!name){const taken=[...choice.options].map(o=>o.value);el('trainNames').replaceChildren(...ownLooks.filter(x=>!taken.includes(x.name)).map(x=>new Option(x.name,x.name)));for(const c of cards.values())c.item.remove();cards.clear();say('給它一個名字，之後會出現在畫風選單。選現有的名字，練好的 LoRA 會加進那個畫風。');caret(el('trainName'));return;}
  say('');void look(name);
 }
 let listed=0; // A list that comes late must not take away what somebody has begun meanwhile.
 async function list(wanted){
  const mine=++listed,out=await ask('/api/training');if(mine!==listed)return;
  el('trainRestart').textContent=out.restart??'';
  choice.replaceChildren(...out.styles.map(s=>new Option(s.name,s.name)),new Option('＋ 新的畫風',''));
  choose(wanted??out.running??out.styles[0]?.name??'');
 }
 el('trainOpen').onclick=()=>trainingOpen();
 trainingOpen=name=>{dialog.showModal();choice.replaceChildren();el('trainName').value='';el('trainNew').hidden=true;el('trainWaits').hidden=false;list(name).catch(e=>{el('trainWaits').hidden=true;say(reason(e,'請稍後再開一次。'),true);});};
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
 // A text file with the name of a picture is its description. What is chosen while others go in stands behind them.
 function add(files,folder=false){
  if(!now)return;
  const texts=new Map(files.filter(isText).map(f=>[stem(f),f])),others=files.filter(f=>!isText(f)&&!isSystem(f)),pictures=folder?others.filter(isPicture):others;
  if(!pictures.length){if(folder)say('這個資料夾裡沒有 PNG、JPG 或 WebP 圖片。',true);return;}
  pictures.sort((a,b)=>place(a).localeCompare(place(b),undefined,{numeric:true}));
  const name=now.name;let a=addsTo(name);const first=!a;if(first)adds.push(a={name,list:[],failed:[],at:0,left:false,ending:false,cut:0,had:now.pictures.map(p=>p.file),put:0,same:0,skipped:0,says:'等一下就加入圖片'});
  for(const file of pictures)if(valid(file))a.list.push([file,texts.get(stem(file))]);else a.failed.push(file.name);
  a.skipped+=others.length-pictures.length;if(first)void putIn(a);else showFoot();
 }
 async function putIn(a){
  const here=()=>now?.name===a.name;
  for(;a.at<a.list.length&&!a.gone;a.at++){ // The list may get longer meanwhile, or end here.
   const [file,text]=a.list[a.at];a.ending=false;a.says='正在加入第 '+(a.at+1)+' / '+a.list.length+' 張';if(here())showFoot();
   const data=file.at?'':await bytes(file).catch(()=>null),next=data===null?null:await(file.at?act('copy',{path:file.at},a.name):act('picture',{file:file.name,data},a.name)),added=next?.pictures.find(p=>!a.had.includes(p.file));
   if(next)for(const b of adds)if(b.name===a.name)b.had=next.pictures.map(p=>p.file); // Also for one that was made again under this name.
   if(!next)a.failed.push(file.name);
   else if(!added)a.same++;
   else if(!a.gone){a.put++;const words=text?(await text.text().catch(()=>'')).trim():'';if(words)await act('words',{file:added.file,words},a.name);}
  }
  adds.splice(adds.indexOf(a),1);if(!a.gone)tellAdded(a,here());
 }
 // The picture that is on its way still goes in. Whatever is chosen after this goes in as well.
 function endAdding(a){a.cut+=a.list.length-a.at-1;a.list.length=a.at+1;a.ending=true;a.says='這一張加完就停止';showFoot();}
 // here: the window shows this training. Elsewhere a line says how it went.
 function tellAdded({name,put,same,failed,skipped,cut,ending},here){
  const news=[];
  if(here&&(cut||ending))news.push('加入了 '+put+' 張圖片。');
  if(cut)news.push('已停止，剩下 '+cut+' 張沒有加入。');
  if(failed.length)news.push(failed.length+' 張沒有加入：'+failed.slice(0,3).join('、')+(failed.length>3?' 等':'')+'。請選每張 '+limits.upload_mib+' MiB 以下的 PNG、JPG 或 WebP。');
  if(same)news.push(same+' 張已經有了，沒有再加一次。');
  if(skipped)news.push('跳過 '+skipped+' 個不是 PNG、JPG 或 WebP 的檔案。');
  if(!here)return void(failed.length?toastError:toast)('「'+name+'」加入了 '+put+' 張圖片。'+news.join(''));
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
 el('trainPc').onclick=()=>noctqPick(files=>add(files,true)); // The computer copies them itself, and the words beside them too.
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
 el('trainCutNow').onclick=()=>run('cut');el('trainCourse').onclick=()=>askedOf('');
 el('picLeave').onclick=()=>{const file=shown.file,run=now.run;void act('unqueue',{key:run.key,places:run.places.filter(([,f])=>f===file).map(([n])=>n)});};
 function stopping(on){
  const what=now.run?.going||!adding()?'停止訓練':'停止加入圖片';if(stop.disabled===on&&(on||stop.title===what))return;
  stop.disabled=on;stop.replaceChildren();stop.classList.toggle('inline-icon',!on);
  if(on){stop.title=stop.ariaLabel=stop.textContent='正在停止…';}
  else setIcon(stop,what,stopPath);
 }
 // It ends the work of the graphics card first. Without any, it ends the adding of pictures.
 stop.onclick=()=>{const name=now.name;if(!now.run?.going&&adding())return endAdding(addsTo(name));stopping(true);void act('stop').then(()=>{if(now?.name===name)void look(name);});};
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
 // The first press counts for this training, until the window is closed.
 const calm=()=>{if(!now||!armed)return;armed='';showKeep();};
 el('trainForget').onclick=async()=>{
  const name=now.name;if(armed!==name){armed=name;return showKeep();}
  armed='';turn++;
  try{await ask(address(name,'/forget'),{});for(const a of adds)a.gone||=a.name===name;dropTyped(n=>n===name);await list();toast('已刪除「'+name+'」的訓練資料。');}catch(e){showKeep();say(reason(e,'請再試一次。'),true);}
 };
 el('trainClose').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{if(dialog.open)return;calm();leavePic();pic.close();trial.close();el('askedDialog').close();clearTimeout(timer);turn++;now=null;for(const c of cards.values())c.item.remove();cards.clear();});
})();

(()=>{
 const dialog=el('styleDialog'),choice=el('styleChoice'),name=el('recipeName'),source=el('recipeSource');
 const fields=el('recipeFields'),note=el('recipeNote'),apply=el('recipeApply'),mode=el('recipeMode');
 const preview=el('recipePreview'),saveButton=el('recipeSave'),remove=el('recipeDelete'),soft=el('recipeSoft');
 const lora=el('recipeLora'),strength=el('recipeStrength'),place=el('recipePath'),fetchFile=el('recipeFetch'),loraFile=el('loraFile'),PATH='+',FILE='*';
 // rows: the LoRA files of the look that is open, and used: the one in use, or ''. base: the words for all of them that have none of their own.
 let rows=[],used='',base='',plainSoft=false,fetching=null;
 const row=()=>rows.find(x=>x.file===used),own=()=>row()?.text!==undefined;
 // The fields show the words of the file in use. What was typed goes back to where it belongs.
 function stow(){if(own())Object.assign(row(),{text:source.value,soft:soft.checked});else{base=source.value;plainSoft=soft.checked;}}
 function look(){stow();return {name:name.value.trim(),text:base.trim()?base:source.value,...(plainSoft?{soft:true}:{}),loras:rows.map(x=>({...x})),lora:used};}
 function open(item){rows=(item?.loras??[]).map(x=>({...x}));used=item?.lora??'';base=item?.text??'';plainSoft=!!item?.soft;showLoras();}
 function useLora(file){stow();used=file;showLoras();rebuild(true);}
 function addLora(file,from=''){
  const known=trainedFiles.find(x=>x.file===file);
  if(!name.value.trim()&&known?.name)name.value=known.name;
  open(withLora(look(),file,{words:known?.text,source:from}));rebuild(true);
 }
 function showLoras(){
  const now=row(),from=now?.source;
  source.value=now?.text??base;soft.checked=own()?!!now.soft:plainSoft;strength.value=now?.strength??1;
  el('sourceFor').textContent=own()?'用「'+loraName(used,name.value.trim())+'」時':'';
  el('loraRows').hidden=!rows.length;
  el('loraRows').replaceChildren(...[...inOrder(rows.map(x=>x.file)),''].map(file=>{
   const line=document.createElement('div'),label=document.createElement('label'),radio=document.createElement('input'),said=document.createElement('span'),title=file?loraLabel(file,name.value.trim()):'不使用';
   line.className='lora-row';radio.type='radio';radio.name='recipe-lora';radio.value=file;radio.checked=file===used;radio.onchange=()=>{useLora(file);el('loraRows').querySelector(':checked').focus();};said.textContent=title;label.append(radio,said);if(file)sample(label,file,{text:base,loras:rows});line.append(label);
   if(file){
    const away=document.createElement('button');away.type='button';away.className='icon';away.textContent='×';away.title='從這個畫風拿掉，檔案會留著';away.setAttribute('aria-label','拿掉 '+title);
    away.onclick=()=>{stow();rows=rows.filter(x=>x.file!==file);if(used===file)used='';showLoras();rebuild(true);lora.focus();};line.append(away);
   }
   return line;
  }));
  el('loraFrom').hidden=!from;el('loraFrom').textContent=from?'來源：'+from+'。'+(loraLost(used)?'本機的那一份不見了，請選「從路徑讀入…」再讀一次。':'本機有一份，來源不在也能畫。'):'';
  const asks=lora.value===PATH,rest=trainedFiles.map(x=>x.file).filter(f=>!rows.some(x=>x.file===f));
  lora.replaceChildren(new Option('＋ 加入 LoRA…',''),...inOrder(rest).map(f=>new Option(loraName(f),f)),new Option('選檔案…',FILE),new Option('從路徑讀入…',PATH));
  lora.value=asks?PATH:'';showFile();
 }
 function showFile(){
  el('strengthRow').hidden=!used;el('strengthValue').textContent=Number(strength.value).toFixed(1);el('loraPath').hidden=lora.value!==PATH;
  fetchFile.disabled=!!fetching;fetchFile.textContent=fetching?'讀入中…':'讀入';
 }
 lora.onchange=()=>{
  const file=lora.value;
  if(file===FILE){lora.value='';showFile();return loraFile.click();}
  if(file===PATH){place.value=row()?.source??'';showFile();place.focus({preventScroll:true});el('loraPath').scrollIntoView({block:'nearest'});return;}
  lora.value='';addLora(file);el('loraRows').querySelector(':checked').focus();
 };
 strength.oninput=()=>{const now=row();if(now)now.strength=Number(strength.value);showFile();refresh();};
 loraFile.onchange=async()=>{
  const [file]=loraFile.files;loraFile.value='';if(!file)return;
  notify('正在存一份到本機…');
  try{const out=await sendStyle(file,n=>notify('正在存一份到本機… '+Math.floor(n*100)+'%'));if(!dialog.open)return void await keepStyle(out);if(out.kind!=='lora')return void await arrived(out);addLora(out.file);notify('已加入「'+loraName(out.file)+'」，儲存後生效。');}
  catch(e){notify(reason(e,'請再試一次。'),true);}
 };
 fetchFile.onclick=async()=>{
  if(fetching)return;
  if(!place.value.trim()){place.focus();return;}
  const turn=fetching=Symbol();showFile();notify('正在存一份到本機。雲端硬碟的檔案要等它下載。');
  try{
   const out=await onComputer('file',place.value);
   if(turn!==fetching)return void(out.kind==='lora'||await keepStyle(out));
   lora.value='';if(out.kind!=='lora')return void await arrived(out);
   addLora(out.file,out.path);notify('已讀入「'+loraName(out.file)+'」，儲存後生效。');
  }catch(e){if(turn===fetching)notify(reason(e,'請再試一次。'),true);}
  finally{if(turn===fetching){fetching=null;showFile();}}
 };
 place.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();fetchFile.click();}};
 let entries=[],selected='preset',before='',deleteArmed='',shots=[],shotsChanged=false,cover=null,coverChanged=false,unsaved=null,done=false,outdated=false;
 const shipped=key=>key==='preset'?GAME_LOOK:looks.find(x=>'s:'+x.id===key);
 const chosen=()=>shipped(selected)??entries[Number(selected)];
 const memory=new Map(),memoryKey=()=>entries[Number(selected)]?.name??selected;
 const inputs=()=>[...fields.querySelectorAll('input')];
 const values=()=>Object.fromEntries(inputs().map(i=>[i.dataset.key,i.value]));
 const SAVED='已儲存，在「畫風」選單就能選。',notify=(text,error=false)=>{note.textContent=text;note.className=error?'error':'quiet';};
 // Nothing in the window changes while a look is on its way to its folder.
 async function storing(work){
  const at=document.activeElement;dialog.inert=true;
  try{await work();}catch(e){notify(reason(e,'請再試一次。'),true);if(e.changed){outdated=true;void readOwnLooks().catch(()=>{});}}
  finally{dialog.inert=false;at?.focus({preventScroll:true});}
 }
 const shotBox=el('recipeShots'),shotAdd=el('shotAdd'),shotFile=el('shotFile');
 // The dialog has addresses of its own for the pictures, so it can let go of them when it closes.
 function setShots(files,changed=true){
  for(const x of shots)URL.revokeObjectURL(x.url);
  shots=files.map(file=>({file,url:pictureURL(file)}));shotsChanged=changed;
  shotBox.replaceChildren(...shots.map((x,i)=>{
   const item=document.createElement('span'),img=document.createElement('img'),away=document.createElement('button');
   item.className='shot';img.src=x.url;img.alt='參考圖 '+(i+1);away.type='button';away.className='icon';away.textContent='×';away.title='移除這張參考圖';away.setAttribute('aria-label','移除參考圖 '+(i+1));
   away.onclick=()=>{setShots(shots.filter(y=>y!==x).map(y=>y.file));refresh();shotAdd.focus();};
   item.append(img,away);return item;
  }));
  shotAdd.hidden=shots.length>=LOOK_PICTURES;showCover();
 }
 // The preview: its own picture, or the first style picture while there is none.
 const coverPick=el('coverPick'),coverFile=el('coverFile');let coverURL='';
 function showCover(){
  URL.revokeObjectURL(coverURL);coverURL=pictureURL(cover);
  const src=coverURL||shots[0]?.url,img=document.createElement('img');img.alt='';img.src=src??'';
  coverPick.replaceChildren(src?img:'＋');el('coverNow').hidden=!studio?.picture();
 }
 function setCover(file,changed=true){cover=file;coverChanged=changed;showCover();}
 async function takeCover(source){try{setCover(await smallPicture(await source));notify('預覽圖已換，儲存後生效。');}catch{notify('無法讀取這張圖。',true);}}
 coverPick.onclick=()=>coverFile.click();
 coverFile.onchange=()=>{const [file]=coverFile.files;coverFile.value='';if(!file)return;if(valid(file))void takeCover(createImageBitmap(file));else notify('請選 20 MiB 以下的 PNG、JPG 或 WebP。',true);};
 el('coverNow').onclick=()=>{const picture=studio.picture();if(picture)void takeCover(picture);};
 function addShots(files){
  const good=files.filter(valid);
  if(good.length<files.length)notify('請選每張 20 MiB 以下的 PNG、JPG 或 WebP。',true);
  else if(shots.length+good.length>LOOK_PICTURES)notify('一個畫風最多附 '+LOOK_PICTURES+' 張參考圖，多的沒有加入。',true);else notify('');
  if(!good.length)return;
  setShots([...shots.map(x=>x.file),...good].slice(0,LOOK_PICTURES));el('recipeEdit').open=true;
  if(!source.value.trim()){source.value='和參考圖相同的畫法：線條、上色方式、皮膚與材質的光澤、陰影和色調都一致。';source.dispatchEvent(new Event('input',{bubbles:true}));}
  refresh();
 }
 shotAdd.onclick=()=>shotFile.click();
 shotFile.onchange=()=>{addShots([...shotFile.files]);shotFile.value='';};
 dialog.addEventListener('paste',e=>{const files=[...e.clipboardData?.files??[]];if(files.length){e.preventDefault();addShots(files);}});
 dialog.addEventListener('drop',e=>{const files=[...e.dataTransfer?.files??[]];if(files.length){e.preventDefault();addShots(files);}});
 const brief=el('recipeBrief'),fill=el('recipeFill'),feedback=el('recipeFillStatus');
 let pending=null,revision=0;
 const report=text=>{feedback.textContent=text;feedback.hidden=!text};
 const blanks=()=>inputs().filter(x=>!x.value.trim());
 function updateFill(){
  const empty=blanks().length;
  el('recipeAssist').hidden=!styleFillAvailable||!inputs().length;
  fill.disabled=!styleFillAvailable||!!pending||!empty||!brief.value.trim();
  fill.textContent=pending?'補寫中…':empty?'補空欄 · '+empty:'已填好';
 }
 function change(){
  revision++;updateFill();
  if(!pending)report('');
 }
 dialog.addEventListener('style-capability',updateFill);
 brief.oninput=change;
 fields.addEventListener('input',change);
 fill.onclick=async()=>{
  if(!styleFillAvailable||pending||!brief.value.trim()||!blanks().length)return;
  if(occupied()||data.analyzing||sending||reading||assisting||candidates){report('請等目前任務結束後再補寫。');return}
  const version=revision,target=blanks(),request=Symbol();
  pending=request;updateFill();report('正在補空欄，已填的內容會保留。');
  const payload=withHelper({brief:brief.value.trim(),template:source.value,values:values()});
  try{
   const response=await fetch('/api/style-preview',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},
    body:JSON.stringify(payload),signal:patience(110000)});
   if(!dialog.open||request!==pending)return;
   if(response.status===404)throw Error('這個工作台尚未啟用風格補寫。');
   const out=await response.json();
   if(!response.ok)throw Error(out.error||'補寫未完成。');
   if(request!==pending||!dialog.open)return;
   if(version!==revision||prompt.value!==before){report('內容已變更，已略過舊回覆。');return}
   const additions=out.values;
   if(!additions||Object.keys(additions).length!==target.length||!target.every(input=>
    Object.hasOwn(additions,input.dataset.key)&&typeof additions[input.dataset.key]==='string'&&additions[input.dataset.key].trim()&&!input.value.trim()))
    throw Error('回覆不完整，保留原欄位。');
   const complete=styleTemplates.render(source.value.trim(),{...values(),...additions});
   const full=mode.value==='append'&&before.trim()?before.trim()+'\n\n'+complete:complete;
   if((intent==='style'&&adoptedStyle?composePrompt(full,intent,adoptedStyle):full).length>limits.prompt)
    throw Error('補寫後超過 '+limits.prompt.toLocaleString()+' 字，請縮短短句或範本。');
   for(const input of target)input.value=additions[input.dataset.key];
   refresh();report('已補 '+target.length+' 欄，可修改後再套用。');
  }catch(e){
   if(dialog.open&&request===pending)report(e.name==='TimeoutError'?'補寫逾時，已保留原欄位。':e.message);
  }finally{
   if(request===pending){pending=null;updateFill()}
   void poll();
  }
 };
 setIcon(remove,'刪除這個範本','M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5');
 // Whether it would be used as it was saved, in every field. Otherwise it is only for this time, and the window says so beside the button.
 // Another tab may have changed or deleted the look since this window opened, so it is the look of now that counts.
 function asSaved(){
  const entry=shipped(selected)??ownNamed(chosen()?.name),now=styleTemplates.drawn(look()),known=entry&&(!used||entry.loras?.some(x=>x.file===used))&&styleTemplates.drawn(entry,used);
  return !!known&&known.text===now.text&&sameWays(known,now)&&!shotsChanged;
 }
 function refresh(){
  const user=entries[Number(selected)];
  remove.hidden=!user;
  saveButton.textContent=user&&name.value.trim()===user.name?'更新範本':'另存範本';
  saveButton.disabled=!source.value.trim()||!name.value.trim()||[GAME_LOOK,...looks].some(x=>x.name===name.value.trim());
  const field=mode.value==='field',once=field&&!!source.value.trim()&&!asSaved()?(user?'改過的內容':'這個畫風')+'還沒儲存，按「用這個畫風」只會用這一次。要留下來，先'+(name.value.trim()?'':'在「名稱與內容」填名稱，再')+'按「'+saveButton.textContent+'」。':'';apply.textContent=field?'用這個畫風':'放進提示詞';
  if(el('recipeUnsaved').textContent!==once)el('recipeUnsaved').textContent=once;el('recipeUnsaved').hidden=!once;if(once&&note.textContent===SAVED)notify('');
  el('shotHelp').textContent=shots.length&&!field?'參考圖只在「當成畫風」時附上。':'';
  let result='';
  try{
   if(!source.value.trim())throw Error('請先寫畫風的內容。');
   const text=styleTemplates.render(source.value.trim(),values());
   result=mode.value==='append'&&before.trim()?before.trim()+'\n\n'+text:text;
   const final=intent==='style'&&adoptedStyle?composePrompt(result,intent,adoptedStyle):result;
   if(final.length+(field?before.length:0)>limits.prompt)throw Error('套用後超過 '+limits.prompt.toLocaleString()+' 字，請縮短文字。');
   el('recipeCount').textContent=final.length.toLocaleString()+' 字';
   preview.textContent=final;lacks('');apply.disabled=el('recipeReview').hidden=false;
   return result;
  }catch(e){
   el('recipeCount').textContent=preview.textContent='';const empty=source.value.trim()?inputs().filter(x=>!x.value.trim()).map(x=>x.dataset.key):[];lacks(empty.length?'還缺 '+empty.length+' 項：'+empty.slice(0,3).join('、')+(empty.length>3?'…':''):e.message);apply.disabled=el('recipeReview').hidden=true;return null;
  }
 }
 // What is still needed stands beside the button that waits for it. A press leads there.
 function lacks(text){el('recipeNext').textContent=text;el('recipeMissing').hidden=!text;}
 el('recipeNext').onclick=()=>{
  const empty=source.value.trim()?inputs().find(x=>!x.value.trim()):null;if(!empty)el('recipeEdit').open=true;
  const at=empty??source;at.scrollIntoView({block:'center'});at.focus({preventScroll:true});
 };
 const form=noctqForm.wire({dialog,source,whose:()=>own()?used:'',used:()=>used,trained:()=>trainedFiles.find(x=>x.file===used)?.text??'',pictures:()=>shots.length>0,values,
  refill(filled){for(const input of inputs())if(!input.value&&filled[input.dataset.key])input.value=filled[input.dataset.key];refresh();updateFill();},put(text){source.value=text;stow();rebuild(true);}});
 function rebuild(keep){
  revision++;report("");
  const savedValues=keep?values():Object.create(null);
  fields.replaceChildren();
  for(const key of styleTemplates.fields(source.value)){
   const label=document.createElement('label'),input=styleField(key,Object.hasOwn(savedValues,key)?savedValues[key]:'');
   label.textContent=key;
   label.append(input);fields.append(label);
  }
  el('recipeClear').hidden=!fields.childElementCount;if(!fields.childElementCount)fields.textContent='沒有要填的欄位，可以直接用。';
  refresh();updateFill();form.sync();
 }
 fitNames(choice);
 function fillChoices(key){
  choice.replaceChildren(new Option('＋ 新增畫風','new'));
  entries.forEach((v,i)=>choice.add(new Option(v.name,String(i))));
  for(const [key,v] of [['preset',GAME_LOOK],...looks.map(x=>['s:'+x.id,x])])choice.add(new Option('內建 · '+v.name,key));
  selected=choice.value=key;choice.dispatchEvent(new Event('filled'));
 }
 function choose(key){
  form.end();selected=choice.value=key;
  const entry=chosen();
  dialog.querySelector('[for=styleChoice]').textContent=entry&&!shipped(key)?'要編輯的畫風':'從哪個畫風開始';
  el('recipeEdit').open=key==='new'||!shipped(key)&&(!!entry?.loras||!styleTemplates.fields(entry?.text??'').length);
  name.value=shipped(key)?'':entry?.name||'';fetching=null;lora.value='';open(entry);el('styleExport').hidden=!entry||!!shipped(key);
  cover=entry?.cover??null;coverChanged=false;
  setShots(entry?.pictures??[],false);
  name.placeholder=shipped(key)?'輸入名稱，另存自己的版本':'例如 雨夜街景';
  notify('');
  rebuild(false);
  const old=memory.get(memoryKey());
  if(old){for(const input of inputs())if(old[input.dataset.key])input.value=old[input.dataset.key];refresh();updateFill();}
  deleteArmed='';
  if(unsaved?.key===memoryKey()){ // It goes on from the version that it began with. What another tab saved since then is not written over.
   const left=unsaved;unsaved=null;if(entry&&!shipped(key)&&left.version!==entry.version)entries[Number(key)]={...entry,version:left.version};bringBack(left);
  }
  dialog.querySelector('.style-editor').scrollTop=0;
 }
 // 新增 starts with an empty look, or with the shipped one that is chosen. editLook() opens the one that it is told: one's own to change it, a shipped one to begin with it.
 let editing='';
 editLook=key=>{editing=key;el('styleOpen').click();if(!ownNamed(key.slice(2))){el('recipeEdit').open=true;caret(name);}};
 el('styleOpen').onclick=()=>{
  const change=editing,from=change||art.key;editing='';examples.open=false;before=prompt.value;brief.value=before.length<=500?before:'';
  for(const o of mode.options)o.hidden=o.disabled=o.value==='field'?!artAllowed():o.value==='append'&&!before.trim();
  mode.value=artAllowed()?'field':before.trim()?'append':'replace';
  entries=[...ownLooks];aside.clear();notify('');
  const mine=change?entries.findIndex(x=>'m:'+x.name===change):-1,key=mine>=0?String(mine):shipped(from)?from:from==='m:'+GAME_LOOK.name?'preset':'new';
  fillChoices(key);if(from===art.key&&artEntry()&&artKeys().length)memory.set(memoryKey(),{...art.values});choose(key);
  if(mine>=0){el('recipeEdit').open=true;if(from===art.key&&art.lora!==undefined)useLora(art.lora);}
  dialog.showModal();dialog.scrollTop=0;void readTrained().then(()=>{if(dialog.open){stow();showLoras();}});
 };
 // While the window is open, each style keeps its versions, as it keeps what was typed into it.
 const aside=new Map();
 choice.onchange=()=>{const key=choice.value;aside.set(memoryKey(),form.keep());choose(key);form.bring(aside.get(memoryKey()));};
 source.oninput=()=>{stow();rebuild(true);};fields.oninput=name.oninput=mode.onchange=soft.onchange=refresh;
 // A style from a file is opened here, so the person sees what came.
 async function arrived(out){
  if(!dialog.open)return keepStyle(out);
  if(out.kind==='training')return notify('已匯入「'+out.name+'」，在「訓練」裡。');
  if(out.kind==='lora'&&!out.text){addLora(out.file,out.path);return notify('已加入「'+loraName(out.file)+'」，儲存後生效。');}
  const title=await (out.kind==='style'?takeLook(out):addTrained(out.name,out.text,out.file));
  entries=[...ownLooks];fillChoices(String(entries.findIndex(x=>x.name===title)));choose(selected);renderArt();
  notify('已匯入「'+title+'」'+(out.training?'和訓練用的圖片':'')+'。');
 }
 el('styleImport').onclick=()=>importStyle(arrived);
 el('styleExport').onclick=()=>{const entry=entries[Number(selected)];if(entry)void openPack(entry);};
 saveButton.onclick=()=>void storing(async()=>{
  const item=styleTemplates.clean(look()),i=Number(selected),was=entries[i]?.name===item.name?entries[i]:null;
  if(!was&&entries.some(x=>x.name===item.name))throw Error('範本名稱不可重複：'+item.name);
  if(!was||shotsChanged)item.pictures=await Promise.all(shots.map(x=>bytes(x.file)));
  if(cover&&(!was||coverChanged))item.cover=await bytes(cover);
  const kept=await saveLook(item,was);
  if(was)entries[i]=kept;else entries.push(kept);
  shotsChanged=coverChanged=false;fillChoices(String(entries.indexOf(kept)));refresh();form.clear();el('styleExport').hidden=false;
  if(art.key==='m:'+item.name&&art.lora!==undefined)setArt({key:art.key,values:art.values});
  if(dialog.open)notify(SAVED);
 });
 el('recipeClear').onclick=()=>{memory.delete(memoryKey());form.forget();for(const input of inputs())input.value='';fields.dispatchEvent(new Event('input',{bubbles:true}));};
 remove.onclick=()=>{
  const entry=entries[Number(selected)];if(!entry)return;
  if(deleteArmed!==entry.name){deleteArmed=entry.name;notify('再按一次就會刪除「'+deleteArmed+'」。',true);return;}
  void storing(async()=>{
   await deleteLook(entry);if(art.key&&!artEntry())setArt(NO_ART);
   entries=entries.filter(x=>x!==entry);fillChoices('preset');choose('preset');notify('已刪除。');
  });
 };
 el('styleClose').onclick=()=>dialog.close();
 // Whatever way it closes: what was changed and neither saved nor used comes back the next time the same style is opened.
 // After another tab saved the same one, the window was asked to be opened anew, and then shows what that tab saved.
 const changed=()=>name.value.trim()!==(shipped(selected)?'':chosen()?.name??'')||coverChanged||shotsChanged||!!source.value.trim()&&!asSaved()||!!form.keep();
 function bringBack({item,filled,files,newFiles,face,newFace,form:versions}){
  open(item);name.value=item.name;setShots(files,newFiles);setCover(face,newFace);rebuild(false);for(const input of inputs())input.value=filled[input.dataset.key]??'';
  refresh();updateFill();form.bring(versions);el('recipeEdit').open=true;notify('草稿帶回來了。');
 }
 dialog.onclose=()=>{
  if(!done&&!outdated&&changed())unsaved={key:memoryKey(),version:chosen()?.version,item:look(),filled:values(),files:shots.map(x=>x.file),newFiles:shotsChanged,face:cover,newFace:coverChanged,form:form.keep()};
  el('artDraft').hidden=!unsaved;form.end();
  done=outdated=false;memory.set(memoryKey(),values());pending=fetching=null;revision++;brief.value='';fields.replaceChildren();cover=null;coverChanged=false;setShots([],false);name.value='';open(null);preview.textContent='';before='';};
 apply.onclick=()=>{
  const result=refresh();if(result===null)return;
  if(mode.value==='field'){
   const entry=chosen(),same=asSaved();
   setArt(same?{key:shipped(selected)&&selected!=='preset'?selected:'m:'+entry.name,values:values(),...(used!==(entry.lora??'')?{lora:used}:{})}:{key:'once',values:{},once:{name:name.value.trim()||'自訂畫風',...styleTemplates.drawn(look()),text:result,...(shots.length?{pictures:shots.map(x=>x.file)}:{})}});
   done=true;const made={item:look(),was:shipped(selected)?null:entry??null,filled:values(),files:shots.map(x=>x.file),newFiles:shotsChanged,cover,newCover:coverChanged,worn:art,form:form.keep()};
   dialog.close();scrollCompose();const said='已選畫風「'+artNow().name+'」';
   if(same)toast(said+'，尚未送出。');else toast(said+'。只用這一次，還沒存。',()=>void keepMade(made),'存起來');return;
  }
  if(prompt.value!==before){notify('原稿已變更，請關閉後重新預覽。',true);return;}
  if(result!==before)originalPrompt={before,applied:result};
  written={text:result}; // the fields were read here, and the look in the text stays as it is
  prompt.value=result;prompt.dispatchEvent(new Event('input',{bubbles:true}));
  done=true;dialog.close();scrollCompose();toast('已放進提示詞，尚未送出。');
 };
 // A look that was used without being saved. It is saved as the window would have done it, and what is chosen for the next picture is then the saved one.
 async function keepMade({item,was,filled,files,newFiles,cover:face,newCover,worn,form:versions}){
  const ours=[GAME_LOOK,...looks].some(x=>x.name===item.name),update=!!item.name&&was?.name===item.name;
  if(!item.name||ours||!update&&ownNamed(item.name)){ // It needs a name of its own, so the window opens again with everything in it.
   el('styleOpen').click();choose('new');open(item);name.value=item.name;setShots(files);setCover(face,!!face);rebuild(false);
   for(const input of inputs())input.value=filled[input.dataset.key]??'';refresh();updateFill();form.bring(versions);caret(name);
   return notify(!item.name?'取個名稱，按「另存範本」。':ours?'這是內建畫風的名稱，請換一個。':'已經有同名的畫風，請換一個名稱。');
  }
  try{
   const look=styleTemplates.clean(item);
   if(!update||newFiles)look.pictures=await Promise.all(files.map(bytes));
   if(face&&(!update||newCover))look.cover=await bytes(face);
   await saveLook(look,update?was:null);
  }catch(e){if(e.changed)void readOwnLooks().catch(()=>{});return toastError('畫風「'+item.name+'」沒有存起來。'+reason(e,'請再試一次。'));}
  if(art===worn)setArt({key:'m:'+item.name,values:filled});else renderArt();toast('已儲存畫風「'+item.name+'」。');
 }
 el('keepStyle').onclick=()=>{
  el('styleOpen').click();choice.value='new';choice.dispatchEvent(new Event('change'));
  source.value=adoptedStyle;source.dispatchEvent(new Event('input',{bubbles:true}));caret(name);notify('取個名稱，按「另存範本」。');
 };
})();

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
 const reading=make('details','v154-reading more');reading.append(make('summary',null,'閱讀設定'));
 const readingRow=make('div','v154-reading-row');
 function range(label,min,max,step,value){const l=make('label');l.textContent=label;const x=document.createElement('input');x.type='range';x.min=min;x.max=max;x.step=step;x.value=value;const o=make('output');l.append(x,o);readingRow.append(l);return {x,o};}
 const font=range('字級',16,28,1,18),line=range('行距',1.3,2.2,0.1,1.6);
 reading.append(readingRow);report.querySelector('.answer-head').after(reading);
 try{const v=JSON.parse(localStorage.getItem('noctq-reading-v154')||'null');if(v&&Number.isFinite(v.font)&&v.font>=16&&v.font<=28&&Number.isFinite(v.line)&&v.line>=1.3&&v.line<=2.2){font.x.value=v.font;line.x.value=v.line;}}catch{}
 function applyReading(){const f=Number(font.x.value),h=Number(line.x.value);zh.style.fontSize=f+'px';en.style.fontSize=(f-1)+'px';zh.style.lineHeight=en.style.lineHeight=String(h);font.o.value=f+'px';line.o.value=h.toFixed(1);try{localStorage.setItem('noctq-reading-v154',JSON.stringify({font:f,line:h}));}catch{}}
 font.x.addEventListener('input',applyReading);line.x.addEventListener('input',applyReading);applyReading();

 function readSize(w,h){
  const side=editSide(presets[preset.value],w,h,slots[1]?'original':'');
  return side?' → 約 '+encodedSize(w,h,side).join(' × '):'';
 }
 function updateSize(){
  const [w,h]=baseSize(),has=!usesText()&&w>0&&h>0&&!slots[0]?.waits,locked=!!regionFile&&intent==='edit';
  const own=usesText()&&ownNow(),drawn=own&&ownRender(presets[preset.value],own),typed=!!drawn&&backdropNow()!=='tile'&&String(own)!==String(drawn);
  const dims=!usesText()?null:backdropNow()==='tile'?drawn??presets[preset.value]?.render?.[aspectNow()]??textSize():textSize(),grown=has&&extendTo()?extendSize(presets[preset.value],w,h,extendTo()):null;
  const ratio=usesText()?dims[0]/dims[1]:16/9,mark=el('ratioMark').style;
  mark.width=Math.round(ratio>=1?14:14*ratio)+'px';mark.height=Math.round(ratio>=1?14/ratio:14)+'px';
  const said=locked?(has?'維持原圖 '+w+' × '+h:'維持原圖尺寸'):usesText()&&isOwn(aspectNow())&&!own?ownRange():typed?'先畫 '+drawn.join(' × ')+(own[0]*own[1]>drawn[0]*drawn[1]*1.02?'，再放大成 '+own.join(' × ')+'，細節不會變多':'，存成 '+own.join(' × ')):dims?dims.join(' × '):grown?w+' × '+h+' → 延伸到 '+grown.join(' × '):has?(after=>(after?'':'原圖 ')+w+' × '+h+after)(readSize(w,h)):'';
  if(el('sizenote').textContent!==said){el('sizenote').textContent=said;el('sizenote').classList.toggle('long',said.length>13);}taskSteps.changed();
 }
 window.noctqSizeChanged=updateSize;size.addEventListener('change',updateSize);el('thumb1').addEventListener('load',updateSize);
 new MutationObserver(updateSize).observe(el('regionStatus'),{childList:true,characterData:true,subtree:true});

 const roles=make('div','v154-roles');roles.hidden=true;const roleLabel=make('label',null,'參考圖用途');const role=document.createElement('select');role.setAttribute('aria-label','參考圖用途');
 for(const [value,label] of [['','由提示詞決定'],['color','色彩'],['material','材質'],['composition','構圖'],['pose','姿勢'],['person','人物'],['art','畫風']])role.add(new Option(label,value));roleLabel.append(role);window.noctqRole=role;
 const roleDetails=make('details','v154-role-preview more');roleDetails.append(make('summary',null,'查看送出文字與圖序'));const roleText=make('pre');roleDetails.append(roleText);roles.append(roleLabel,roleDetails);el('refGrid').after(roles);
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
 const parts=make('details','parts155 more'),summary=make('summary',null,'分段選取英文');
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
 // The first one looks before the window shows the other style, the second one after it. For a press of the person a microtask runs between the listeners, which is too early.
 choice.addEventListener('change',()=>{const old=lastChoice;if(old)drafts.set(old,{name:name.value,source:source.value,values:[...fields.querySelectorAll('input')].map(x=>[x.dataset.key,x.value])});lastChoice=choice.value;},true);
 choice.addEventListener('change',()=>{const d=drafts.get(choice.value);if(d){name.value=d.name;source.value=d.source;source.dispatchEvent(new Event('input',{bubbles:true}));for(const [k,v] of d.values){const input=[...fields.querySelectorAll('input')].find(x=>x.dataset.key===k);if(input)input.value=v;}fields.dispatchEvent(new Event('input',{bubbles:true}));}updateFav();});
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
})();

;
// One sheet for a request or a family. The strip follows the last request, independently of the sheet.
(() => {
 'use strict';
 const idOk=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id);
 let dismissed=null,batch=null,series=null,versionRoot=null,versionId=null,looked='',versionPlace='',loading=null,lost=false; // looked: the picture that is marked, '' for the photo that everything began with. lost: the older ones did not come.
 let lastKey='',opener=null,selected=new Set(),lastPick=null,cards=new Map();
 const bar=document.createElement('section');bar.className='batch-strip';bar.hidden=true;bar.setAttribute('aria-label','批次候選');
 const barText=document.createElement('span');barText.setAttribute('role','status');
 const open=btn('挑選',()=>openBatch(batch,open,null,true),'text-action');open.title='一次選幾張';
 const dismiss=btn('×',()=>{dismissed=batch?.id;sync();},'icon');dismiss.ariaLabel=dismiss.title='收起批次列';
 const only=btn('只留這張',()=>retain(studio.current()),'text-action');only.title='其他張移到垃圾桶';
 const others=here=>{
  const view=series?.ids.includes(here)?series:batch;
  if(!view||data.batch||!view.ids.includes(here)||!find(here)?.result)return [];
  const place=placeOf(find(here));
  return view.ids.filter(id=>id!==here&&pickable(id)&&!starred(id)&&placeOf(find(id))===place);
 };
 const retain=here=>{const rest=others(here);if(rest.length)void archiveNow(rest,true);};
 bar.append(barText,open,only,dismiss);el('stage').append(bar);
 // ---- the window of a group. Its parts stand in the dialog, or on a wide page at the left of the large picture (the rail). They are the same nodes.
 const dialog=document.createElement('dialog');dialog.className='batch-dialog';dialog.setAttribute('aria-labelledby','batchSheetTitle');
 const SIGNS={compare:'M12 4v16M4 6h5v12H4zM15 6h5v12h-5z',all:'M4 12.500l4 4L16.500 8M11 16l.5.5L20 8',more:'M5.500 12h.01M12 12h.01M18.500 12h.01',folder:'M4 6h5l2 2.500h9V18.500H4zM12 11v5M9.500 13.500h5',trash:'M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5',star:STAR,stars:STAR,whole:'M5.500 12h.01M12 12h.01M18.500 12h.01',download:'M12 3v12m-5-5 5 5 5-5M5 16v4h14v-4',talk:'M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-7l-5 4v-4H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',diagnose:'M3 12h4l2.500-6 5 12 2.500-6h4',pick:'M4 12.500l2.500 2.500L11 10M4 5.500 6.500 8 11 3M14 6.500h6M14 13.500h6M4 20h16',keep:'M4 12l5 5L20 6'};
 const part=(tag,cls)=>{const e=document.createElement(tag);e.className=cls;return e;};
 const sign=(key,label,go)=>{const b=setIcon(btn('',go,'icon'),label,SIGNS[key]);b.dataset.batchFocus=key;return b;};
 const sheet=part('div','batch-sheet'),head=part('div','batch-dialog-head'),title=document.createElement('h2'),note=part('p','quiet');
 const close=setIcon(btn('',()=>shut(),'icon batch-close'),'返回','M20 12H4m7-7-7 7 7 7');title.id='batchSheetTitle';note.setAttribute('role','status');
 const stars=sign('stars','只看收藏的',()=>{gold=!gold;lastKey='';render();list().scrollTop=0;});const starCount=document.createElement('span');
 const choose=sign('pick','選取',()=>choosing?endChoosing():beginChoosing()),more=sign('whole','對這組圖',()=>noctqDesk.menu(more,'對這組圖',wholeMenu()));more.setAttribute('aria-haspopup','menu');
 const asks=unfolds(part('p','batch-asks')),same=part('div','batch-same'),told=part('div','batch-told'),sameWords=unfolds(part('p','quiet')),views=part('div','switch batch-views'),asSteps=btn('步驟',()=>turnTo('steps'),''),asPictures=btn('圖片',()=>turnTo('pictures'),'');
 views.setAttribute('role','group');views.setAttribute('aria-label','怎麼看這組圖');views.append(asSteps,asPictures);told.append(note,sameWords);same.append(told,views);
 const places=part('div','switch batch-places');places.setAttribute('role','group');places.setAttribute('aria-label','這組放在哪裡');places.hidden=true;
 const steps=part('div','batch-steps'),grid=part('div','batch-grid');steps.setAttribute('role','group');steps.setAttribute('aria-label','這組圖的每一步，新的在前');
 const line=part('div','batch-line'),count=document.createElement('b'),tools=part('div','batch-actions');line.setAttribute('role','group');line.setAttribute('aria-label','選好的圖');count.setAttribute('role','status');line.append(count,tools);
 stars.append(starCount);head.append(close,title,stars,choose,more);sheet.append(head,asks,same,places,steps,grid,line);dialog.append(sheet);document.body.append(dialog);
 const rail=part('aside','preview-rail');rail.setAttribute('aria-label','這組圖');rail.hidden=true;imagePreview.prepend(rail);
 // view: steps or pictures. gold: only those with a star. railed: the parts stand beside the large picture.
 let triedFor=0,view='steps',gold=false,choosing=false,railed=false,touched=false,single=false,begun=null,owns=new Map(); // begun: the picture where choosing took the place of the steps. owns: what each picture has of its own.
 const wide=noctqVersions.wide,isOpen=()=>dialog.open||railed,list=()=>view==='steps'?steps:grid;
 const jobs=()=>data.jobs??[],find=id=>jobs().find(j=>j.id===id),starred=id=>!!find(id)?.starred;
 function available(j){return !!j&&idOk(j.id)&&j.status==='done'&&!j.archived_at&&!j.missing&&j.result?.url==='/image/'+j.id}
 const pickable=id=>{const j=find(id);return !!j&&eligible(j)&&!j.archived_at};
 function sourceLabel(j){
  if(!j?.reference_url)return '沒有底圖';
  if(j.reference_url!=='/reference/'+j.id)return '底圖來源無法確認';
  const parent=j.options?.previous;
  return idOk(parent)?'來源：歷史成品 '+parent.slice(0,8)+' · 使用此任務保留的底圖副本':'來源：此任務保留的底圖副本';
 }
 function sourceLine(j,container){
  let node=container.querySelector('.batch-source-line');
  if(!j?.reference_url||j.archived_at){node?.remove();return}
  if(!node){node=document.createElement('div');node.className='batch-source-line';container.append(node)}
  node.replaceChildren();
  const label=document.createElement('span');label.className='quiet';label.textContent=sourceLabel(j);node.append(label);
  if(groupAll(familyOf(j),placeOf(j))<2){
   const link=btn('看整組',()=>{
    const trigger=previewTrigger;detailsSheet.close();imagePreview.close();openVersions(j.id,trigger);
   });node.append(link);
  }
 }
 // A request keeps its own IDs even when a new one starts. Only its own updates fill future slots.
 // The pictures of a group stand from the first to the last, as those of one sentence do everywhere.
 const idsAt=place=>[...new Set(familyIds(jobs().filter(j=>placeOf(j)===place).sort(newerFirst),versionRoot))];
 const live=()=>series&&series.id===data.batch?.id;
 function everyId(){
  if(!series)return idsAt(versionPlace);
  return series.ids.filter(id=>{const j=find(id);return j&&!j.archived_at&&placeOf(j)===versionPlace;});
 }
 const currentIds=()=>gold?everyId().filter(starred):everyId();
 // The local list changes before the server acknowledges a deletion.
 const short=()=>!!loading||lost&&lacks(versionRoot),sizeOfGroup=ids=>short()?Math.max(groupAt(versionRoot,versionPlace),ids.length):ids.length;
 const position=id=>{
  if(!isOpen())return null;
  if(!series){const ids=everyId(),size=sizeOfGroup(ids);return size>1&&ids.includes(id)?[numberIn(id,ids),size]:null;}
  const at=series.ids.indexOf(id);return at<0?null:[at+1,live()?series.total:series.ids.length];
 };
 // Which one it is: of its request, or of its group, where the oldest is the first.
 const numberIn=(id,ids)=>series?series.ids.indexOf(id)+1:sizeOfGroup(ids)-ids.length+ids.indexOf(id)+1;
 const nameOf=(id,ids=everyId())=>'第 '+numberIn(id,ids)+' 張';
 // ---- the steps
 // The oldest change of a photo that somebody added. Only when all of the group is here.
 const ownBase=ids=>series||gold||short()?null:ids.map(find).find(j=>j?.reference_url&&!j.options?.previous)??null;
 function stepsNow(){
  const all=everyId(),numbers=new Map(all.map(id=>[id,numberIn(id,all)])),at=new Map([...data.trash??[],...jobs()].map(j=>[j.id,j]));
  const fromOf=j=>noctqChange.fromOf(j,{find:id=>at.get(id),nth:job=>numbers.get(job.id)??0});
  const every=noctqChange.stepsIn([...all].reverse().map(id=>({j:at.get(id),n:numbers.get(id)})),{says:saysOf,fromOf,why:noctqVersions.whyOf}); // The newest step stands on top.
  owns=new Map(every.flatMap(s=>s.pics).map(p=>[p.j.id,p.own??'']));
  // What is said of a favourite does not depend on whether the others are shown.
  return {list:gold?every.map(s=>({...s,pics:s.pics.filter(p=>p.j.starred)})).filter(s=>s.pics.length):every,own:ownBase(all)};
 }
 const oneRequest=({list,own})=>!own&&list.filter(s=>!s.lost).length<2;
 const listed=noctqVersions.create(steps,{open:(j,b)=>choosing&&j.id?toggle(j.id):showResult(j,b)});
 // ---- it opens and closes
 function begin(trigger){
  opener=trigger;lastKey='';selected.clear();cards.clear();lastPick=begun=null;gold=choosing=touched=false;looked=versionId;
  if(finger.matches&&isField(document.activeElement))document.activeElement.blur();
 }
 function openSheet(trigger,index){
  begin(trigger);single=!!series||oneRequest(stepsNow());view=single?'pictures':'steps';
  if(!series&&wide.matches)return toRail(find(versionId));
  dialog.showModal();render();list().scrollTop=0;
  if(index!=null)grid.querySelectorAll('.batch-open')[index]?.focus();
 }
 // The large picture opens with the list at its left. here: the picture on the page that it grows from.
 function toRail(j){
  railed=true;rail.append(sheet);rail.hidden=false;imagePreview.classList.add('railed');dialog.close();
  if(imagePreview.open)fillPreview(j);else openImagePreview(j,opener,pictures);
  render();bring(j.id);rowOf(j.id)?.focus({preventScroll:true}); // Up and down go on from there.
 }
 function leaveRail(){railed=false;rail.hidden=true;imagePreview.classList.remove('railed');dialog.append(sheet);}
 function shut(){if(choosing)endChoosing();else if(railed)imagePreview.close();else dialog.close();}
 function over(){
  selected.clear();cards.clear();grid.replaceChildren();listed.end();series=versionRoot=loading=begun=null;gold=choosing=lost=false;owns=new Map();
 }
 // Both ways of looking at a group stand at the same place, also beside the large picture.
 function turnTo(to){
  const middle=inMiddle();touched=true;if(to===view)return;if(choosing)endChoosing(false);view=to;lastKey='';render();bring(middle);
 }
 // The picture in the middle of the list, so that the other view begins there.
 const inMiddle=()=>railed?versionId:middleOf();
 function middleOf(){
  const box=list(),r=box.getBoundingClientRect(),y=r.top+r.height/2,off=e=>{const a=e.getBoundingClientRect();return Math.abs(a.top+a.height/2-y);};
  const at=[...box.querySelectorAll('.vstep,.batch-card')].filter(e=>e.offsetHeight).sort((a,b)=>off(a)-off(b))[0];return at?.dataset.id??at?.querySelector('[data-id]')?.dataset.id??versionId;
 }
 const cardOf=id=>grid.querySelector('.batch-card[data-id="'+id+'"]');
 function bring(id){
  if(!id)return;const card=view==='pictures'?cardOf(id):steps.querySelector('[data-id="'+id+'"],[data-all~="'+id+'"]')?.closest('.vstep');card?.scrollIntoView({block:'center'});
 }
 // What can be pressed for a picture. '' is the photo that everything began with.
 const rowOf=id=>view==='pictures'?cardOf(id)?.querySelector('.batch-open'):steps.querySelector(id?'[data-id="'+id+'"]':'[data-own]');
 // Older pictures that the page has not got yet. After an undo they are missing again.
 const lacks=root=>jobs().filter(j=>familyOf(j)===root).length<groupAll(root,versionPlace);
 // When a family spans pages, keep the visible rows usable while the older jobs arrive.
 // opening: the window was opened just now, so the picture that it was opened for may still be brought to the middle.
 function loadRest(root,opening=false){
  if(!root||!lacks(root))return null;
  triedFor=groupAll(root,versionPlace);
  const request=wholeFamily(root).then(()=>true,e=>{toastError(reason(e,'請稍後再試。'));return false;});
  void request.then(came=>{
   if(loading!==request||!isOpen())return;
   loading=null;lost=!came;lastKey='';if(!series)single=oneRequest(stepsNow());
   if(!series&&!touched&&!choosing&&view==='pictures'&&!single){turnTo('steps');touched=false;return;}
   render();if(opening&&!choosing&&document.activeElement===close)bring(versionId);
  });
  return request;
 }
 function loadAgain(){triedFor=0;loading=loadRest(versionRoot);lost=false;lastKey='';render();}
 // What is done to the whole group must include jobs still in transit. So it waits for them.
 const settled=run=>async()=>{
  const place=versionPlace,source=opener;if(loading&&!await loading)return;
  if(isOpen()&&opener===source&&versionPlace===place)run(everyId());
 };
 function openVersions(id,trigger){
  if(!idOk(id)||isOpen())return;
  const j=find(id);if(!j)return;
  series=null;versionId=id;versionPlace=placeOf(j);versionRoot=familyOf(j);
  loading=loadRest(versionRoot,true);openSheet(trigger);if(!railed)bring(id);
 }
 // choose: it begins with choosing.
 function openBatch(shownBatch,trigger,index,pick=false){
  if(!shownBatch||isOpen())return;
  const current=studio.current(),anchor=shownBatch.ids.includes(current)?find(current):shownBatch.ids.map(find).find(Boolean);
  series=shownBatch;versionId=current;versionRoot=null;versionPlace=shownBatch.place??(anchor?placeOf(anchor):'');
  loading=anchor&&shownBatch.ids.some(id=>!find(id))?loadRest(familyOf(anchor)):null;
  openSheet(trigger,index);if(pick)beginChoosing();
 }
 grid.addEventListener('keydown',e=>{
  if(railed||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||!e.target.matches('.batch-open'))return;
  const cells=[...grid.querySelectorAll('.batch-open')],at=cells.indexOf(e.target);
  const cols=getComputedStyle(grid).gridTemplateColumns.split(' ').length;
  const next={Home:0,End:cells.length-1,ArrowLeft:at-1,ArrowRight:at+1,ArrowUp:at-cols,ArrowDown:at+cols}[e.key];
  if(next===undefined)return;
  e.preventDefault();cells[Math.max(0,Math.min(next,cells.length-1))].focus();
 });
 // ---- choosing
 function beginChoosing(id=null){
  if(view!=='pictures'){begun=id??inMiddle();view='pictures';touched=true;choosing=true;lastKey='';render();bring(begun);}
  else{choosing=true;lastKey='';render();}
  if(id)toggle(id);
 }
 // Whoever began among the steps goes back there, to the same one as long as it is still in sight.
 function endChoosing(draws=true){
  let back=null;if(draws&&begun){const a=cardOf(begun)?.getBoundingClientRect(),b=grid.getBoundingClientRect();back=a&&a.bottom>b.top&&a.top<b.bottom?begun:middleOf();}
  choosing=false;selected.clear();lastPick=begun=null;lastKey='';if(back)view='steps';if(draws)render();if(back)bring(back);
 }
 function toggle(id,{range=false,on=!selected.has(id)}={}){
  if(!pickable(id))return;const ids=currentIds(),from=ids.indexOf(lastPick),to=ids.indexOf(id);
  for(const at of range&&from>=0?ids.slice(Math.min(from,to),Math.max(from,to)+1):[id])if((range||on)&&pickable(at))selected.add(at);else selected.delete(at);
  lastPick=id;render();
 }
 // From a long press, a key that is held, or the menu.
 function pick(id,how={}){if(!isOpen()||!pickable(id))return;if(!choosing){beginChoosing(id);}else toggle(id,how);}
 // This one and everything that was made from it.
 function madeFrom(id){
  const all=isOpen()?everyId():[],from=new Set([id]);for(const x of all)if(from.has(find(x)?.options?.previous))from.add(x);
  return all.filter(x=>from.has(x)&&pickable(x));
 }
 function pickAll(ids){if(!choosing)beginChoosing();for(const id of ids)selected.add(id);lastPick=ids.at(-1)??null;render();}
 dialog.addEventListener('cancel',e=>{if(choosing){e.preventDefault();endChoosing();}});
 // Beside the large picture these keys count as well, as long as somebody is choosing or is in the list.
 const pickKeys=e=>{
  if(e.isComposing||e.defaultPrevented||isField(e.target))return;const key=e.key.toLowerCase();
  if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&key==='a'){e.preventDefault();pickAll(plainOf(currentIds()));}
  else if(choosing&&key==='delete'&&!e.repeat&&selected.size){e.preventDefault();tools.querySelector('[data-batch-focus=trash]')?.click();}
 };
 dialog.addEventListener('keydown',pickKeys);imagePreview.addEventListener('keydown',e=>{if(railed&&(choosing||rail.contains(e.target)))pickKeys(e);});
 imagePreview.addEventListener('cancel',e=>{if(railed&&choosing&&e.target===imagePreview&&!e.defaultPrevented){e.preventDefault();endChoosing();}});
 function why(j){
  if(!j)return '';
  if(j.status==='failed')return j.error||(wasStopped(j)?'已停止，沒有畫完。':'沒有回報原因。');
  if(j.status==='running'){const at=live()?series.ids.indexOf(j.id):-1;return at<0?waitsFor(doing(j))||'正在畫':noctqFour.says(at);}
  if(!['queued','waiting'].includes(j.status))return '';
  const row=lineNow().find(x=>x.id===j.id);
  return j.error||(row?.stuck?'等的那張沒畫成':j.options?.needs?'等上一張畫好':plainStage(j.stage)||'輪到就開始畫');
 }
 function stateKey(ids,here){
  return JSON.stringify([here,view,gold,choosing,railed,single,innerWidth,versionPlace,data.spread?.[versionRoot],series?.total,live(),live()?data.active:null,data.batch?.ids.length,live()&&Array.from({length:series.total},(_,i)=>i<series.ids.length||noctqFour.says(i)),!!loading,lost&&short(),everyId().length,series?null:sizeOfGroup(ids),ids.map(id=>{
   const j=find(id);return [id,j.status,j.stage,j.step,j.total,j.preview,why(j),j.missing,j.result?.url,j.result?.checks,j.result?.followed,j.reference_url,j.options?.previous,j.starred];
  }),[...selected]]);
 }
 function imageFor(j){
  const img=document.createElement('img');img.loading='lazy';img.decoding='async';img.alt='';img.onload=()=>img.classList.add('is-loaded');
  setThumb(img,j.result.thumb_url,j.result.url);showClear(img,j.result);
  img.addEventListener('error',()=>{if(img.src.endsWith(j.result.url)){img.hidden=true;img.parentElement.dataset.error='圖片無法載入'}});
  return img;
 }
 // The steps begin with the photo that somebody added, so turning ends there too.
 const pictures=()=>{const all=currentIds().map(find).filter(j=>j&&!j.archived_at),base=view==='steps'?ownBase(everyId()):null;return base?[noctqVersions.ownPhotoOf(base),...all]:all;};
 // One press leads to the large picture. In the rail it is there already.
 function showResult(job,trigger){
  if(railed)return void fillPreview(find(job.id)??job);
  const j=job.id?find(job.id):job;if(!j||j.archived_at){lastKey='';render();return}
  openImagePreview(j,trigger,pictures);
 }
 // What goes on with a picture of the set that is made now is said in the words of its cell, see four.js.
 const signSays=(show,says)=>{show.querySelector('small').textContent=says.startsWith('補寫')?'補寫中':says.split(/ · |：|（|，/)[0];};
 function waiting(i,says){
  const card=document.createElement('article');card.className='batch-card';
  const thumb=document.createElement('div');thumb.className='batch-thumb';
  const show=btn('',()=>{
   const request=series.id;
   noctqRead.open(Array.from({length:series.total},(_,at)=>series.ids[at]??''),'',i);
   el('readDialog').addEventListener('close',()=>{
    if(!show.isConnected&&dialog.open&&series?.id===request)grid.querySelector('[data-batch-focus="view-'+series.ids[i]+'"]')?.focus();
   },{once:true});
  },'batch-open none');
  show.ariaLabel='第 '+(i+1)+' 張，'+says+'，看它的字';show.title='看它的字';show.dataset.batchFocus='slot-'+i;
  const cap=part('p','quiet batch-cap'),number=part('span','batch-no'),reason=part('span','batch-reason');number.textContent=i+1;
  show.append(...lacking({status:says.startsWith('補寫')?'running':'waiting'}));signSays(show,says);thumb.append(show);reason.textContent=says==='等待中'?'等前面的圖畫好':says;cap.append(number,reason);
  card.append(thumb,cap);return card;
 }
 // own: what this one has that the others of its request have not.
 function card(j,own=''){
  const {id}=j,ready=available(j),card=document.createElement('article');card.className='batch-card';card.dataset.id=id;
  const thumb=document.createElement('div');thumb.className='batch-thumb';
  const show=btn('',e=>choosing?toggle(id,{range:e.shiftKey}):showResult(find(id)??j,show),'batch-open');show.dataset.batchFocus='view-'+id;show.title=ready?'看這張圖':'看這筆任務';
  thumb.append(show);
  if(ready)show.append(imageFor(j));
  else{
   show.classList.add('none');show.append(...lacking(j));
   if(j.status==='running'){
    const progress=document.createElement('span');progress.className='batch-progress';show.querySelector('.lack').append(progress);signSays(show,why(j));
   }
  }
  const number=part('span','batch-no');if(j.starred){const s=setIcon(part('span','vstar'),'',STAR);s.removeAttribute('title');s.removeAttribute('aria-label');number.append(s);}number.append(document.createElement('span'));
  const tick=setIcon(part('span','batch-tick'),'','M5 12.500l4.500 4.500L19 7.500');tick.removeAttribute('title');tick.removeAttribute('aria-label');thumb.append(tick);
  const view=ready&&checkView(j.result.checks,j.result.followed);
  if(view){const flag=document.createElement('span');flag.className='job-flag';flag.textContent='請確認';thumb.append(flag)}
  const cap=part('p','quiet batch-cap');cap.append(number);card.append(thumb,cap); // Nothing but a sign that asks for a look lies on the picture.
  for(const [cls,words] of [['batch-own',own],['batch-reason',why(j)]])if(words){const s=part('span',cls);s.textContent=words;cap.append(s);}
  return card;
 }
 // Where a picture lies counts only while the group lies in several folders.
 const calledIn=(j,ids,far)=>{const at=placeOf(j)===versionPlace?ids:idsAt(placeOf(j));return (!series&&far?(noctqFolders.name(j)||'成品')+' · ':'')+nameOf(j.id,at);};
 const beside=(a,b,trigger)=>{const ids=everyId(),far=placeOf(a)!==placeOf(b);openCompare({reference_url:a.result.url,before:a.result,result:b.result},trigger,[calledIn(a,ids,far),calledIn(b,ids,far)]);};
 // One after the other, or the browser takes only some of them.
 async function saveAll(list){for(const j of list){downloadPng(j.result).click();await new Promise(ok=>setTimeout(ok,250))}}
 const plainOf=ids=>{const able=ids.filter(pickable),plain=able.filter(id=>!starred(id));return plain.length?plain:able;}; // 全選 leaves the favourites out, as long as there are others.
 const talkOf=ids=>()=>{noctqLarge.leave();talk.bring(ids);};
 // What can be done with the whole group. A request may be only part of a family, and then it is about the request.
 function wholeMenu(){
  const ids=everyId(),able=ids.filter(pickable),ready=able.map(find).filter(available),n=Math.max(able.length,series?0:sizeOfGroup(ids)),kept=able.filter(starred).length,on=!ready.every(j=>j.starred),family=!series,root=versionRoot,place=versionPlace;
  const those=ids=>ids.filter(pickable).map(find).filter(available);
  return [[
   ready.length&&[on?'收藏整組':'取消收藏整組',SIGNS.star,settled(ids=>void starAsked(those(ids).map(j=>j.id),on))],
   able.length&&['整組移到資料夾',SIGNS.folder,settled(ids=>family?noctqFolders.group(root,place):noctqFolders.several(ids.filter(pickable)))],
   ready.length&&['整組下載',SIGNS.download,settled(ids=>void saveAll(those(ids)))],
   ready.length&&talk&&['整組加入對話',SIGNS.talk,settled(ids=>talkOf(ids.filter(pickable))())],
   ready.length>1&&['對照頭尾',SIGNS.compare,settled(ids=>{const list=those(ids);beside(list[0],list.at(-1),more);})],
   window.noctqDiagnose&&['診斷',SIGNS.diagnose,()=>noctqDiagnose.open(find(versionId)??find(ids.at(-1)),more,series?ids:null)],
  ],[
   able.length&&[kept&&kept<able.length?allToTrash(n):'整組 '+n+' 張移到垃圾桶',SIGNS.trash,settled(ids=>{
    const able=ids.filter(pickable),plain=able.filter(id=>!starred(id));
    if(family&&ids.length>1)void trashFamily(root,more,null,place);else if(plain.length)void archiveNow(plain,true,null,more,able.length-plain.length);else confirmArchive(able);
   })],
  ]];
 }
 // ---- the bar of the chosen ones. The menu of a single one is the menu that a picture has everywhere.
 function renderTools(ids){
  line.hidden=!choosing;if(!choosing){tools.replaceChildren();return;}
  const picks=(series?ids:familyIds(jobs(),versionRoot)).filter(id=>selected.has(id)),far=picks.filter(id=>!ids.includes(id)).length,ready=picks.map(find).filter(available),every=plainOf(ids),full=!!every.length&&every.every(id=>selected.has(id));
  const said=picks.length+' 張'+(far?'，'+far+' 張在別處':'');if(count.textContent!==said)count.textContent=said;
  const key=JSON.stringify([picks,full,ready.map(j=>[j.id,j.starred,j.reference_url])]);if(tools.dataset.look===key&&tools.children.length)return;tools.dataset.look=key;
  const had=tools.contains(document.activeElement)?document.activeElement.dataset.batchFocus:'';
  const all=sign('all',full?'全部不選':every.length<ids.filter(pickable).length?'全選（不含收藏）':'全選',()=>{selected=new Set(full?[]:[...selected,...every]);render();});all.setAttribute('aria-pressed',String(full));
  const two=picks.length===2&&ready.length===2,base=picks.length===1&&ready[0]?.reference_url==='/reference/'+picks[0];
  const compare=sign('compare',two?'對照這兩張':'和之前對照',()=>two?beside(ready[0],ready[1],compare):openCompare(ready[0],compare));compare.disabled=!two&&!base;
  const other=sign('more','更多',()=>picks.length===1?noctqDesk.dots(other,picks[0],cardOf(picks[0])):noctqDesk.menu(other,'對選好的圖',chosenMenu(picks,ready)));other.disabled=!picks.length;other.setAttribute('aria-haspopup','menu');
  const into=sign('folder','移到資料夾',()=>noctqFolders.several(picks)),bin=sign('trash','移到垃圾桶',e=>{if(!samePress(e))void archiveNow(picks,true);});into.disabled=bin.disabled=!picks.length;
  tools.replaceChildren(all,compare,other,into,bin);if(had)tools.querySelector('[data-batch-focus='+had+']')?.focus({preventScroll:true});
 }
 function chosenMenu(picks,ready){
  const on=!ready.every(j=>j.starred);
  return [[
   ready.length&&[on?'收藏':'取消收藏',SIGNS.star,()=>void starAsked(ready.map(j=>j.id),on)],
   ready.length&&['下載',SIGNS.download,()=>void saveAll(ready)],
   ready.length&&talk&&['加入對話',SIGNS.talk,talkOf(picks)],
   window.noctqDiagnose&&[noctqDiagnose.button(picks),SIGNS.diagnose,()=>noctqDiagnose.open(find(versionId)??find(picks[0]),tools.querySelector('[data-batch-focus=more]'),picks)],
  ]];
 }
 function render(){
  if(!isOpen())return;
  if(gold&&!everyId().some(starred))gold=false;
  const every=everyId(),ids=currentIds(),here=live()?data.active:looked;
  if(!every.length){shutAll();return}
  const all=series?series.total:sizeOfGroup(every);
  const many=live()&&series.ids.length<all?'已開始 '+series.ids.length+' / '+all+' 張':(series?every.length:all)+' 張';
  if(note.textContent!==many)note.textContent=many;
  selected=new Set([...selected].filter(id=>pickable(id)&&(series?every.includes(id):familyOf(find(id))===versionRoot)));
  const key=stateKey(ids,here);if(key===lastKey)return;lastKey=key;
  const active=document.activeElement,focus=sheet.contains(active)?active.dataset.batchFocus:null;
  title.textContent='這組圖';
  const gems=every.filter(starred).length;stars.hidden=!gems;starCount.textContent=gems;stars.setAttribute('aria-pressed',String(gold));stars.setAttribute('aria-label','只看收藏的，共 '+gems+' 張');
  choose.setAttribute('aria-pressed',String(choosing));choose.title=choose.ariaLabel=choosing?'結束選取':'選取';choose.hidden=!every.some(pickable);
  noctqFolders.places(places,versionRoot,versionPlace,place=>{versionPlace=place;lastKey='';render();list().scrollTop=0;});
  const found=stepsNow();if(!series&&!gold&&!loading)single=oneRequest(found);
  // With one sentence it stands above all of them. With several, each step has its own.
  const one=single&&view==='pictures'?found.list.find(s=>!s.lost)??found.list[0]:null;asks.hidden=!one;if(one)showRequest(asks,one.pics[0].j,one.words);else asks.replaceChildren();
  const shared=[...lost&&short()?[]:noctqChange.sharedOf(every.map(find)),...one?.chance?['各張只差種子']:[]],words=(shared.length&&!one?'共同：':'')+shared.join('，');if(sameWords.textContent!==words)sameWords.textContent=words;sameWords.hidden=!words;
  views.hidden=single&&view==='pictures';
  // Where there is room, all of it stands in one line with the title.
  const roomy=!railed&&innerWidth>=600;if(roomy!==(views.parentElement===head)){if(roomy)head.insertBefore(told,stars),head.insertBefore(views,stars);else same.append(told,views);}same.hidden=roomy;
  asSteps.setAttribute('aria-pressed',String(view==='steps'));asPictures.setAttribute('aria-pressed',String(view==='pictures'));
  for(const e of [dialog,sheet])e.classList.toggle('choosing',choosing);steps.hidden=view!=='steps';grid.hidden=view!=='pictures';
  if(view==='steps'){cards.clear();grid.replaceChildren();listed.draw(found.list,{own:found.own,now:here,loading:!!loading,missing:lost&&!series?all-every.length:0,again:loadAgain});}
  else{listed.end();renderGrid(ids,here);}
  renderTools(ids);lay();
  if(focus&&document.activeElement!==active){
   const filled=focus.startsWith('slot-')&&grid.querySelectorAll('.batch-open')[Number(focus.slice(5))];
   (cameBack(active)||filled||close).focus({preventScroll:true});
  }
 }
 function renderGrid(ids,here){
  const first=ids.map(find).find(available)?.result.size,shape=first?.[1]?first[0]/first[1]:4/3;
  const countHere=live()?series.total:ids.length;
  dialog.classList.toggle('wide-pair',shape>1.35);
  dialog.dataset.size=countHere<=4?String(countHere):countHere<=10?'some':'many';
  shapeHere=shape;
  const every=everyId(),keep=new Map(),nodes=ids.map(id=>{
   const j=find(id),own=JSON.stringify([j.status,why(j),j.missing,j.result?.url,j.result?.checks,j.result?.followed,j.starred,owns.get(id)]);
   const old=cards.get(id),entry=old?.own===own?old:{own,node:card(j,owns.get(id))};keep.set(id,entry);
   const name=nameOf(id,every),node=entry.node,number=node.querySelector('.batch-no>span:last-child'),current=id===here,taken=selected.has(id);
   if(number.textContent!==String(numberIn(id,every)))number.textContent=numberIn(id,every);
   node.classList.toggle('picked',taken);
   if(current)node.setAttribute('aria-current','true');else node.removeAttribute('aria-current');
   const progress=node.querySelector('.batch-progress');
   if(progress)progress.textContent=j.total&&j.step?Math.round(100*j.step/j.total)+'%':'…';
   const state=j.status==='running'?why(j):noPicture(j),show=node.querySelector('.batch-open');
   show.ariaLabel=name+(state?'，'+state:'')+(j.starred?'，已收藏':'')+'：'+saysOf(j);if(choosing)show.setAttribute('aria-pressed',String(taken));else show.removeAttribute('aria-pressed');
   return node;
  });
  if(live()&&!gold)for(let i=series.ids.length;i<series.total;i++){
   const says=noctqFour.says(i),old=cards.get(i),entry=old?.own===says?old:{own:says,node:waiting(i,says)};keep.set(i,entry);nodes.push(entry.node);
  }
  // The older ones belong before the first that is here.
  if(loading){const entry=cards.get('loading')??{node:part('p','quiet batch-loading')};entry.node.textContent='正在載入更早的…';keep.set('loading',entry);nodes.unshift(entry.node);}
  const away=lost&&!series?sizeOfGroup(every)-every.length:0;if(away){const node=noctqVersions.lacksOlder(away,loadAgain);node.classList.add('batch-loading');nodes.unshift(node);}
  // One that goes takes nothing else along: what is looked at stays where it is.
  cards=keep;const stay=new Set(nodes);
  holdPlace(grid,[...grid.children].filter(n=>stay.has(n)),()=>{for(const n of [...grid.children])if(!stay.has(n))n.remove();nodes.forEach((node,i)=>{if(grid.children[i]!==node)grid.insertBefore(node,grid.children[i]??null)});});
 }
 const shutAll=()=>{choosing=false;if(railed)imagePreview.close();else dialog.close();};
 // The large picture turned to another one. The list marks it. Beside the picture it brings it into view at once and the keyboard goes along, else when the picture closes.
 function follow(j){
  if(!isOpen()||!j||j.id&&!everyId().includes(j.id))return;
  const id=j.id??'',moved=id!==looked;looked=id;if(id)versionId=id;
  if(!railed)return;mark(moved);
  const at=document.activeElement;if(moved&&(at===document.body||at===imagePreview||steps.contains(at)||grid.contains(at)||at===close||views.contains(at)||at?.matches('.image-preview-close')))rowOf(id)?.focus({preventScroll:true});
 }
 function mark(sight){
  if(live())return;if(view==='steps')return void listed.here(looked,sight?'nearest':'');
  for(const c of grid.querySelectorAll('[aria-current]'))if(c.dataset.id!==looked)c.removeAttribute('aria-current');
  const card=cardOf(looked);card?.setAttribute('aria-current','true');if(sight)card?.scrollIntoView({block:'nearest'});
 }
 let shapeHere=4/3;
 // Two to four of them on a wide screen: as large as they can be with all of them in sight, in the window and in the list beside the large picture.
 function lay(){
  const n=Number(dialog.dataset.size),fits=view==='pictures'&&n>1&&n<5&&grid.children.length===n&&(railed||dialog.open&&innerWidth>820&&innerHeight>500),shape=fits?Math.max(.4,Math.min(2.5,shapeHere)):Math.max(.75,Math.min(1.8,shapeHere));
  sheet.style.setProperty('--thumb',String(shape));
  dialog.classList.toggle('fitted',fits&&!railed);dialog.style.width='';grid.style.gridTemplateColumns='';if(!fits)return;
  const px=(node,...names)=>names.reduce((sum,name)=>sum+parseFloat(getComputedStyle(node)[name]),0),gap=px(grid,'columnGap'),line=px(grid,'rowGap')-gap,side=px(dialog,'paddingLeft','paddingRight'),edge=2*parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--s2'));
  let best;
  for(let i=0;i<2;i++){ // What stands below a picture may take another line once its width is known.
   const foot=line+1+Math.max(0,...[...grid.children].map(c=>c.offsetHeight-c.querySelector('.batch-thumb').offsetHeight));
   const room=railed?[grid.clientWidth-px(grid,'paddingLeft','paddingRight'),grid.clientHeight-px(grid,'paddingTop','paddingBottom')]:[innerWidth-edge-side,innerHeight-edge-(dialog.offsetHeight-grid.offsetHeight)];
   best=fourFit(n,shape,...room,gap,0,foot);
   if(!railed)dialog.style.width=Math.max(best.width+side,Math.min(560,innerWidth-edge))+'px';grid.style.gridTemplateColumns='repeat('+best.cols+','+best.w+'px)';
  }
  const sharp=Math.min(2048,Math.ceil(best.w*devicePixelRatio/200)*200); // The small copy is made for small cards.
  for(const img of grid.querySelectorAll('.batch-thumb img')){const at=new URL(img.src,location.href);if(at.pathname.startsWith('/api/thumb/')&&Number(at.searchParams.get('w')??320)<sharp){at.searchParams.set('w',sharp);img.src=at.pathname+at.search;}}
 }
 addEventListener('resize',lay);
 function sync(){
  const here=studio?.current(),latest=data.last_batch;
  batch=latest?.total>1&&latest.id!==dismissed?latest:null;
  const place=placeOf(find(here)??{});
  bar.hidden=!batch||!!data.batch||!!here&&!batch.ids.includes(here)||batch.ids.map(find).filter(j=>j&&!j.archived_at&&placeOf(j)===place).length<2;
  if(!bar.hidden){
   const drawn=batch.ids.filter(id=>find(id)?.result).length;
   barText.textContent=drawn<batch.total?'完成 '+drawn+' / '+batch.total+' 張':'';only.hidden=!others(here).length;
  }
  if(series)series=[data.batch,latest].find(view=>view?.id===series.id)??series;
  else if(isOpen()&&!loading&&versionRoot){if(!lacks(versionRoot))triedFor=0;else if(triedFor!==groupAll(versionRoot,versionPlace))loading=loadRest(versionRoot);}
  render();
 }
 dialog.addEventListener('close',()=>{
  if(isOpen())return;over();
  const back=opener?.isConnected&&opener.checkVisibility()?opener:opener===el('setMore')?open:null;
  if(back&&!isField(back)&&!isField(document.activeElement))back.focus({preventScroll:true});opener=null;
 });
 imagePreview.addEventListener('close',()=>{if(imagePreview.open||!isOpen())return;if(!railed)return mark(true);leaveRail();over();opener=null;});
 // Up and down go along the list, and the row that is looked at comes into sight. V and the arrows to the sides belong to the large picture.
 // Among the steps the newest stands on top, so down is the earlier one. Among the pictures it is the one below, and the first stands on top.
 imagePreview.addEventListener('keydown',e=>{
  if(!railed||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||detailsSheet.open||isField(e.target)||e.target===el('previewZoom'))return;
  const step={ArrowDown:1,ArrowUp:-1}[e.key],edge={Home:0,End:-1}[e.key];if(step===undefined&&edge===undefined)return;
  const inGrid=view==='pictures';e.preventDefault();e.stopPropagation();if(step)return turnPreview(inGrid?step*getComputedStyle(grid).gridTemplateColumns.split(' ').length:-step);const to=pictures().at(inGrid?edge:-1-edge);if(to&&to.id!==previewJob?.id)fillPreview(to);
 });
 imagePreview.addEventListener('keydown',()=>imagePreview.classList.add('by-keys'),true);imagePreview.addEventListener('pointermove',()=>imagePreview.classList.remove('by-keys'),{passive:true});
 // The page got too narrow for the list, or was turned. The large picture stays alone, and turning goes on through the same ones. Whoever is choosing keeps the pictures and the choice instead.
 wide.addEventListener('change',()=>{if(railed&&!wide.matches&&choosing){const at=middleOf();leaveRail();dialog.showModal();imagePreview.close();lastKey='';render();bring(at);}else if(railed&&!wide.matches){const all=pictures(),had=sheet.contains(document.activeElement);previewList=()=>all.map(j=>j.id?find(j.id):j).filter(j=>j&&!j.archived_at);leaveRail();over();previewPlace();if(had)imagePreview.querySelector('.image-preview-close').focus({preventScroll:true});}else if(dialog.open){lastKey='';render();}});
 addEventListener('resize',()=>{if(isOpen())render();});
 window.noctqBatchView=Object.freeze({sync,sourceLine,openVersions,openBatch,pictures,position,follow,pick,pickAll,madeFrom,show:(j,trigger)=>showResult(j,trigger),chosen:()=>choosing?[...selected]:[],choosing:()=>choosing,railed:()=>railed,canKeep:id=>!!others(id).length,keep:retain});
})();

;(()=>{
 const input=el('checkZip'),msg=el('zipStatus'),names=['manifest.json','source.png','mask.png','roi.png','staged.png','raw.png','final.png'];
 async function inspect(file){
  const max=160*1024*1024;if(file.size>max||file.size<22)throw Error('大小不符');
  const a=await file.arrayBuffer(),v=new DataView(a),u=i=>v.getUint32(i,true),s=i=>v.getUint16(i,true),end=a.byteLength-22;
  const requireZip=x=>{if(!x)throw Error('只支援工作台原始 ZIP，目錄或長度不符')};
  requireZip(u(end)===0x06054b50&&!u(end+4)&&s(end+8)===s(end+10)&&s(end+10)<=7&&!s(end+20));
  let p=u(end+16),offset=0,total=0;
  requireZip(p+u(end+12)===end);
  const index=new Map(),decoder=new TextDecoder('utf-8',{fatal:true});
  for(let i=0;i<s(end+10);i++){
   const len=s(p+28),name=decoder.decode(a.slice(p+46,p+46+len)),size=u(p+24),n=u(p+20);
   requireZip(u(p)===0x02014b50&&names.includes(name)&&!index.has(name)&&!s(p+8)&&s(p+10)===8&&!s(p+30)&&!s(p+32)&&offset===u(p+42));
   requireZip(u(offset)===0x04034b50&&!s(offset+6)&&s(offset+8)===8&&s(offset+26)===len&&!s(offset+28)&&u(offset+14)===u(p+16)&&n===u(offset+18)&&size===u(offset+22)&&decoder.decode(a.slice(offset+30,offset+30+len))===name);
   offset+=30+len;total+=size;
   requireZip(size>0&&size<=max/4&&total<=max&&offset+n<=u(end+16));
   index.set(name,{size,start:offset,n});offset+=n;p+=46+len;
  }
  requireZip(p===end&&offset===u(end+16));
  const missing=names.filter(x=>!index.has(x));if(missing.length)throw Error('缺少 '+missing.join('、'));
  async function read(name){
   const {size,start,n}=index.get(name),reader=file.slice(start,start+n).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
   const out=new Uint8Array(size);let used=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;out.set(value,used);used+=value.length}}finally{await reader.cancel()}
   requireZip(used===size);return out;
  }
  const m=JSON.parse(decoder.decode(await read(names[0])));
  if(m?.schema!=='noctq-roi-replay/1'||!/^[a-f0-9]{32}$/.test(m.board_id)||!m.workflow_api||!m.sha256||Object.keys(m.sha256).length!==6)throw Error('清單格式或工作流缺失');
  for(const name of names.slice(1)){
   const data=await read(name),hash=await crypto.subtle.digest('SHA-256',data);
   if([...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('')!==m.sha256[name]||new DataView(data.buffer).getUint32(0)!==0x89504e47)throw Error(name+' 與清單不符');
  }
 }
 input.onchange=async()=>{
  const f=input.files[0];if(!f)return;input.disabled=true;msg.textContent='正在本機檢查…';
  try{await inspect(f);msg.textContent='7 個檔案齊全，6 張圖的 SHA-256 與清單一致。尚未重建或重新推論。'}
  catch(e){msg.textContent='未通過檢查。'+(e.constructor===Error?e.message:'封裝損壞或瀏覽器不支援解壓。')}
  finally{input.value='';input.disabled=false}
 };
})();
