'use strict';
// The words of an i beside a feature are its label, so the bubble and a screen reader say the same.
const TIP='說明：',setTip=(id,...lines)=>el(id).setAttribute('aria-label',TIP+lines.join('\n'));
const el=id=>document.getElementById(id), prompt=el('prompt'), preset=el('preset'), size=el('size'), submit=el('submit');
const PAGE=document.documentElement.dataset;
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
const modes={done:'已完成',failed:'失敗',running:'處理中',queued:'已送出',waiting:'排隊中'};
const PAGE_ROWS=24;
let data={active:null,jobs:[]}, previous=null, sending=false, restoring=false, maxRows=PAGE_ROWS, timer, toastTimer, epoch=0, busyAfter=0;
const quantity=el('candidateCount'),countMenu=el('countMenu'),countChoices=[...countMenu.querySelectorAll('[data-count]')];
// Words of its own for every picture. An edit has none: all of its pictures show the same change.
const varyWords=el('varyWords'),varies=()=>usesText()&&writesDetails();
varyWords.onchange=()=>{touchComposer();save();setButton();};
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
 const ownWords=planned&&varies();el('varyRow').hidden=!ownWords;
 el('candidateNote').hidden=!planned;queue.draw();
 const value=planned?(whole?'整批'+taskSteps.about(whole)+'。':'')+(ownWords&&varyWords.checked?'每張補寫不同內容，畫面比較不像。':'依序生成，每張種子不同。')+'送出後可以關閉分頁。':'';
 if(el('candidateState').textContent!==value)el('candidateState').textContent=value;
}
quantity.oninput=()=>{noctqPlan.tap('count');touchComposer();setButton();};
for(const x of countChoices)x.onclick=()=>{quantity.value=x.dataset.count;quantity.oninput();};
quantity.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();if(quantity.reportValidity())el('setOpen').focus();}};
let studio=null,talk=null,island=null;
// BEGIN PURE
// No page access in here. tests/ui-logic.test.cjs runs these blocks on their own.
const PHONE='(max-width:820px),(max-width:960px) and (max-height:500px)'; // upright, or turned on its side. board.css asks the same.
// Closed, the list has room for the numbers alone on a phone. Open, board.css adds the name.
const ratioOption=k=>{const short=matchMedia(PHONE).matches&&CSS.supports('appearance','base-select'),name=ASPECT_NAMES[k],o=new Option(short?k:k+' '+name,k);if(short){o.dataset.name=name;o.setAttribute('aria-label',k+' '+name);}return o;};
const ASPECT_NAMES={'16:9':'橫向寬幅','9:16':'直向長幅','1:1':'方形','4:3':'橫向','3:4':'直向','3:2':'橫向相片','2:3':'直向相片'};
const TASK_NAMES={image:'生圖',vision:'讀圖',prompt:'整理提示詞',recover:'接回先前的工作',look:'看圖核對',ahead:'先補寫',warm:'保留模型',train:'訓練畫風',chat:'其他程式的對話',talk:'對話'};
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
