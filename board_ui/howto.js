'use strict';
/* How it is drawn: one line that says what was decided, a sheet with the five things that matter, and everything else on its page 進階.
   The controls themselves are the ones of board.js. This file arranges them, and names them. Read before board.js, used by it later. */
// What was added to the words that are left out anyhow, or all of it when they were changed. It stands here because board.js draws the signs beside the box while it starts, before diagnose.js is read.
const addedOut=(now,usual)=>now===null?'':(usual&&now.trim().startsWith(usual)?now.trim().slice(usual.length).replace(/^[\s,，、;；]+/,'').replaceAll('，','、'):now.trim());
// Words to avoid that came with a prompt of the conversation belong to that one sentence, and go when it goes. His own list never has them: the two are only read together.
// came: these words. as: the whole list as he left it in the field while they were there, so it stays as he typed it, and a word that he took out stays out.
// less: words of his own that rest as long as this sentence is there, because a diagnosis has given the whole list for it.
const NO_GUESTS=Object.freeze({came:Object.freeze([]),as:'',less:Object.freeze([])});
const guestsFrom=x=>{const words=list=>Array.isArray(list)?list.filter(w=>typeof w==='string'&&w.trim()):[],came=words(x?.came),less=words(x?.less);return came.length||less.length?{came,as:typeof x.as==='string'?x.as:'',less}:NO_GUESTS;};
// A word counts where it stands between two signs, or at an end of the list. 文字 is not in 文字雲, and 文字（招牌、海報） is one thing.
const onList=(list,word)=>new RegExp('(^|[,，、;；\\n])[^\\S\\n]*'+word.trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'[^\\S\\n]*(?=$|[,，、;；\\n])','i').exec(list);
// The list without these words, each of them once and with the sign in front of it. Everything else stays as it was typed.
const offList=(list,words)=>words.reduce((rest,w)=>{const m=onList(rest,w);if(!m)return rest;const out=rest.slice(0,m.index)+rest.slice(m.index+m[0].length);return m[1]?out:out.replace(/^\s*[,，、;；]?\s*/,'');},list);
// Which of them are there only because of the sentence. own: his own list.
const guestsIn=(own,{came,as})=>came.filter(w=>!onList(own,w)&&(!as||onList(as,w)));
function withGuests(own,guests,sign){
 const rest=offList(own,guests.less);if(guests.as&&offList(guests.as,guests.came.filter(w=>!onList(own,w)))===rest)return guests.as;
 const more=guestsIn(own,guests);return more.length?[rest.trim().replace(/[\s,，、;；]+$/,''),...more].filter(Boolean).join(sign):rest;
}
const noctqHow=(()=>{
 const by=id=>document.getElementById(id),node=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
 const kept=(key,usual)=>{try{return localStorage.getItem(key)??usual;}catch{return usual;}},keep=(key,value)=>{try{localStorage.setItem(key,value);}catch{}};

 // BEGIN PURE
 const SHAPE_NAMES={'16:9':'橫式','3:4':'直式','1:1':'方形',phone:'手機'};
 // The parts of the line, as [what it is about, its words]. news: a new picture. d: what is chosen now.
 function lineParts(d){
  return [['shape',d.news?SHAPE_NAMES[d.shape]??d.size:d.extend?'延伸到 '+d.extend:'同原圖'],d.style&&['style',d.style],['count',d.count+' 張'],d.same&&['same','同一份字']].filter(Boolean);
 }
 // What is unusual has its own sign with a ×, so that nobody forgets it: [key, words].
 const oddParts=d=>[d.same&&['same','同一份字'],d.quality&&['quality',d.quality],d.way&&['way','畫法 '+d.way],d.seed&&['seed','種子 '+d.seed]].filter(Boolean);
 // The time below the words, shorter with every step: without the word for the whole set, without 約, and in whole hours. So its unit is always there.
 function timeWords(text,all,step=0){
  if(!step)return (all?'全部':'')+text;
  const short=step<2?text:text.replace(/^約 /,'').replace(/^等待/,'等');
  return step<3?short:short.replace(/^(\d+) 小時 (\d+) 分$/,(_,h,m)=>Math.round(+h+m/60)+' 小時');
 }
 // Old names and new ones lead to the same place.
 const finds=(list,text)=>{const words=text.trim().toLowerCase().split(/\s+/).filter(Boolean);return words.length?list.filter(x=>words.every(w=>(x.name+' '+x.also).toLowerCase().includes(w))):[];};
 // END PURE

 // ---- the line
 let drawn='';
 function draw(){
  const news=usesText(),own=news&&ownNow(),style=artNow(),quality=wantedPreset==='quality'?'':preset.selectedOptions[0]?.textContent??'';
  const shape=shapeNow(),now={news,shape,size:own?own.join(' × '):shape==='own'?'自訂尺寸':shape,extend:size.value,style:style?.name??'',count:String(countNow()||'?'),words:['shape','style','count'].map(noctqPlan.word),quality,way:noctqWays.odd(),seed:testSeed.value,same:sameWords()},key=JSON.stringify(now);
  if(key!==drawn){
   drawn=key;const parts=lineParts(now);
   by('setWords').toggleAttribute('data-change',!news);by('setWords').replaceChildren(...parts.flatMap(([what,words],i)=>{const e=node('span','',words),from=noctqPlan.word(what);e.dataset.part=what;if(from){e.className='said-so';e.title='你寫了「'+brief(from,9)+'」';}if(!i)return [e];const dot=node('span','',' · ');dot.dataset.dot=what;return [dot,e];}));
   if(!news&&now.extend)by('setWords').firstChild.replaceChildren(node('span','','延伸到 '),now.extend);
   by('oddThings').replaceChildren(...oddParts(now).map(([what,words])=>{const b=btn('',()=>{RESET[what]();caret(prompt,by('setOpen'));},'chip');b.append(node('span','',words),' ×');b.dataset.odd=what;b.title='改回平常';return b;}));
   fitSoon();
  }
  picks();
 }
 // ---- the room of the page where somebody writes. The box ends at the row below it, so whatever is too much would come out above it, over the title and the signs.
 const over=()=>{const card=by('paper');if(!card.hidden&&card.dataset.size!=='all'&&card.getBoundingClientRect().bottom>by('setOpen').getBoundingClientRect().top-12)return true; // The card would come too close to the row below it.
  const box=by('form').getBoundingClientRect(),first=[by('panelHead'),prompt].find(e=>e.checkVisibility()&&(card.hidden||e===prompt||!by('desktop').classList.contains('typing')));if(by('desktop').dataset.view==='home')return !!first&&first.getBoundingClientRect().top<box.top-1;
  if(by('panelHead').checkVisibility()){const a=by('panelHead').getBoundingClientRect(),b=by('islePill').getBoundingClientRect();if(a.top<box.top-1||b.height&&a.top<b.bottom&&a.left<b.right&&a.right>b.left)return true;} // Its head is outside of it, or below the island.
  // In the panel the words give way first, down to three lines of them, and the button that starts has to stay in sight.
  const style=getComputedStyle(prompt),room=prompt.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom),line=parseFloat(style.lineHeight);return by('submit').getBoundingClientRect().bottom>box.bottom-1||prompt.scrollHeight>prompt.clientHeight+1&&room<3*line-1;};
 function fitBox(){
  const page=by('desktop'),many=[...by('oddRow').querySelectorAll('.chip')].filter(e=>!e.hidden).length;
  by('oddCount').hidden=!many;if(many)by('oddCount').textContent='＋'+many;by('oddCount').title='另外有 '+many+' 項設定';
  delete page.dataset.low;delete page.dataset.tight;delete page.dataset.oddMore;const row=by('oddRow');if(row.scrollWidth>row.clientWidth+1)page.dataset.oddMore=''; // Some of them are out of sight at the side.
  const home=page.dataset.view==='home';if(!home&&!page.classList.contains('making')||page.classList.contains('wide'))return;
  if(over())page.dataset.tight=''; // On a computer the box is high, so it gives way before a setting goes out of sight.
  for(let n=1;n<=(by('paper').hidden?home?4:2:5)&&over();n++)page.dataset.low=n;
 }
 // The line says what fits into it, see paper.css. The number of pictures and the one of the other settings stay to the end, and nothing is cut in the middle of a word.
 // The row of a change has a sign more, so its line has little room. What is as usual gives way first there, and what he chose stays to be read.
 let paced=['',false];
 function fitLine(){
  const line=by('setOpen'),words=by('setWords'),time=by('setTime'),part=what=>words.querySelector('[data-part='+what+']'),end=e=>e.getBoundingClientRect().right;if(!words.firstElementChild||!line.checkVisibility())return;
  delete line.dataset.short;for(const e of words.querySelectorAll('[hidden]'))e.hidden=false;
  if(words.hasAttribute('data-change')){
   const shape=part('shape'),count=part('count'),to=shape.firstElementChild;
   for(const e of [count.textContent==='1 張'&&count,!to&&shape,to,part('style'),shape]){
    if(words.scrollWidth<=words.clientWidth)break;
    if(!e||e!==to&&[...words.children].filter(x=>x.dataset.part&&!x.hidden).length<2)continue; // The last one stays.
    e.hidden=true;let before=false;for(const x of words.children)if(x.dataset.dot)x.hidden=!before||x.nextSibling.hidden;else before||=!x.hidden;
   }
  }
  let kept=[part('count'),...words.children].find(e=>e&&!e.hidden);
  // A style with a long name would be taken away whole on a narrow line. The shape says more than an empty button.
  if(words.hasAttribute('data-change')&&kept===part('style')&&end(kept)>end(words)+.5){kept.hidden=true;kept=part('shape');kept.hidden=false;for(const x of words.children)if(x.dataset.dot)x.hidden=true;}
  for(let n=0;n<(by('oddCount').checkVisibility()?5:4);n++){if(n)line.dataset.short=n;if(end(kept)<=end(words)+.5)break;}
  const whole=()=>{const r=document.createRange();r.selectNodeContents(time);return r.getBoundingClientRect().width<=time.getBoundingClientRect().width+.5;};
  for(let n=0;n<4;n++){const now=timeWords(...paced,n);if(time.textContent!==now)time.textContent=now;if(whole())break;}
 }
 let asked=0;const fitSoon=()=>{asked||=requestAnimationFrame(()=>{asked=0;fitBox();fitLine();});};
 function watchBox(){
  const sizes=new ResizeObserver(fitSoon);for(const id of ['form','panelHead','prompt','addsRow','paper','refGrid','takeRow','maskAdvice','homeLow','setWords'])sizes.observe(by(id));sizes.observe(by('setOpen'),{box:'border-box'});
  new MutationObserver(fitSoon).observe(by('oddRow'),{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['hidden']});
  new MutationObserver(fitSoon).observe(by('desktop'),{attributes:true,attributeFilter:['data-view','class']});
  addEventListener('resize',fitSoon);fitSoon();
 }
 document.addEventListener('DOMContentLoaded',watchBox,{once:true});
 const shapeNow=()=>{const said=noctqPlan.now('shape');return said===undefined?aspect.value:said.includes('x')?said===PHONE_SIZE?'phone':'own':said;};
 const RESET={
  same(){ownWordsEach();},
  quality(){preset.value='quality';preset.onchange();},
  way(){noctqWays.reset();},
  seed(){by('seedClear').click();},
 };
 const pace=(text,all=false)=>{if(paced[0]===text&&paced[1]===all)return;paced=[text,all];by('setTime').textContent=timeWords(text,all);fitSoon();};

 // ---- the sheet: what is chosen most, one press each. The rest of it lies behind the last button of the row.
 function choices(box,list,now,pick){
  const key=JSON.stringify(list);
  if(box.dataset.list!==key){box.dataset.list=key;box.replaceChildren(...list.map(([value,name])=>{const b=btn('',()=>pick(value),'');b.textContent=name;b.dataset.pick=value;return b;}));}
  for(const b of box.children){const on=String(b.dataset.pick===now);if(b.getAttribute('aria-pressed')!==on)b.setAttribute('aria-pressed',on);}
 }
 let more=false;
 function picks(){
  const news=usesText(),shape=shapeNow(),offered=[...aspect.options].map(o=>o.value),named=Object.keys(SHAPE_NAMES).filter(x=>offered.includes(x)),other=news&&!named.includes(shape);
  by('shapeQuick').hidden=!news;choices(by('shapeQuick'),[...named.map(x=>[x,SHAPE_NAMES[x]]),...(offered.length>named.length?[['more','其他']]:[])],other?'more':shape,value=>{
   if(value==='more'){more=!more||other;picks();return;}
   more=false;aspect.value=value;aspect.dispatchEvent(new Event('change'));
  });
  by('shapes').hidden=news&&!more&&!other;
  const length=lengthNow(),write=!writesNow()?'off':QUICK().includes(length)?length:''; // What a press does, like the box.
  choices(by('writeQuick'),[['off','不補寫'],[QUICK()[0],'一般'],[QUICK()[1],'多寫']],write,value=>{
   const box=by('writeDetails');if(value!=='off'){writeLength.value=value;writeLength.onchange();}
   const on=value!=='off';if(box.checked!==on||writesSet()!==on){box.checked=on;box.onchange();}refreshEdit();picks();
  });
  const said=write==='off'?'不補寫':write===QUICK()[0]?'一般':write?'多寫':by('writeLabel').textContent;sayRow(by('writeSay'),said,said===(writeKind()==='edit'?'不補寫':'一般')||said==='先寫幾個字'); // A change is usually sent as it was written.
 }
 // 一般 is what the program takes by itself, and 多寫 is clearly longer.
 const QUICK=()=>writeKind()==='new'?['400-600','800-1000']:['usual','rich'];
 const nameOf=key=>key.startsWith('s:')?looks.find(x=>'s:'+x.id===key)?.name:[GAME_LOOK,...ownLooks].find(x=>'m:'+x.name===key)?.name;

 // ---- what counts only once
 const LASTS={seedLasts:'1',backdropLasts:'0'};
 for(const id in LASTS)LASTS[id]=kept('noctq.'+id,LASTS[id]);
 // The picture is on its way. A background was for this one, unless the person wants it every time. A seed that was typed stays until its × is pressed, or counts once too.
 function spent(){
  let left=false;if(LASTS.backdropLasts==='0'&&backdrop&&usesText()){backdrop='';left=true;}
  if(LASTS.seedLasts==='0'&&testSeed.value){testSeed.value='';left=true;}
  return left;
 }
 // The same for a draft that lies aside.
 const left=base=>base?{}:LASTS.backdropLasts==='0'?{backdrop:''}:{};
 function usual(){
  const before=snapshotDraft();touchComposer();for(const what of ['shape','count','style','backdrop'])noctqPlan.tap(what);
  wantedNegative=null;wantedAvoid='';guests=NO_GUESTS;wantedPreset='quality';if(usesText())wantedAspect='16:9';else size.value='';backdrop='';allSteps=true;fineSteps=false;editSteps='turbo';noctqWays.put();testSeed.value='';quantity.value=quantity.defaultValue;varyWords.checked=true;art={...NO_ART};artPicked=true;
  writes={new:true,look:true,edit:false};wroteAs=null;lengths={new:'400-600',look:'usual',edit:'usual'};
  more=false;renderChoices();renderNegative();controls(true);count();save();planAhead();toast('都照平常了。',()=>{const {text}=before;putDraft({...before,text:prompt.value||text});toast('已放回剛才的設定。');},'放回去');
 }

 // ---- 找設定
 const page=id=>Object.assign(()=>{const box=by(id);show('');by('setBox').scrollTop=0;box.scrollIntoView({block:'start'});box.classList.add('found');setTimeout(()=>box.classList.remove('found'),1600);},{gone:()=>by(id).hidden}); // The steps are there only with the file for the fast way.
 const sheet=(id,open)=>()=>{by('exampleMenu').open=false;openSet(true);if(open)by(open).open=true;by(id).scrollIntoView({block:'nearest'});};
 const away=go=>()=>{by('exampleMenu').open=false;openSet(false);go();};
 const PLACES=[
  ['畫質','品質優先 較快 草稿 標準 2K 解析度 大小',page('qualityBox'),'這一頁'],['步數','加速 完整 40 步 turbo steps 快 精細',page('stepsBox'),'這一頁'],['畫法','取樣器 排程 sampler scheduler euler er_sde beta karras 雜訊',page('samplingBox'),'這一頁'],['不要出現','排除詞 反向提示詞 負面 negative 避開',Object.assign(away(()=>noctqPaper.avoid(true)),{gone:()=>!!by('negativeBox').dataset.off}),'句子下面'],
  ['種子','seed 固定 隨機 42 用多久',page('seedBox'),'這一頁'],['背景','透明 去背 無縫圖樣 平鋪 PNG 用多久',page('backdropBox'),'這一頁'],['範例','寫實範例 帶入 試試看',page('exampleBox'),'這一頁'],
  ['形狀','比例 尺寸 自訂 寬 高 直式 橫式 方形 手機 延伸 範圍 820 1200',sheet('shapeBox'),'怎麼畫'],['張數','批次 候選 每張補寫不同內容 幾張',sheet('countMenu'),'怎麼畫'],
  ['畫風','風格 style LoRA 新增 匯入 編輯 內建 參考圖',sheet('artRow','artMenu'),'怎麼畫'],['補寫','細節 長度 字數 幾個字 寫的模型 思考 不補寫',sheet('writeRow','writeMenu'),'怎麼畫'],
  ['前後','遮住 遮擋 擋住 重疊 誰在前面 後面 裡面 順序',sheet('placesRow'),'怎麼畫'],
  ['訓練畫風','LoRA 訓練 試畫',away(()=>by('wayTrain').click()),'選單'],['對話','問模型 聊天',away(()=>by('talkOpen').click()),'選單'],['圖庫','歷史 記錄 搜尋 收藏 資料夾 垃圾桶',away(()=>by('historyToggle').click()),'選單'],['多選','長按 勾選 一次刪除 一起移動 好幾張',away(()=>by('wayPick').click()),'選單'],['同一組放在一起','疊起來 分開 每張一格 group',away(()=>by('historyToggle').click()),'圖庫，搜尋旁邊'],['影片','做影片 動起來 H3 首圖 聲音',Object.assign(away(()=>location.assign('/video')),{gone:()=>!document.documentElement.dataset.video}),'選單'],['排隊清單','佇列 等待 取消',away(()=>by('lineOpen').click()),'選單'],
  ['看圖核對','畫完就檢查 有沒有照做 核對',away(()=>openSettings('drawBox')),'設定，自動做的事'],['沒畫到就再畫一張','自動補畫 幾次 重畫',away(()=>openSettings('drawBox')),'設定，自動做的事'],['壞掉的圖馬上重畫','全黑 雜訊 單色',away(()=>openSettings('drawBox')),'設定，自動做的事'],
  ['先補寫','打字停下來 預先',away(()=>openSettings('drawBox')),'設定，自動做的事'],['補寫後先校對','校對描述 比對 檢查 寫錯 改正',away(()=>openSettings('drawBox')),'設定，自動做的事'],['中英對照','翻譯 英文',away(()=>openSettings('drawBox')),'設定，自動做的事'],
  ['模型','語言模型 補寫模型 讀圖 保留多久 顯存 思考強度 下載',away(()=>openSettings('modelBox')),'設定'],['備份','還原 自動備份',away(()=>openSettings('backupBox')),'設定'],['從手機連線','Tailscale 手機 網址',away(()=>openSettings('phoneBox')),'設定'],['動畫','開發用 其他設定',away(()=>openSettings('settingsMore')),'設定'],
  ['圈一塊','局部 選區 遮罩 姿勢 照片的姿勢 只改一部分',away(()=>part('regionPanel')),'改圖時'],['參考圖','第二張圖 參考圖用途 只借風格 改原圖 學畫風 學姿勢 加進去 底圖 固定底圖',away(()=>part('drop1')),'改圖時'],['分析圖片','風格分析 描述 中英分析 分析重點 寫成文字',away(()=>part('insight')),'改圖時'],
  ['放大精修','放大 變大 高解析',away(()=>deed('放大精修')),'圖片的「⋯」'],['去背','透明 只留主體',away(()=>deed('去背')),'圖片的「⋯」'],['延伸畫面','擴圖 外圍 變寬',away(()=>deed('延伸到')),'圖片的「⋯」'],['從原圖改','重新改',away(()=>deed('從原圖改')),'圖片的「⋯」'],['診斷','改不好 找原因',away(()=>deed('診斷')),'圖片的「⋯」'],
 ].map(([name,also,go,where])=>({name,also,go,where}));
 // These need a picture. Without one it says so.
 function part(id){if(!slots[0]){toast('先打開一張圖，或按「加圖片」。');return;}studio.make(true);refsOpen=true;foldRefs();const box=by(id);if(box.localName==='details')box.open=true;}
 function deed(name){
  const j=data.jobs.find(x=>x.id===studio.current()&&x.result);
  if(!j||studio.home()){toast('先打開一張圖。');return;}
  openImagePreview(j,by('moreOpen'),()=>studio.pictures(placeOf(j)));
  noctqDesk.large(name);
 }
 function show(text){
  const box=by('findSaid'),found=finds(PLACES.filter(x=>!x.go.gone?.()),text);if(by('findSetting').value!==text)by('findSetting').value=text;
  box.hidden=!text.trim();box.closest('.sheet').classList.toggle('finding',!box.hidden);
  box.replaceChildren(...(found.length?found.map(x=>{const b=btn('',()=>x.go(),'found-way');b.append(node('strong','',x.name),node('small','',x.where));return b;}):[node('p','quiet','沒有這個名字。換一個說法試試。')]));
 }

 function wire(){
  for(const [id,name] of [['seedLasts','noctq.seedLasts'],['backdropLasts','noctq.backdropLasts']])for(const b of by(id).children){
   const mark=()=>{for(const x of by(id).children)x.setAttribute('aria-pressed',String(x.dataset.lasts===LASTS[id]));};mark();
   b.onclick=()=>{LASTS[id]=b.dataset.lasts;keep(name,LASTS[id]);mark();};
  }
  by('setUsual').onclick=usual;by('findSetting').oninput=()=>show(by('findSetting').value);
  by('findSetting').onkeydown=e=>{if(e.key!=='Enter'||e.isComposing)return;e.preventDefault();by('findSaid').querySelector('button')?.click();};
  by('exampleMenu').addEventListener('toggle',()=>{if(!by('exampleMenu').open)show('');});
  new MutationObserver(()=>{if(by('setBox').hidden)more=false;}).observe(by('setBox'),{attributes:true,attributeFilter:['hidden']});
 }
 return Object.freeze({draw,pace,picks,spent,left,usual,wire,PLACES});
})();
