'use strict';
/* What the sentence itself says about how it is drawn, such as 直式 or 四張圖. The line below the words follows it, and the settings of the person stay as they are.
   Read before board.js, whose names it uses only when it is called. */
const noctqPlan=(()=>{
 // BEGIN PURE
 // A setting counts only when a whole piece of the sentence consists of such words. So 四張椅子, 牆上有海報 and 水彩筆 change nothing.
 const NUMBERS={一:1,二:2,兩:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10};
 const SHAPES={手機桌布:'9:16',限時動態:'9:16',限動:'9:16',直式:'3:4',直的:'3:4',頭像:'1:1',大頭貼:'1:1',正方形:'1:1',方形:'1:1',電腦桌布:'16:9',橫式:'16:9',橫的:'16:9',海報:'2:3'};
 const BACKS={透明背景:'none',背景透明:'none',去背:'none',無縫圖樣:'tile',無縫圖案:'tile'};
 const CLEAR=/^(?:手機桌布|電腦桌布|直式|橫式|限時動態|限動)$/; // Words for nothing but a shape.
 const THINGS=/^(?:直的|橫的|方形|正方形)$/; // A cake may be 方形.
 const longest=all=>[...all].sort((a,b)=>b.length-a.length).map(x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|');
 const ORDER='請|幫我|給我|我要|想要|來|要|用|畫成|畫出|做成|整張|整張圖|改成|換成|畫';
 // names: the styles that can be meant, as [{name,key,own}].
 function grammar(names){
  const words=new Map();for(const x of names){if([...x.name].length<2)continue;if(!words.has(x.name))words.set(x.name,x);const short=!x.own&&/^...畫$/.test(x.name)?'':!x.own&&/^..畫$/.test(x.name)?x.name.slice(0,2):'';if(short&&!words.has(short))words.set(short,{...x,short:true});}
  const style=words.size?'(?:('+longest(words.keys())+')(畫風|風格|風)?)?':'()()';
  return {words,piece:new RegExp('^((?:'+ORDER+')*)(?:([一二兩三四五六七八九十]|\\d{1,3})張)?(?:圖|圖片)?的?('+longest(Object.keys(SHAPES))+')?的?'+style+'的?('+longest(Object.keys(BACKS))+')?的?(圖片|圖|畫面|構圖|版面|畫)?$')};
 }
 const SIZE=/^(?:請|幫我|給我|畫成|畫|做成|用|要|尺寸|大小)*(\d{3,4})\s*[×xX*＊]\s*(\d{3,4})\s*(?:像素|px)?(?:的?圖)?$/,RATIO=/^(?:請|幫我|給我|畫成|畫|做成|用|要|比例)*(\d{1,2})\s*[:：]\s*(\d{1,2})(?:的?(?:比例|圖|構圖|畫面))?$/;
 function meaning(t,g){
  let m=SIZE.exec(t);if(m)return {shape:m[1]+'x'+m[2]};
  m=RATIO.exec(t);if(m)return {shape:m[1]+':'+m[2]};
  m=g.piece.exec(t);if(!m)return null;
  const [,order,count,shape,style,suffix,back,picture]=m;if(!count&&!shape&&!style&&!back)return null;
  const look=style&&g.words.get(style),out={};
  if(count&&!order&&!picture&&!/張圖/.test(t)&&!(shape&&CLEAR.test(shape)))return null; // 一張油畫 hangs on a wall.
  if(count&&(NUMBERS[count]??+count)<1)return null;
  if(shape&&THINGS.test(shape)&&!picture&&!/畫成|整張/.test(order)&&!count&&!style)return null;
  if(look&&(look.own||look.short)&&!suffix&&!(look.short&&picture==='畫'))return null; // A name of one's own may be the name of a thing.
  if(count)out.count=NUMBERS[count]??+count;if(shape)out.shape=SHAPES[shape];if(look)out.style=look.key;if(back)out.backdrop=BACKS[back];
  out.weak=!order&&!suffix&&!picture&&!!(style||shape&&!CLEAR.test(shape));return out;
 }
 // {shape,count,style,backdrop,pieces}. The last word of a kind counts. limit: only so much of the text is the person's own.
 function read(text,names=[],limit=text.length){
  const g=grammar(names),parts=[],out={pieces:[]};
  for(const m of text.matchAll(/[^，。、,；;！!？?\n]+/g)){
   const whole=m[0],lead=whole.length-whole.trimStart().length,from=m.index+lead,t=whole.trim();if(!t||from+t.length>limit)continue;
   const list=text[m.index-1]==='、'||text[m.index+whole.length]==='、';
   if(meaning(t,g))parts.push({from,text:t,list});
   else for(const w of t.matchAll(/\S+/g))parts.push({from:from+w.index,text:w[0],list});
  }
  const found=parts.map(p=>({...p,sets:meaning(p.text,g)}));
  // In 鉛筆、水彩、紙 the word is one of the things. In 直式、水彩 it is not.
  const plain=found.some(p=>p.list&&!p.sets);
  for(const p of found){
   if(!p.sets||p.list&&p.sets.weak&&plain)continue;const {weak,...sets}=p.sets;
   Object.assign(out,sets);out.pieces.push({from:p.from,to:p.from+p.text.length,text:p.text,...sets});
  }
  return out;
 }
 // The words for the model, without the pieces that are settings. A number stays, for nobody measured yet what leaving it out does. Never nothing: 畫一張海報 is drawn as it was typed.
 function without(text,pieces){
  const gone=pieces.filter(p=>p.count===undefined).sort((a,b)=>a.from-b.from);if(!gone.length)return text;
  let out='',at=0;
  for(const p of gone){out+=text.slice(at,p.from);at=p.to;const next=(/(?:^|[。！!？?\n])\s*$/.test(out)?/^[\s，、,；;。！!？?]+/:/^[\s，、,；;]+/).exec(text.slice(at));if(next)at+=next[0].length;else out=out.replace(/[\s，、,；;]+$/,'');}
  out=(out+text.slice(at)).trim();return /[\p{L}\p{N}]/u.test(out)?out:text;
 }
 // What stands in 「」 is written into the picture.
 const letters=text=>[...text.matchAll(/「([^「」\n]{1,40})」/g)].map(m=>m[1]);
 // Words that were written, and changed by hand after that. put: what the person wrote there, in his own clauses. gone: something is not there any more, or stands there in other words.
 const clausesOf=text=>text.split(/[，。,；;！!？?\n]+|\.(?=\s|$)/).map(x=>x.trim()).filter(Boolean);
 function changes(was,now){
  const a=clausesOf(was),b=clausesOf(now),same=Array.from({length:a.length+1},()=>Array(b.length+1).fill(0)),put=[];let gone=false;
  for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--)same[i][j]=a[i]===b[j]?1+same[i+1][j+1]:Math.max(same[i+1][j],same[i][j+1]);
  for(let i=0,j=0;i<a.length||j<b.length;)
   if(i<a.length&&j<b.length&&a[i]===b[j]){i++;j++;}
   else if(j===b.length||i<a.length&&same[i+1][j]>=same[i][j+1]){gone=true;i++;}
   else put.push(b[j++]);
  return {put,gone};
 }
 // What the other pictures of a batch are written from: his sentence with what he added, or all that stands in the box. The writer says his sentence in words of its own.
 // So nobody can tell whether a clause that he changed or took out is said in the sentence too, and then the two would contradict each other: 白天的海邊, and 深夜只有月光.
 function request(from,was,now){
  const {put,gone}=changes(was,now);if(!from||gone)return now;if(!put.length)return from;
  const chinese=/[\u3400-\u9fff]/.test(from+put[0]);return from.replace(/[\s。．.，,；;]+$/,'')+(chinese?'。':'. ')+put.join(chinese?'，':', ')+(chinese?'。':'.');
 }
 // The same for the words of a look. There is no sentence, so only his own clauses go along. before: those from before the last writing. They count as long as they stand there.
 function wishes(before,was,now){
  const {put}=changes(was,now),here=clausesOf(now);return [...clausesOf(before??'').filter(x=>here.includes(x)&&!put.includes(x)),...put].join('，');
 }
 // END PURE

 const by=id=>document.getElementById(id),KEPT='noctq.plan.over';
 let over={},memo=null;try{over=Object(JSON.parse(localStorage.getItem(KEPT)));}catch{}
 const keepOver=()=>{try{localStorage.setItem(KEPT,JSON.stringify(over));}catch{}};
 const names=()=>artAllowed()?[...looks.map(x=>({name:x.name,key:'s:'+x.id})),...[GAME_LOOK,...ownLooks].map(x=>({name:x.name,key:'m:'+x.name,own:true}))]:[];
 // Everything the sentence says, whether it counts or not. Words that the writer added are no wish of the person.
 function heard(){
  const text=prompt.value,news=usesText(),own=written?written.own??0:text.length,key=[text,news,own,looks.length,ownLooks.map(x=>x.name).join('/'),artAllowed(),aspect.options.length,!!ownLimits].join('\n');
  if(memo?.key===key)return memo;
  const all=read(text,news?names():[],own),fits=v=>v.includes('x')?!!ownLimits&&!!ownSize(v,ownLimits):[...aspect.options].some(o=>o.value===v);
  // A change keeps the shape, the look and the background of its picture. Only the number is read.
  all.pieces=all.pieces.map(p=>news?p.shape!==undefined&&!fits(p.shape)?null:p:p.count!==undefined?{from:p.from,to:p.to,text:p.text,count:p.count}:null).filter(Boolean).filter(p=>!(p.count>limits.count));
  const said={};for(const p of all.pieces)for(const what of ['shape','count','style','backdrop'])if(p[what]!==undefined)said[what]={value:p[what],word:p.text};
  memo={key,said,pieces:all.pieces};
  if(news&&!written){let left=false;for(const what in over)if(!said[what]){delete over[what];left=true;}if(left)keepOver();} // The word is gone, so its next one counts again.
  return memo;
 }
 // What the sentence decides now. A choice by hand wins over a word until the word is gone.
 const now=what=>{const x=heard().said[what];return x&&!over[what]?x.value:undefined;};
 const word=what=>now(what)===undefined?'':heard().said[what].word;
 function tap(what){if(heard().said[what]&&!over[what]){over[what]=true;keepOver();}}
 const words=text=>text===prompt.value.trim()?without(text,heard().pieces.map(p=>({...p,from:p.from-lead(),to:p.to-lead()}))):text,lead=()=>prompt.value.length-prompt.value.trimStart().length;

 // ---- the line below the words: what will be added to them
 let added='';const shownWords=text=>text.replace(/^[\s，、。,.;；]+/,'').trim(); // It goes on after the sentence, often with a comma.
 function adds(){
  const box=by('addsRow'),said=prompt.value.trim(),writes=usesText()&&!!said&&writesDetails(),ready=writes&&aheadReady()&&!!ahead.text,inside=usesText()?letters(said.slice(0,written?written.own??0:said.length)):[],gaps=artNow()?.gaps??[];
  added=ready?ahead.text:'';
  const anew=ready&&ahead.anew,busy=writingWords,done=usesText()&&!!said&&!!written&&reviewed(); // done: the box holds a written text, which can be written again.
  const line=busy?'正在寫，還不會開始畫…':[inside.length&&'畫面上會寫：'+inside.join('、'),gaps.length&&'畫風的空格會自己補：'+gaps.join('、'),ready?(anew?'會改寫成：':'會補上：')+shownWords(added).replace(/\s+/g,' '):writes&&(ahead.going?'正在想要寫什麼…':'會補上細節，輪到時才寫'),done&&!writes&&'不滿意？告訴它怎麼改'].filter(Boolean).join(' · ');
  const can=writes||done,page=by('addsDialog');box.hidden=!line;
  // What was written is there to be checked: it stands in the box as a card with its first lines, also while the keyboard is open and on a low screen.
  box.classList.toggle('ready',ready&&!busy);by('addsHead').hidden=!ready||busy;by('writeFirst').hidden=by('addsFirst').hidden=!writes||ready||busy||ahead.going||by('writePreview').disabled;
  if(by('addsSays').textContent!==line)by('addsSays').textContent=line;by('addsOpen').disabled=!can;by('addsOpen').setAttribute('aria-expanded',String(page.open));if(!can&&page.open)page.close();
  // The whole text has a page of its own. Below a sentence there is no room to read it on a phone.
  const put=(id,text)=>{if(by(id).textContent!==text)by(id).textContent=text;by(id).hidden=!text;};
  by('addsPut').parentElement.hidden=!writes&&!done;for(const id of ['addsPut','addsNone'])by(id).hidden=!writes;by('addsGo').hidden=!ready&&!done;by('addsGo').disabled=by('submit').disabled;by('addsHintRow').hidden=!ready&&!done;by('addsRewrite').disabled=by('writePreview').disabled;
  put('addsTitle',busy?'正在寫…':writes?anew?'會改寫成這樣':'會補上的字':'寫好的字');
  const from=writes?said:written?.from??'';put('addsAsked',from&&from!==said||writes?'你寫的：'+from:'');
  put('addsEach',usesText()&&(countNow()??1)>1&&varies()&&varyWords.checked?'這是第 1 張的字。其他每張另外寫，畫的時候點上面的進度，再點圖就能看。':'');
  put('addsText',ready?shownWords(added):writes?ahead.going?'正在想要寫什麼…':'輪到這張時，模型會先補上光線、構圖和材質再畫。想先看，按「先寫好」。':said);
  by('addsPut').textContent=ready?'改這些字':'先寫好';by('addsPut').disabled=!ready&&by('writePreview').disabled;by('addsOther').hidden=!ready||testSeed.value!=='';
 }
 function wire(){
  const page=by('addsDialog');by('addsOpen').onclick=()=>{adds();page.showModal();adds();by('addsMore').scrollTop=0;};page.addEventListener('close',adds);
  by('addsFirst').onclick=()=>by('writePreview').click();by('writeFirst').onmousedown=e=>e.preventDefault();by('writeFirst').onclick=()=>{prompt.blur();by('writePreview').click();}; // The keyboard goes, and what is written has the room. Not before the press is over: the button goes with it.
  by('addsGo').onclick=()=>{page.close();by('submit').click();};
  by('addsPut').onclick=()=>{
   if(!added){by('writePreview').click();return;}
   const own=ahead.anew?'':prompt.value.trim(),full=own+added;page.close();replacePrompt(full,'寫好的字放進來了，可以改。會照這段畫。',{text:full,look:false,own:own.length,from:prompt.value.trim()});caret();
  };
  const again=()=>{const hint=by('addsHint').value.trim();if(hint&&!by('addsRewrite').disabled)void rewriteWith(added?(ahead.anew?added:prompt.value.trim()+added):prompt.value,hint);};
  by('addsRewrite').onclick=again;by('addsRewrite').addEventListener('mousedown',x=>{if(document.activeElement===by('addsHint'))x.preventDefault();}); // What folded away must not move the button.
  by('addsHint').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();again();}};
  by('addsOther').onclick=()=>{ahead.other=true;ahead.ready=-1;planAhead(0);adds();};
  by('addsNone').onclick=()=>{page.close();const box=by('writeDetails');box.checked=false;box.onchange();toast('這句和之後的新圖都不補寫。',()=>{box.checked=true;box.onchange();},'照常補寫');};
 }
 return Object.freeze({now,word,tap,words,adds,wire,read,without,letters,changes,request,wishes});
})();
