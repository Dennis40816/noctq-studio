// The conversation beside the canvas. A question goes to a large model through POST /api/talk, and the answer comes back word by word.
// This browser keeps the conversations that it has made, and the workbench gets a copy of them. So the phone and the computer show the same, see shared.js and app/noctq_shared.py.
'use strict';
// BEGIN PURE
// An answer is read as the Markdown that language models write, and becomes a tree: a text, or [tag, children, attributes].
// open: more words follow. A mark without its end counts already, so nothing changes its look when the end arrives.
function inlineOf(text,open=false){
 const out=[];let at=0;
 for(const m of text.matchAll(/`([^`\n]+)`|(\*{2,3})(?=[^\s*])((?:[^*\n]|\*(?!\*))+?)(?<=\S)\2|(?<![\w*])\*([^\s*](?:[^*\n]*[^\s*])?)\*(?![\w*])/g)){
  if(m.index>at)out.push(text.slice(at,m.index));
  out.push(m[1]?['code',[m[1]]]:m[2]?['strong',inlineOf(m[3])]:['em',[m[4]]]);at=m.index+m[0].length;
 }
 let rest=text.slice(at);
 if(open){
  rest=rest.replace(/[*`]+$/,'');
  const m=/(`|\*\*)(\S[^\n`]*)$/.exec(rest);
  if(m){if(m.index)out.push(rest.slice(0,m.index));out.push(m[1]==='`'?['code',[m[2]]]:['strong',[m[2]]]);rest='';}
 }
 if(rest)out.push(rest);
 return out;
}
const FENCE=/^(\s*)(`{3,}|~{3,})\s*([^`]*)$/,HEADING=/^\s{0,3}(#{1,6})\s+(.+)$/,isRule=line=>/^(?:-{3,}|\*{3,}|_{3,})$/.test(line.replace(/\s+/g,''));
const QUOTE=/^\s{0,3}(?:>\s?)+/,ITEM=/^(\s*)([-*+•]|\d{1,3}[.)])\s+(.*)$/,COLUMNS=/^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
function blocksOf(text,open=false){
 const lines=text.split(/\r?\n/),out=[];
 // A last line of nothing but marks waits for its words. It could still become a list, a heading or a table. Inside of code it is what it is.
 const all=lines.length-(open&&/^(?:[-*+#>|`~:\s]+|\s*\d{1,3}[.)]?)$/.test(lines.at(-1))?1:0);
 const cells=line=>line.trim().replace(/^\||\|$/g,'').split(/(?<!\\)\|/).map(c=>c.trim().replaceAll('\\|','|').replace(/<br\s*\/?>/gi,'\n'));
 const table=i=>lines[i].includes('|')&&(i+1<all?lines[i+1].includes('|')&&COLUMNS.test(lines[i+1]):open&&/^\s*\|/.test(lines[i]));
 const starts=i=>FENCE.test(lines[i])||HEADING.test(lines[i])||isRule(lines[i])||QUOTE.test(lines[i])||ITEM.test(lines[i])||table(i);
 for(let i=0;i<all;){
  const from=i,line=lines[i];let m,block;
  if(!line.trim()){i++;continue;}
  if(m=FENCE.exec(line)){
   const end=new RegExp('^\\s*'+m[2][0]+'{'+m[2].length+',}\\s*$'),inside=[];
   // Some models write the end behind the last words, and not on a line of its own.
   const loose=new RegExp('^(.*[^\\s'+m[2][0]+'])'+m[2][0]+'{'+m[2].length+',}\\s*$');let short=null;
   for(i++;i<lines.length&&!end.test(lines[i])&&!short;i++){short=loose.exec(lines[i]);if(short?.[1].includes(m[2]))short=null;inside.push((short?short[1]:lines[i]).replace(new RegExp('^\\s{0,'+m[1].length+'}'),''));}
   block={kind:'code',lang:m[3].trim(),text:inside.join('\n'),closed:!!short||i<lines.length};if(!short)i++;
  }else if(m=HEADING.exec(line)){block={kind:'heading',level:m[1].length,text:m[2].replace(/\s#+$/,'')};i++;}
  else if(isRule(line)){block={kind:'rule'};i++;}
  else if(QUOTE.test(line)){
   const inside=[];for(;i<all&&QUOTE.test(lines[i]);i++)inside.push(lines[i].replace(QUOTE,''));
   block={kind:'quote',blocks:blocksOf(inside.join('\n'))};
  }else if(table(i)){
   block={kind:'table',head:cells(line),rows:[]};
   for(i+=2;i<all&&lines[i].includes('|');i++)block.rows.push(cells(lines[i]));
  }else if(m=ITEM.exec(line)){
   const list=m=>({kind:'list',ordered:/\d/.test(m[2]),start:parseInt(m[2])||1,items:[]}),depth=m[1].length;block=list(m);
   for(;i<all;i++){
    const next=lines[i],n=ITEM.exec(next),last=block.items.at(-1);
    if(!next.trim()){ // A list goes on behind an empty line when the next one belongs to it.
     let k=i+1;while(k<all&&!lines[k].trim())k++;
     const after=k<all?ITEM.exec(lines[k]):null;
     if(k<all&&(after?after[1].length>depth+1||/\d/.test(after[2])===block.ordered:/^\s{2}/.test(lines[k]))&&!FENCE.test(lines[k])){i=k-1;continue;}
     break;
    }
    if(n&&!isRule(next)){
     if(n[1].length>depth+1&&last){last.list??=list(n);last.list.items.push({text:n[3]});continue;}
     if(/\d/.test(n[2])!==block.ordered)break;
     block.items.push({text:n[3]});continue;
    }
    if(i>from&&(starts(i)||!lines[i-1].trim()&&!/^\s{2}/.test(next)))break;
    const words=last.list?.items.at(-1)??last;words.text+='\n'+next.trim();
   }
  }else{
   const words=[];do words.push(lines[i++].trim());while(i<all&&lines[i].trim()&&!starts(i));
   block={kind:'words',text:words.join('\n')};
  }
  block.src=lines.slice(from,i).join('\n');out.push(block);
 }
 return out;
}
const PLAIN_CODE=/^(?:text|txt|plaintext|plain|prompt|markdown|md)?$/i; // Says nothing that a person needs to know.
// What a block of the answer has: the words of the picture, and what must not be seen in it. {text, avoid, only}. only: there is nothing but exclusions.
const partsIn=block=>{const text=block.text;if(!PLAIN_CODE.test(block.lang)&&outHead(block.lang)?.rest!=='')return {text,avoid:[]};const {avoid=[],...parts}=promptParts(text);return {text:parts.text,avoid,only:!parts.text&&!!avoid.length};};
// Exclusions can stand below their prompt: in a block of their own, or as a line or a list. They belong to the last prompt above them, or else to the first one below. When each stands above its own prompt, it is the next one below.
// The only list for several prompts, below the last one or above the first, is for all of them. So is one that says so itself: 兩個版本都不要出現.
const VERSION=/^[\s>*_`#•【[-]*((?:(?:版本|方案|[選选][項项]|[寫写]法|提示[詞词])\s?(?:[一二兩两三四五六七八九十]{1,2}|\d{1,2}|[A-H])|第[一二三四五六七八九十\d]{1,2}[個个版種种](?:版本|提示[詞词])?|(?:version|option|variation)\s?(?:\d{1,2}|[A-H])|prompt\s?\d{1,2})(?:\s?[（(][^（()）\n]{0,30}[)）])?)[\s*_】\]]*(?:[:：—–-]|$)[\s*_]*/i;
// A block with several versions becomes one block for each. What stands below all of them, behind a gap, is a list for all.
function versionsOf(block){
 if(block.kind!=='code'||!PLAIN_CODE.test(block.lang))return [block];
 const lines=block.text.split('\n'),starts=lines.flatMap((l,n)=>VERSION.test(l)?[n]:[]);if(starts.length<2)return [block];
 const last=lines.length-1-[...lines].reverse().findIndex(l=>outHead(l)),tail=last>starts.at(-1)+1&&last<lines.length&&!lines[last-1].trim()&&!lines.slice(0,last).some(l=>outHead(l))&&!promptParts(lines.slice(last).join('\n')).text?last:lines.length;
 return [[0,starts[0]],...starts.map((from,n)=>[from,starts[n+1]??tail]),[tail,lines.length]].map(([from,to],n)=>{
  const [head='',...rest]=lines.slice(from,to),title=VERSION.exec(head)?.[1]??'';return {...block,...title?{title}:{},text:[head.replace(VERSION,''),...rest].join('\n').trim(),src:block.src+'\n'+n};
 }).filter(b=>b.text);
}
function markPrompts(blocks,open=false){
 blocks=blocks.flatMap((b,at)=>open&&at===blocks.length-1?[b]:versionsOf(b));
 const marks=new Map(),prompts=[],lists=[],forAll=at=>blocks[at].text?.split('\n').some(l=>outHead(l)?.all)||callsOut(plainEnd(blocks[at-1]))&&SHARED.test(plainEnd(blocks[at-1]));
 blocks.forEach((b,at)=>{
  if(open&&at===blocks.length-1)return; // It is still written.
  if(b.kind==='next'){prompts.push(at);marks.set(at,{next:true,avoid:[...b.avoid??[]]});return;}
  const out=onlyOut(blocks,at);
  if(b.kind==='code'){marks.set(at,out?{text:'',avoid:out,only:true,near:''}:{...partsIn(b),near:''});if(!out&&(PLAIN_CODE.test(b.lang)||outHead(b.lang)))prompts.push(at);}
  const words=out??(b.kind==='words'&&!labelOf(b.text)?promptParts(b.text).avoid:null);if(words?.length)lists.push({at,words,all:forAll(at)});
 });
 const first=prompts[0],last=prompts.at(-1),alone=lists.length===1&&!prompts.some(at=>marks.get(at).avoid.length),ahead=lists.length>1&&lists[0].at<first&&lists.at(-1).at<last;
 for(const {at,words,all} of lists)for(const to of all||alone&&(at<first||at>last)?prompts:[(ahead?prompts.find(p=>p>at):prompts.findLast(p=>p<at))??first]){
  const into=marks.get(to);if(!into)continue;const had=new Set(into.avoid.map(w=>w.toLowerCase()));
  into.avoid=[...into.avoid,...words.filter(w=>!had.has(w.toLowerCase()))];into.near=at<to?'上面':'下面';
 }
 return blocks.map((b,at)=>{
  const said=marks.get(at);if(!said||said.next&&(!said.near||b.avoid))return b;
  return said.next?{...b,avoid:said.avoid,src:b.src+'\n'+said.avoid.join('、')}:{...b,said,src:b.src+(said.near?'\n'+JSON.stringify(said):'')};
 });
}
// The one prompt of an answer without a block. null: there is a block, or more than one could be meant. whole: nothing tells it apart from the rest.
const LEADS=/(?:提示[詞词]|prompt|這樣寫|这样写|寫成|写成|改成|改寫|改写|可以用|試試|试试|描述)[^。\n]{0,40}[:：][\s*_]*$/i,plainWords=text=>text.replace(/\*\*(.+?)\*\*/g,'$1').replace(/`([^`\n]+)`/g,'$1');
const ASIDES=/^(?:我|你|您|如果|要是|需要|希望|以上|上面|[說说]明|[備备][註注]|註|注[:：])/; // Such a paragraph speaks to the person.
function promptIn(blocks){
 const inner=b=>['code','next'].includes(b.kind)||b.kind==='quote'&&b.blocks.some(inner);if(!blocks.length||blocks.some(inner))return null;
 const said=b=>b.kind==='list'?b.items.map(i=>i.text):b.kind==='quote'?b.blocks.flatMap(said):(b.text??'').split('\n');if(blocks.flatMap(said).filter(l=>VERSION.test(l)).length>1)return null;
 const quoted=b=>b.kind==='quote'&&b.blocks.every(x=>x.kind==='words')?b.blocks.map(x=>x.text).join('\n\n'):null,labelled=text=>/[:：][\s*_】]*$/.test(labelOf(text))&&!isLabel(text.split('\n')[0]);
 const only=blocks.length===1&&(blocks[0].kind==='words'?blocks[0].text:quoted(blocks[0])),found=[],avoid=[];let lists=0,from=-1,until=-1;
 if(!only)blocks.forEach((b,at)=>{
  const line=plainEnd(blocks[at-1]),led=(isLabel(line)||LEADS.test(line))&&!callsOut(line),out=led&&b.kind==='words'&&promptParts(b.text).text?null:onlyOut(blocks,at);
  if(out){avoid.push(...out);if(out.length)lists++;if(from>=0&&until<0)until=at;return;}
  if(b.kind==='words'){
   const [first,...more]=b.text.split('\n'),lead=more.length&&(isLabel(first)||LEADS.test(first)),text=lead?more.join('\n'):labelled(b.text)||led&&!isLabel(b.text)&&!LEADS.test(b.text)?b.text:'';
   if(text){found.push(text);from=at;}
  }else if(b.kind==='quote'){const text=quoted(b);if(text&&(led||labelled(text)||isLabel(text.split('\n')[0])||onlyOut(blocks,at+1<blocks.length?at+1:at)))found.push(text);} // Many answers end with a sentence that is set apart like that.
  else if(b.kind==='list')for(const {text} of b.items){const out=promptParts(text);if(out.avoid&&!out.text)avoid.push(...out.avoid);else if(labelled(text))found.push(text);}
 });
 if(found.length>1||!found.length&&lists>1)return null;
 // Its paragraphs go on until the exclusions come, unless one of them speaks to the person.
 if(found.length&&until>from)for(const b of blocks.slice(from+1,until)){if(b.kind!=='words'||ASIDES.test(b.text)||explains(b.text)||isLabel(b.text)||callsOut(plainEnd(b)))break;found[0]+='\n\n'+b.text;}
 const {text='',avoid:own=[]}=found.length||only?promptParts(plainWords(found[0]??only)):{};
 return {text,avoid:[...new Set([...own,...avoid])],whole:!found.length&&!only};
}
function treeOf(block,open=false){
 const list=(x,open)=>[x.ordered?'ol':'ul',x.items.map((item,n)=>{
  const grows=open&&n===x.items.length-1;return ['li',[...inlineOf(item.text,grows&&!item.list),...(item.list?[list(item.list,grows)]:[])]];
 }),x.ordered?{start:String(x.start)}:{}];
 switch(block.kind){
  case 'code':{
   // Before somebody presses he sees what goes where. The buttons come from the page, see aim(). Copying gives the words as the model wrote them.
   const grows=open&&!block.closed,{text,avoid,only,near=''}=grows?{text:block.text,avoid:[]}:block.said??partsIn(block),own=only||!near,none=only&&!avoid.length;
   return ['div',[
    ['div',[['span',block.title?[block.title]:PLAIN_CODE.test(block.lang)?[]:[block.lang]],...(grows?[]:[['button',['複製'],{type:'button',class:'text-action','data-do':'copy'}]])],{class:'code-head'}],
    ...only&&!none?[]:[['pre',[text||block.text]]],
    ...avoid.length?[['div',[['b',['不要出現']],['p',own?[avoid.join('、')]:[near+'寫的會一起放：'+avoid.join('、')]]],{class:'code-out'}]]:[],
    ...grows||none||text.startsWith('=')?[]:[['div',[],{class:'code-go'}]]],{class:'code','data-raw':block.text,'data-avoid':avoid.join('、')}];
  }
  case 'next':return nextTree(block); // The new prompt of a diagnosis, see diagnose.js.
  case 'heading':return [block.level<3?'h3':'h4',inlineOf(block.text,open)];
  case 'rule':return ['hr',[]];
  case 'quote':return ['blockquote',block.blocks.map((b,n)=>treeOf(b,open&&n===block.blocks.length-1))];
  case 'table':return ['div',[['table',[['thead',[['tr',block.head.map(c=>['th',inlineOf(c)])]]],['tbody',block.rows.map(r=>['tr',block.head.map((_,n)=>['td',inlineOf(r[n]??'')])])]]]],{class:'table'}];
  case 'list':return list(block,open);
  default:return ['p',inlineOf(block.text,open)];
 }
}
// Who uses the card, in one line above the text box. It is said before somebody sends, and nothing is refused.
function cardLine({offline,running,ending,outside,lease,loaded,seconds}){
 if(running)return {text:''};
 if(offline)return {text:'連不上工作台，正在重連。'};
 const own=!!lease?.mine,busy=lease?.state==='busy',where=own?'':'「'+(lease?.environment||'其他')+'」環境';
 if(outside)return {text:outsideText(outside,own&&lease.state!=='free'),warn:true,...(outside.model?{button:'請它讓出'}:{})};
 if(!lease)return {text:''};
 if(busy&&lease.task==='train')return {text:own?'正在訓練畫風。送出後，訓練會先讓出顯卡。':where+'正在訓練，要等它練完。'};
 if(busy&&lease.task==='chat')return {text:'其他程式正在問模型，送出後排在它後面。'};
 if(busy&&lease.task==='talk')return {text:ending?'剛才那一題正在收尾，送出後排在它後面。':'另一題還沒結束，送出後排在它後面。'};
 // Our own check of a picture and the words written ahead make way at once.
 if(busy&&!(own&&['look','ahead'].includes(lease.task)))return {text:where+'正在'+(TASK_NAMES[lease.task]??'使用顯卡')+'，送出後排在它後面。'};
 const kept=lease.state==='warm'&&own&&['talk','chat'].includes(lease.kept),button=kept?{button:'放開顯示卡'}:{};
 if(kept&&loaded)return {text:'模型已載入，會馬上回答。',...button};
 return {text:'要先載入模型，約 '+formatDuration(roundLeft(seconds))+'。',...button}; // Another model may still be there.
}
// What stands in the place of the answer until its first word. seconds: how long it has been so. usual: the last loading of this model.
function waitWords(state,seconds,usual){
 const long=seconds>=5?'已 '+formatDuration(seconds):'';
 switch(state?.state){
  case 'wait':return /^正在/.test(state.text??'')?{title:state.text,detail:long}:{title:'排隊中',detail:state.text??''};
  case 'lost':return {title:'連線斷了，正在接回去',detail:'電腦上會繼續回答'};
  case 'load':return {title:state.text||'正在載入模型',detail:seconds<usual?'約剩 '+formatDuration(roundLeft(usual-seconds)):'比平常久一點',part:Math.min(.97,seconds/usual)};
  case 'read':return {title:'正在讀你的問題',detail:long};
  case 'think':return {title:'正在思考',detail:long};
  default:return {title:'正在準備',detail:long};
 }
}
// How an answer ended, when there is something to say about it.
function endNote({answer,end,error,detail,full,think},last=true){
 if(end==='error')return (error||'這次沒有寫出答案。')+(detail?'\n模型的程式說：'+detail:'');
 if(end==='stopped')return '已停止';
 if(end==='waits')return ''; // That stands below the question.
 if(end==='cutin')return answer?'你打岔了，寫到這裡停住。':'還沒回答，會和下一句一起回答。';
 if(end==='next')return '這一句還沒送出。';
 if(end==='cut')return answer?'連線中斷，只收到一部分。':'連線中斷了，沒有收到回答。';
 if(!answer)return think&&end==='length'?'想到長度上限，還沒寫出答案。請選低一點的思考強度，再問一次。':'這次沒有寫出答案。';
 return [end==='length'?'寫到長度上限就停了，可以說「繼續」。':'',last&&full>.8?'這段對話快滿了。放不下時，較早的圖會先改成只附文字，並寫在問題下面。':''].filter(Boolean).join('\n');
}
// END PURE

function createTalk(){
 const panel=el('talk'),log=el('talkLog'),box=el('talkText'),form=el('talkForm'),opener=el('talkOpen'),model=el('talkModel'),desktop=el('desktop'),down=el('talkDown');
 const make=(tag,cls='',text='')=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e;};
 const fresh=()=>({id:crypto.randomUUID(),changed:0,turns:[]}); // A turn: id, question, pictures, told, model, think, answer, end, error, full. fit, lost: what stayed out. A diagnosis has shown, topic, about, shots, bare, cast, now and group too.
 let now=fresh(),run=null,pictures=[],views=new Map(),urls=[],ended=null,waits=[],whole=false,place=0,painting=0,due=0,composedAt=0,listing=0,adding=Promise.resolve(),pending=0,misses=0,pressed=null;
 const read=(from,key)=>{try{return JSON.parse(from.getItem(key))}catch{return null}},write=(to,key,value)=>{try{to.setItem(key,JSON.stringify(value))}catch{}};
 const covered=()=>imagePreview.open||['styleAnswer','history'].some(id=>!el(id).hidden),seen=()=>!panel.hidden&&!covered();
 const calm=()=>matchMedia('(prefers-reduced-motion: reduce)').matches||document.documentElement.classList.contains('motion-off');
 const LOADS='noctq.talkLoad',usual=()=>read(localStorage,LOADS)?.[model.value]||40;

 // Where the next words go. On a phone the keyboard would come up over the answer.
 const back=()=>{if(hasKeys.matches)caret(box);};

 // ---------- what is kept in this browser ----------
 // Another tab can have the same conversation. So a turn is written by itself, and what the others added stays and is shown here too.
 // changed: the version of the record that this tab knows. live: turns whose newest words are here and not in the store yet.
 // A tab holds the lock of the turn that it answers (own), so the others know that nothing was cut off (away).
 const tabs=new BroadcastChannel('noctq.talk'),LOCK='noctq.talk.',live=new Set(),own=new Set(),away=new Set();
 const unsaved=new Map(); // Conversations that the browser did not store. They are in the list as long as the page is there.
 let opened=null,warned=false,listed='';
 async function store(mode,job){
  opened??=new Promise((ok,bad)=>{
   const r=indexedDB.open('noctq.talk',1);
   r.onupgradeneeded=()=>r.result.createObjectStore('talks',{keyPath:'id'});r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);
  }).catch(e=>{opened=null;throw e;});
  const t=(await opened).transaction('talks',mode),r=job(t.objectStore('talks'));
  return new Promise((ok,bad)=>{t.oncomplete=()=>ok(r?.result);t.onabort=t.onerror=()=>bad(t.error);});
 }
 const brief=job=>Promise.race([job,new Promise(ok=>setTimeout(ok,2000))]); // A store that does not answer must not hold a question back.
 const named=talk=>{talk?.turns.forEach((t,i)=>{t.id??=talk.id+'.'+i;});return talk;}; // An older record has no names in it.
 // True when it is stored. gone: the turn was taken back.
 async function keep(talk,turn,gone=false){
  let kept,others=false;share(talk,turn,gone);
  if(!gone&&!storable(turn)){live.add(turn);return true;} // The workbench has it. Its pictures are still on their way to this browser.
  try{
   await store('readwrite',s=>{
    const r=s.get(talk.id);
    r.onsuccess=()=>{
     const there=named(r.result),turns=[...(there??talk).turns];
     for(const t of new Set([...talk.turns.filter(t=>live.has(t)&&storable(t)),turn])){
      const at=turns.findIndex(x=>x.id===t.id);
      if(t===turn&&gone){if(at>=0)turns.splice(at,1);}else if(at<0)turns.push(t);else turns[at]=t;
     }
     others=!!there&&there.changed!==talk.changed;kept={id:talk.id,changed:Math.max(Date.now(),(there?.changed??0)+1),turns:inOrder(turns),...(talk.store&&talk.turns.every(t=>turns.includes(t)||turns.some(x=>x.id===t.id))?{store:talk.store,rev:talk.rev}:{})};
     if(turns.length)s.put(kept);else s.delete(talk.id);
    };
   });
  }catch{
   if(talk.turns.length)unsaved.set(talk.id,talk);else unsaved.delete(talk.id);
   if(!warned&&(!here()||pollingError)){warned=true;toastError('這個瀏覽器沒有存下對話，關掉分頁就會消失。');}
   return false;
  }
  unsaved.delete(talk.id);if(others)adopt(talk,kept);else talk.changed=kept.changed;
  tabs.postMessage(talk.id);return true;
 }
 function adopt(talk,kept){
  const ours=new Map(talk.turns.map(t=>[t.id,t])),newer=t=>t===run?.turn||t===run?.next||live.has(t);
  talk.turns=kept.turns.map(t=>{const mine=ours.get(t.id);ours.delete(t.id);if(mine&&!newer(mine)&&!t.earlier)delete mine.earlier;return !mine?t:newer(mine)?mine:Object.assign(mine,t,{pictures:storable(mine)?mine.pictures:t.pictures});});
  talk.turns.push(...[...ours.values()].filter(newer));talk.turns=inOrder(talk.turns);talk.changed=kept.changed;if(talk===now)show();
 }
 // Looks what the other tabs did with a conversation.
 async function meet(talk){
  const kept=named(await store('readonly',s=>s.get(talk.id)).catch(()=>null));
  if(kept?.changed>talk.changed)adopt(talk,kept);
  const theirs=await elsewhere();for(const t of talk.turns)if(theirs.has(t.id))follow(t);
  if(talk===now){for(const t of now.turns)draw(t);void resume();}
 }
 const look=()=>{if(now.turns.length)void meet(now);else if(!panel.hidden)void renderStart();};
 // The turns that another tab is answering now.
 async function elsewhere(){
  const all=(await navigator.locks?.query().catch(()=>null))?.held??[];
  return new Set(all.filter(l=>l.name.startsWith(LOCK)).map(l=>l.name.slice(LOCK.length)).filter(id=>!own.has(id)));
 }
 const freed=(turn,signal)=>navigator.locks.request(LOCK+turn.id,{mode:'shared',...(signal?{signal}:{})},()=>{});
 function follow(turn){if(away.has(turn.id))return;away.add(turn.id);void freed(turn).then(()=>{away.delete(turn.id);look();});}
 // What comes back lets go of the lock. free: only when no other tab has it, else null.
 const claim=({id},signal,free=false)=>new Promise((ok,bad)=>{
  if(!navigator.locks)ok(()=>{});
  else navigator.locks.request(LOCK+id,free?{ifAvailable:true}:{signal},lock=>lock?new Promise(free=>{own.add(id);ok(()=>{own.delete(id);free();});}):ok(null)).catch(bad);
 });
 tabs.onmessage=e=>{if(document.hidden)void noctqShared.again();if(e.data===now.id||!now.turns.length)look();};
 window.addEventListener('focus',look);
 // ---------- what the phone and the computer share ----------
 // Turns go to the workbench by themselves, see shared.js, and it keeps them in their order. A turn is shared when it is asked, when its answer has ended, and when it is taken back.
 // kept: what the workbench has of a turn, {store, rev, place, mark, names}. mark: how the turn was then, so one that changed later is known, also after a reload or an older version.
 // rev and store of a conversation: how far this page has read it there. heads: what the workbench says about every conversation.
 // Pictures of a turn are Blobs, or {name,w,h} as long as their bytes are not here. A conversation comes into the store of this browser when all of them are.
 const GONE='noctq.talkGone',owing=new Map(),facts=new WeakMap(),heads=new Map(),since=new Map();let taken=read(localStorage,GONE)??[],moving=[],moved=null,headsOf='',asking=null,wanted=[];
 const here=()=>noctqShared.on(),isBlob=b=>b instanceof Blob,storable=t=>t.pictures.every(isBlob);
 const busy=t=>t===run?.turn||t===run?.next;
 const markOf=t=>JSON.stringify(t===run?.turn?[t.ask,'cut',0,t.question?.length]:[t.ask,t.end,t.answer?.length??0,t.question?.length]);
 const known=t=>t.kept?.store===noctqShared.store(),owes=t=>!known(t)||t.kept.mark!==markOf(t);
 const inOrder=turns=>turns.map((t,i)=>[t,t.kept?.place??Infinity,i]).sort((a,b)=>a[1]===b[1]?a[2]-b[2]:a[1]-b[1]).map(x=>x[0]);
 // The name and the size of a picture, or undefined while they are found out.
 function fact(b){
  if(!isBlob(b))return b;
  if(!facts.has(b)){facts.set(b,undefined);void Promise.all([noctqShared.pictures.name(b),talkRoom.sizeOf(b)]).then(([name,[w,h]])=>({name,w,h}),()=>null).then(f=>{facts.set(b,f);noctqShared.touched();noctqShared.plan(0);});}
  return facts.get(b);
 }
 const learned=async turn=>{for(const b of turn.pictures)if(isBlob(b))while(fact(b)===undefined)await new Promise(ok=>setTimeout(ok,20));};
 // Its place in the outbox. gone: he took the question back.
 function share(talk,turn,gone=false){
  if(gone){owing.delete(turn);if(turn.ask){taken.push({id:turn.id,key:talk.id,ask:turn.ask,n:noctqShared.next(),was:turn.kept?.rev??0});write(localStorage,GONE,taken);}}
  else owing.set(turn,talk);
  noctqShared.plan(0);
 }
 function rowOf(talk,turn,old){
  const pictures=turn.pictures.map(fact);if(pictures.includes(undefined))return null;
  const {kept,id,sent,on,refused,...body}=turn,was=known(turn)?kept.rev:0,mark=markOf(turn);if(turn===run?.turn)Object.assign(body,{end:'cut',answer:''});
  if(sent?.mark!==mark||sent.was!==was)turn.sent={n:noctqShared.next(),was,mark,names:pictures.map(p=>p?.name??'')}; // What is sent once more has its old number.
  return {id,kind:'turn',key:talk.id,n:turn.sent.n,was,body:{...body,id,pictures:pictures.filter(Boolean)},...(old&&!known(turn)?{again:true,when:Math.max(1,Math.round(talk.changed))}:{})};
 }
 noctqShared.parts.push({
  rows(){
   const rows=taken.map(x=>({...x,kind:'turn',body:null}));
   for(const [turn,talk] of owing){if(!owes(turn)){owing.delete(turn);continue;}const row=rowOf(talk,turn,false);if(row)rows.push(row);}
   const talk=!run&&moving[0]; // The older conversations go one by one, and never while an answer is written.
   if(talk){const all=talk.turns.filter(t=>owes(t)&&!t.refused).map(t=>rowOf(talk,t,true));if(!all.length)void movedOne(talk);else if(!all.includes(null))rows.push(...all);}
   return rows;
  },
  answered(row,sent,out){
   if(!sent.body){taken=taken.filter(x=>x.id!==sent.id||x.n!==sent.n);write(localStorage,GONE,taken);return;}
   const talk=[...owing.values(),...moving].find(t=>t.turns.some(x=>x.id===sent.id&&x.sent?.n===sent.n)),turn=talk?.turns.find(x=>x.id===sent.id&&x.sent?.n===sent.n);if(!turn)return;
   turn.kept={store:out.store,rev:row.rev,place:row.now?.place??(turn.kept?.store===out.store?turn.kept.place:row.rev),mark:turn.sent.mark,names:turn.sent.names};
   if(row.at!==turn.id)rename(talk,turn,row.at); // Both devices asked it anew. Both are there.
   if(row.now&&!busy(turn)&&!sent.again&&(row.now.how||row.now.last!==noctqShared.writer())){apply(talk,row.now,true);if(!talk.turns.includes(turn))void keepAll(talk);if(talk===now&&!panel.hidden)show();}
   if(owing.has(turn)){if(!owes(turn))owing.delete(turn);void keepAll(talk,[turn]);}
  },
  refused(row){for(const [turn] of owing)if(turn.id===row.id)owing.delete(turn);for(const talk of moving)for(const t of talk.turns)if(t.id===row.id)t.refused=true;taken=taken.filter(x=>x.id!==row.id);},
  news(out,about){
   if(about.fresh||about.moved)heads.clear();headsOf=out.store;
   for(const h of out.talks)if(h.how)heads.delete(h.id),void forget(h.id);else{heads.set(h.id,h);if(h.ended)void forget(h.id);}
   if(out.talks.length||about.fresh)void store('readwrite',s=>s.put({id:HEADS,changed:0,turns:[],store:out.store,heads:[...heads.values()]})).catch(()=>{});
   const h=heads.get(now.id);if(h&&!h.ended&&(now.store!==out.store||h.rev>(now.rev??0)))void refresh();
   if(about.fresh||about.moved){void moveAll();if(unopened){const id=unopened;unopened='';if(!now.turns.length&&heads.has(id))void openTalk(id,true);}}
   listSoon();
  },
 });
 const HEADS='shared';let unopened=''; // unopened: the conversation that was open before a reload, when this browser does not have it.
 noctqShared.pictures.holders.push(async name=>{for(const talk of await talks())for(const t of talk.turns){const i=t.kept?.names?.indexOf(name)??-1;if(i>=0&&isBlob(t.pictures[i]))return t.pictures[i];}return null;});
 const talks=async()=>(await store('readonly',s=>s.getAll())).filter(t=>t.turns.length).map(named);
 function rename(talk,turn,id){const old=turn.id;turn.id=id;void store('readwrite',s=>{s.get(talk.id).onsuccess=e=>{const r=e.target.result,t=r?.turns.find(t=>t.id===old);if(t){t.id=id;s.put(r);}};}).catch(()=>{});}
 // What another device wrote goes into the conversation. An answer that is being written here stays as it is.
 // told: the answer to what this page wrote. It has the number of the row already, but not its words.
 function apply(talk,row,told=false){
  const turn=talk.turns.find(t=>t.id===row.id);if(!told&&turn&&known(turn)&&turn.kept.rev===row.rev)return;
  const kept={store:headsOf||noctqShared.store(),rev:row.rev,place:row.place};
  if(row.how){if(turn&&!busy(turn)){talk.turns.splice(talk.turns.indexOf(turn),1);owing.delete(turn);live.delete(turn);removed.add(turn.id);}return;}
  if(turn&&(busy(turn)||owing.has(turn)&&owes(turn))){turn.kept={...turn.kept,...kept};return;}
  if(turn?.ask===row.body.ask&&turn?.end==='cut'&&row.body.end==='cut'&&(turn.answer?.length??0)>(row.body.answer?.length??0)){turn.kept={...turn.kept,...kept};return;}
  const names=row.body.pictures??[],same=turn&&turn.pictures.length===names.length&&turn.pictures.every((b,i)=>!isBlob(b)||(turn.kept?.names?.[i]??facts.get(b)?.name)===names[i].name),next=turn??{};
  if(row.body.ask&&turn?.ask!==row.body.ask)since.set(row.body.ask,Date.now());
  const pictures=same?turn.pictures:names.map(p=>({...p}));for(const key of Object.keys(next))delete next[key];
  Object.assign(next,row.body,{id:row.id,pictures});next.kept={...kept,mark:markOf(next),names:names.map(p=>p.name)};if(!turn)talk.turns.push(next);live.add(next);
 }
 const removed=new Set(); // Turns that were taken back elsewhere, until the store of this browser has let go of them.
 // The turns that changed there since this page looked last. False when they could not be had.
 async function pull(talk){
  if(!here())return false;
  const at=noctqShared.store(),r=await fetch('/api/shared/talk/'+talk.id+'?'+new URLSearchParams({since:talk.store===at?talk.rev??0:0,store:at}),{cache:'no-store',signal:AbortSignal.timeout(15000)}).catch(()=>null);
  if(!r?.ok)return false;
  const out=await r.json();for(const row of out.turns)apply(talk,row);
  talk.turns=inOrder(talk.turns);talk.store=out.store;talk.rev=out.rev;talk.changed||=Date.parse(out.changed)||0;
  if(out.turns.length){void keepAll(talk);if(talk===now&&!panel.hidden)show();}
  return true;
 }
 async function refresh(){const talk=now;if(await pull(talk)&&talk===now){if(!talk.turns.length&&!run)render();else if(!panel.hidden&&!parted.has(talk.turns.at(-1)?.ask))void resume();}}
 // Into the store of this browser, when every picture is here. Until then the page has it, and the workbench.
 async function keepAll(talk,some=talk.turns.filter(t=>live.has(t)&&!busy(t))){
  if(!talk.turns.every(storable)||!some.length&&!removed.size)return;
  const gone=[...removed];await store('readwrite',s=>{s.get(talk.id).onsuccess=e=>{
   const there=named(e.target.result),turns=(there?.turns??[]).filter(t=>!gone.includes(t.id));
   for(const t of some){const {sent,...plain}=t,i=turns.findIndex(x=>x.id===t.id);if(i<0)turns.push(plain);else turns[i]=plain;}
   if(turns.length)s.put({id:talk.id,changed:there?.changed??talk.changed,turns:inOrder(turns),...(talk.turns.every(t=>turns.some(x=>x.id===t.id))?{store:talk.store,rev:talk.rev}:{})});else s.delete(talk.id);
  };}).then(()=>{for(const t of some)live.delete(t);for(const id of gone)removed.delete(id);},()=>{});
 }
 // Deleted on another device, or here. What was never sent stays.
 async function forget(id){
  const mine=[run?.talk,...waits.map(x=>x.talk)].some(t=>t?.id===id);if(mine||[...owing].some(([t,talk])=>talk.id===id&&owes(t)))return;
  if(now.id===id&&now.turns.length){const h=heads.get(id);now=fresh();if(!panel.hidden)render();else log.replaceChildren();if(h&&!ours.delete(id))toast('這段對話已經刪除。',()=>void deleted(id,false));}
  // What only this browser has goes there first, so that 復原 brings all of it. Then this is called again.
  const kept=named(await store('readonly',s=>s.get(id)).catch(()=>null));if(kept?.turns.some(owes)){leaving.add(id);void moveAll();return;}
  await store('readwrite',s=>s.delete(id)).catch(()=>{});
 }
 const ours=new Set(),leaving=new Set(); // ours: deleted here a moment ago. leaving: deleted, and something of it is still on its way to the workbench.
 async function tellTalk(id,what){
  const r=await fetch('/api/shared/talk/'+id,{method:'POST',headers:{...HEAD,...noctqShared.asks()},signal:AbortSignal.timeout(15000),body:JSON.stringify(what)}).catch(()=>null);
  if(!r?.ok){toastError(r?(await r.json().catch(()=>({}))).error||'沒有完成，請再試一次。':'連不上工作台，沒有改動這段對話。');return false;}
  await noctqShared.after(r);tabs.postMessage(id);return true;
 }
 const deleted=async(id,on)=>{if(on)ours.add(id);const done=await tellTalk(id,{deleted:on});listed='';if(!now.turns.length)void renderStart();return done;};
 // All of them at once. One press brings them back as long as the message stands there. One that is being answered stays.
 function sure(title,text,word,run){
  const dlg=el('purgeDialog');el('purgeTitle').textContent=title;el('purgeText').textContent=text;el('purgeConfirm').textContent=word;dlg.returnValue='cancel';
  dlg.addEventListener('close',()=>{if(dlg.returnValue==='purge')void run().finally(()=>{listed='';if(!now.turns.length)void renderStart();});},{once:true});dlg.showModal();
 }
 async function each(ids,what){
  const done=[];for(const id of ids){if(what.deleted)ours.add(id);if(!await tellTalk(id,what))break;done.push(id);}
  return done;
 }
 const clearAll=(some,kept)=>sure('清空所有對話','會刪掉 '+some.length+' 段對話和裡面的圖。刪掉後的幾秒內可以按「復原」，之後就拿不回來。'+(kept?'正在回答的 '+kept+' 段會留著。':''),'清空',async()=>{
  const shared=some.filter(t=>heads.has(t.id)).map(t=>t.id),here=some.filter(t=>!heads.has(t.id));
  for(const t of here)unsaved.delete(t.id);
  if(here.length)await store('readwrite',s=>{for(const t of here)s.delete(t.id);}).catch(()=>{});
  const gone=await each(shared,{deleted:true});for(const t of here)tabs.postMessage(t.id);
  if(gone.length+here.length)toast('已清空 '+(gone.length+here.length)+' 段對話。',()=>{back();void (async()=>{
   if(here.length)await store('readwrite',s=>{for(const t of here)s.get(t.id).onsuccess=e=>{if(!e.target.result)s.put(t);};}).catch(()=>{for(const t of here)unsaved.set(t.id,t);});
   await each(gone,{deleted:false});listed='';if(!now.turns.length)void renderStart();
  })();});
 });
 // Every conversation that this browser has and the workbench does not. One tab does it, the newest first, and what was moved stays here as it was.
 let more=false; // Somebody asked for it while it was busy.
 async function moveAll(){
  if(moved){more=true;return;}
  const work=async()=>{
   const all=(await talks().catch(()=>[])).map(talk=>({...talk,turns:talk.turns.filter(t=>!away.has(t.id)&&![...owing.keys(),run?.turn,run?.next].some(x=>x?.id===t.id))})).filter(talk=>talk.turns.some(owes)).sort((a,b)=>b.changed-a.changed);
   if(!all.length)return;moving=all;listSoon();void noctqShared.sync();await new Promise(ok=>{moved=ok;});
  };
  moved=()=>{};try{if(navigator.locks)await navigator.locks.request('noctq.shared.move',{ifAvailable:true},lock=>lock&&work());else await work();}finally{moved=null;}
  if(more){more=false;void moveAll();}
 }
 async function movedOne(talk){
  if(moving[0]!==talk)return;moving.shift();const marks=new Map(talk.turns.map(t=>[t.id,t.kept]));
  await store('readwrite',s=>{s.get(talk.id).onsuccess=e=>{const r=named(e.target.result);if(r){for(const t of r.turns)if(marks.get(t.id))t.kept=marks.get(t.id);s.put(r);}};}).catch(()=>{});
  if(now.id===talk.id)for(const t of now.turns)if(marks.get(t.id)&&!known(t))t.kept=marks.get(t.id);
  if(leaving.delete(talk.id)&&!talk.turns.some(t=>t.refused))void forget(talk.id);
  if(moving.length)noctqShared.plan(0);else moved?.();listSoon();
 }
 // The list follows the news, but not under a pointer that moves. After a tap a phone goes on saying that the finger is there.
 let pointed=0;for(const kind of ['pointermove','pointerdown'])log.addEventListener(kind,()=>{pointed=Date.now();});
 function listSoon(ms=0){clearTimeout(asking);asking=setTimeout(()=>{if(panel.hidden||now.turns.length)return;if(Date.now()-pointed<3000&&log.querySelector('.talk-row:hover')||log.querySelector('.talk-row :focus-visible'))return listSoon(1000);void renderStart();},ms);}
 async function openTalk(id,quiet=false){
  let talk=[run,...waits].find(x=>x?.talk.id===id)?.talk??named(await store('readonly',s=>s.get(id)).catch(()=>null))??{id,changed:0,turns:[]};const was=now;
  if(!talk.turns.length&&!(await brief(pull(talk))&&talk.turns.length)){if(!quiet)toast('連上工作台之後才看得到這段對話。');return false;}
  if(now!==was)return false;
  now=talk;if(panel.hidden)log.replaceChildren();else render();words.fit();return true;
 }
 // A picture whose bytes are not here yet. It comes from the workbench, the newest first, and takes its place then.
 function bringLater(p,done){wanted.push([p,done]);if(wanted.length===1)queueMicrotask(()=>{const all=wanted.reverse();wanted=[];for(const [p,done] of all)void noctqShared.pictures.bring(p.name).then(blob=>{facts.set(blob,{name:p.name,w:p.w,h:p.h});done(blob);});});}
 // The words in the box. Their key follows the conversation that is open.
 let composing=false;box.addEventListener('compositionstart',()=>{composing=true;});for(const kind of ['compositionend','blur'])box.addEventListener(kind,()=>{if(composing){composing=false;noctqShared.plan(0);}});
 // The conversation that is looked at, '' for the list, or null when the panel is closed. As long as the page starts, it is the one from before the reload.
 let starting=true;const looksAt=()=>now.turns.length?now.id:unopened||starting&&last?.id||(panel.hidden&&!(starting&&last?.open)?null:''),nameOf=x=>x.waits?.name??facts.get(x.blob)?.name;
 const words=noctqShared.addBox({
  name:'talk',line:'talkSay',mine:key=>key.startsWith('talk:'),within:node=>panel.contains(node),
  fits:row=>{const at=looksAt();return at===null||(row.key==='talk:new'?!at:row.key==='talk:'+at);}, // Nothing opens by itself under his eyes. The line says that there is a sentence.
  read(){
   if(owed||pending)return undefined;
   const all=pictures.map(x=>x.blob?fact(x.blob):x.waits);if(all.includes(undefined))return undefined;
   const has=all.map((f,i)=>f&&{...f,...(pictures[i].told?{told:pictures[i].told}:{}),...(pictures[i].of?{of:pictures[i].of}:{})}).filter(Boolean);
   return box.value.trim()||has.length?{key:'talk:'+(now.turns.length?now.id:'new'),body:{prompt:box.value,pictures:has,settings:{}}}:null;
  },
  put(row,before,asked){
   const id=row.key.slice(5),text=row.body.prompt??'',old=box.value,on=document.activeElement===box,from=box.selectionStart,to=box.selectionEnd;
   if(id!=='new'&&!now.turns.length&&now.id!==id&&(asked||looksAt()===null))void openTalk(id,true);
   box.value=text;if(on)box.setSelectionRange(caretAfter(old,text,from),caretAfter(old,text,to));
   const want=row.body.pictures??[];
   for(const x of [...pictures])if(!want.some(p=>p.name===nameOf(x)))drop(x);
   for(const p of want)if(!pictures.some(x=>nameOf(x)===p.name))hold(null,p.told,p,p.of);
   device=noctqShared.by(row);renderForm();remember();
  },
  clear(){box.value='';letGo();renderForm();remember();},
  // After a reload the pictures of this tab come back from the store of the browser. The ones that were still on their way are only named in the draft.
  restore({body:b}){
   const want=b.pictures??[],unnamed=()=>pictures.some(x=>x.blob&&fact(x.blob)===undefined),back=()=>{for(const p of want)if(!pictures.some(x=>nameOf(x)===p.name))hold(null,p.told,p,p.of);};
   if(!want.length)return;if(!pending&&!unnamed())return back(); // Without its name a picture would stand there twice.
   pending++;adding=adding.then(async()=>{while(unnamed())await new Promise(ok=>setTimeout(ok,20));back();}).finally(()=>{pending--;renderForm();noctqShared.touched();});
  },
  words:b=>({prompt:b?.prompt??''}),composing:()=>composing,
  calm:()=>!pending&&!composing&&!owed,
  lost:()=>{const x=pictures.find(x=>x.waits&&Date.now()-x.at>900);return x?[noctqShared.pictures.here(x.waits.name)?'照片正在傳過來。':'照片還'+(device?'在'+device+'上':'沒傳到')+'，傳完就會出現。']:null;},
  title:({body:b})=>b.prompt?.trim()||'只有圖片，還沒寫字',picture:({body:b})=>{const name=b.pictures?.[0]?.name;return name&&noctqShared.pictures.here(name)?'/api/shared/picture/'+name:'';},
 });
 let device='';

 // The words of a draft stay in the session of the tab, its pictures in a record without turns. A tab that was duplicated gets a record of its own.
 const DRAFT='draft.',last=read(sessionStorage,'noctq.talk'),tab=performance.getEntriesByType('navigation')[0]?.type==='reload'&&last?.tab||crypto.randomUUID();
 let owed=last?.pictures||0; // So many are still on their way out of the store.
 const remember=()=>{noctqShared.touched();write(sessionStorage,'noctq.talk',{open:!panel.hidden,id:now.turns.length?now.id:'',draft:box.value,...(owed?{tab:last.tab,pictures:owed}:{tab,pictures:pictures.filter(x=>x.blob).length})});};
 function keepPictures(){
  const id=DRAFT+tab,all=pictures.filter(x=>x.blob);remember();
  void store('readwrite',s=>all.length?s.put({id,changed:Date.now(),turns:[],pictures:all.map(x=>x.blob),told:all.map(x=>x.told),of:all.map(x=>x.of)}):s.delete(id)).catch(()=>{});
 }

 // ---------- the answer on the page ----------
 // Only what changed is touched, so marked words stay marked and nothing blinks. Everything is text, never HTML.
 function put(parent,i,part){
  const old=parent.childNodes[i];
  if(typeof part==='string'){
   if(old?.nodeType!==3){const text=document.createTextNode(part);if(old)old.replaceWith(text);else parent.append(text);}
   else if(old.data!==part){if(part.startsWith(old.data))old.appendData(part.slice(old.data.length));else old.data=part;}
   return;
  }
  const [tag,children,attributes={}]=part;let node=old;
  const pressed=attributes['data-do']==='set'&&old?.localName===tag&&['key','value'].every(k=>old.dataset[k]===attributes['data-'+k]); // A setting that he took out of a card stays out when something else on the card changes.
  if(node?.localName!==tag){node=document.createElement(tag);if(old)old.replaceWith(node);else parent.append(node);}
  for(const [name,value] of Object.entries(attributes))if(node.getAttribute(name)!==value&&!(pressed&&name==='aria-pressed'))node.setAttribute(name,value);
  if(attributes['data-do']==='copy'){
   node.className='icon';
   if(!node.firstElementChild){node.replaceChildren();setIcon(node,'複製這段文字',copyPath);}
   return;
  }
  children.forEach((child,n)=>put(node,n,child));trim(node,children.length);
 }
 const trim=(node,count)=>{while(node.childNodes.length>count)node.lastChild.remove();};
 function paint(view,text,open,turn){
  const blocks=markPrompts(markNext(blocksOf(text,open),now.turns.slice(0,now.turns.indexOf(turn)+1).findLast(t=>t.cast),turn.end==='stop',next=>window.noctqDiagnose?.lacks(turn,next)??[]),open),old=view.blocks;
  blocks.forEach((b,i)=>{b.grows=open&&i===blocks.length-1;if(old[i]?.src!==b.src||old[i].grows!==b.grows)put(view.answer,i,treeOf(b,b.grows));});
  trim(view.answer,blocks.length);view.blocks=blocks;view.one=open?null:promptIn(blocks);
 }
 // done: gets the bytes of a picture that was only a name.
 const thumb=(blob,done)=>{
  const b=make('button'),img=make('img');b.type='button';b.title='放大看';b.setAttribute('aria-label','放大看這張圖');img.alt='附上的圖片';
  if(isBlob(blob))img.src=URL.createObjectURL(blob);else{img.hidden=true;b.classList.add('is-coming');bringLater(blob,got=>{img.src=URL.createObjectURL(got);img.hidden=false;b.classList.remove('is-coming');done?.(got);});}
  b.onclick=()=>openImagePreview(...largeOf(img));b.append(img);return b; // With the others of the same question, so that a stroke goes from one to the next.
 };
 function build(turn){
  const node=make('article','turn'),asked=make('div','asked'),answer=make('div','answer'),wait=make('div','talk-wait'),more=make('i','dot'),note=make('p','talk-note'),deeds=make('div','talk-deeds'),fit=make('div','talk-fit');
  if(turn.pictures.length){const row=make('div','asked-pictures');row.append(...turn.pictures.map((p,i)=>{const t=thumb(p,blob=>{if(turn.pictures[i]===p){turn.pictures[i]=blob;const talk=now.turns.includes(turn)&&now;if(talk){void keepAll(talk);aim(turn);}}});if(isBlob(p))urls.push(t.firstChild.src);return t;}));asked.append(row);}
  if(turn.cast)asked.append(noctqDiagnose.card(turn));
  else if(turn.question){
   const words=make('p','',turn.question);asked.append(words);
   if(turn.question.length>500||turn.question.split('\n').length>9){ // Else the question alone would fill the panel, and the answer starts below it.
    words.className='long';const all=btn('看全部',()=>{all.textContent=words.classList.toggle('long')?'看全部':'收起';seeEnd();},'text-action');asked.append(all);
   }
  }
  const title=make('strong'),detail=make('span'),bar=make('progress');title.setAttribute('role','status');bar.setAttribute('aria-label','載入模型的進度');
  wait.append(make('i','dot'),title,detail,bar);more.setAttribute('aria-hidden','true');wait.firstChild.setAttribute('aria-hidden','true');
  deeds.append(setIcon(btn('',()=>copy(turn.answer.trim(),'已複製。'),'icon'),'複製回答',copyPath),btn('再問一次',()=>again(turn),'text-action'));
  node.append(asked,fit,answer,wait,more,note,deeds);
  const view={node,answer,wait,title,detail,bar,more,note,deeds,fit,blocks:[]};views.set(turn,view);return view;
 }
 function draw(turn){
  const v=views.get(turn);if(!v)return;
  const going=run?.turn===turn,next=run?.next===turn,early=run?.early===turn,last=now.turns.at(-1)===turn,theirs=!going&&away.has(turn.id);
  paint(v,turn.answer??'',going||early,turn);v.answer.hidden=!turn.answer;drawFit(v,turn,last);
  v.wait.hidden=!next&&(!going||!!turn.answer||!!run.next);v.more.hidden=!(going||early)||!turn.answer||!!run.next;
  if(!v.wait.hidden){
   const w=waitWords(run.lost?{state:'lost'}:run.state,(Date.now()-run.since)/1000,usual());
   if(v.title.textContent!==w.title)v.title.textContent=w.title;v.detail.textContent=w.detail;
   v.bar.hidden=w.part===undefined;v.bar.value=w.part??0;
  }
  const note=next||early?'':going?run.lost&&turn.answer?'連線斷了，正在接回去。電腦上會繼續寫。':'':theirs&&turn.end==='cut'?'另一個分頁正在回答這一題。':endNote(turn,last);v.note.textContent=note;v.note.hidden=!note;v.note.classList.toggle('error',turn.end==='error');
  const copies=v.deeds.firstChild,asks=v.deeds.lastChild;v.deeds.hidden=going||next;copies.hidden=!turn.answer;
  asks.hidden=!last||!!run||theirs;aim(turn);
  seeEnd();
 }
 // What did not go along with a question, and what one can do about it.
 function drawFit(v,turn,last){
  const free=last&&!run&&!away.has(turn.id),wait=turn.end==='waits',words=[wait?'上一題答完就送出診斷。':'',turn.lost?.some(Boolean)?after(turn.lost.filter(Boolean).map(castName).join('、'))+'的原檔不在，只附了文字。':'',turn.lost?.some(x=>!x)?'有一張附上的圖不在電腦上，這次沒有附上。':'',turn.fit?'為了讀得下，'+fitWords(turn.fit)+'。':''].filter(Boolean).join('\n');
  const key=JSON.stringify([words,wait,free,!!turn.long,!!turn.blind]);if(v.fit.dataset.key===key)return;v.fit.dataset.key=key;v.fit.replaceChildren();
  if(words)v.fit.append(make('p','',words));
  if(wait)v.fit.append(btn('取消',()=>callOff(turn),'text-action'));
  if(free&&turn.fit&&!turn.long)v.fit.append(btn('全部附上',()=>{turn.whole=true;again(turn);},'text-action'));
  if(free&&turn.blind&&turn.bare)v.fit.append(btn('只送文字',()=>wordsOnly(turn),'text-action'));
  if(free&&turn.long)v.fit.append(btn('少附一些再問',()=>{turn.whole=false;again(turn);},'text-action'));
  if(free&&(turn.fit||turn.long))v.fit.append(btn('開新對話',()=>el('talkNew').click(),'text-action'));
  v.fit.hidden=!v.fit.childElementCount;
 }
 // The same diagnosis without its pictures: what was asked for, and what the workbench saw.
 function wordsOnly(turn){const old=views.get(turn);Object.assign(turn,{question:turn.bare,shots:[],bare:'',blind:false});old.node.replaceWith(build(turn).node);again(turn);}
 const soon=()=>{painting||=setTimeout(()=>{painting=0;if(run)draw(run.early??run.turn);},80);};
 // The view stays where it is while the answer grows. The button is there as long as the end lies below.
 const lowest=()=>{const v=views.get(now.turns.at(-1));return v?[...v.node.children].reduce((y,e)=>e.hidden?y:Math.max(y,e.getBoundingClientRect().bottom),0)-log.getBoundingClientRect().bottom:0;};
 // The new prompt of a diagnosis, when its button lies below.
 const lastCard=()=>[...views.get(now.turns.at(-1))?.answer.querySelectorAll('.next-step')??[]].at(-1),cardBelow=()=>{const c=lastCard();return c&&c.querySelector('[data-do=next]').getBoundingClientRect().bottom>log.getBoundingClientRect().bottom+2?c:null;};
 let tall=0,atEnd=false; // atEnd: how it was at the height `tall`. The look at the button can come before the change of the height is told.
 function seeEnd(){due||=requestAnimationFrame(()=>{due=0;if(panel.hidden)return;const card=lastCard(),below=cardBelow(),words=below?'看新提示詞 ↓':'到最下面 ↓';down.hidden=lowest()<=8||!!card&&!below&&!card.nextElementSibling;if(log.clientHeight===tall)atEnd=down.hidden;if(down.textContent!==words)down.textContent=words;});}
 const move=top=>log.scrollTo({top,behavior:calm()?'instant':'smooth'});
 function toTop(turn,at=move){const v=views.get(turn);if(v)at(v.node.offsetTop-parseFloat(getComputedStyle(log).paddingTop));}
 // All the way in one press. A page at a time stopped halfway once a long question was unfolded.
 down.onclick=()=>{const space=spacing('s4'),card=cardBelow()?.getBoundingClientRect(),box=log.getBoundingClientRect();move(log.scrollTop+(card?Math.min(card.top-box.top>spacing('s5')?card.top-box.top-space:Infinity,card.bottom-box.bottom+space):lowest()+space));log.focus({preventScroll:true});};
 log.onscroll=seeEnd;
 // The field below grows with a picture or more words, and a keyboard takes room too. Whoever was at the end stays there.
 // With new words at the end it is their card that stays, as far as its button allows: a phone that is turned would cut the button off at the top.
 new ResizeObserver(()=>{
  const height=log.clientHeight;
  if(height&&height<tall&&atEnd){
   log.scrollTop+=Math.max(0,lowest());const card=lastCard(),box=log.getBoundingClientRect();
   if(card)log.scrollTop-=Math.max(0,Math.min(box.top+spacing('s4')-card.getBoundingClientRect().top,box.bottom-card.querySelector('[data-do=next]').getBoundingClientRect().bottom-2));
  }
  tall=height;seeEnd();
 }).observe(log);
 log.onclick=e=>{
  seeEnd(); // Something may have been unfolded.
  const b=e.target.closest('[data-do]');if(!b)return;
  const code=b.closest('.code'),words=b.dataset.do==='copy'&&code?code.dataset.raw:(code?code.querySelector('pre'):b.closest('.next-step')?.querySelector('p'))?.textContent??'';
  if(b.dataset.do==='copy')void copy(words,'已複製。');else if(b.dataset.do==='ask')caret(box);
  else if(b.dataset.do==='set')b.setAttribute('aria-pressed',String(b.getAttribute('aria-pressed')!=='true'));
  else if(b.dataset.do==='next'){if(matchMedia('(max-width:1180px)').matches)close(false);
   void takeNext(words,b.dataset,[...b.closest('.next-step').querySelectorAll('[data-do=set][aria-pressed=true]')].map(x=>[x.dataset.key,x.dataset.value]));}
  else{
   const turn=[...views].find(([,v])=>v.node.contains(b))?.[0],one=views.get(turn)?.one;
   if(code)toPrompt(words,code.dataset.avoid,aimsOf(turn)[b.dataset.aim]);
   else if(one?.whole){const {text,avoid=[]}=promptParts(views.get(turn).answer.innerText);toPrompt(text,avoid.join('、'),aimsOf(turn).find(a=>a.to.here&&(studio.making()||prompt.value.trim())));}
   else if(one)toPrompt(one.text,one.avoid.join('、'),aimsOf(turn)[b.dataset.aim]);
  }
 };
 // ---------- where a prompt goes ----------
 // A proposal is for a new picture or for the change of one, and nobody can read that from its words. So each has a button of its own, and it names the picture:
 // the one that lies in the box or on the canvas, and those that came along with the last question that had some. The first aim is what one looks at.
 const pictureHere=()=>{const id=studio?.picture()&&studio.current();return id&&data.jobs.find(j=>j.id===id&&j.result&&!j.archived_at)||null;};
 function aimsOf(turn){
  const fresh={label:'用來畫新圖',to:{}};if(!studio)return [fresh];
  const seen=pictureHere(),base=!studio.home()&&!!slots[0]&&!usesText()&&(!studio.onWall()||!!prompt.value.trim()||ownPhoto(slots[0])),ids=new Set(base?[previous?.id]:[]),out=[];
  if(base)out.push({label:!seen||ids.has(seen.id)?'用來改畫面上的圖':'用來改輸入框的圖',to:{here:true}});
  if(seen&&!studio.home()&&!ids.has(seen.id)){ids.add(seen.id);out.push({label:'用來改畫面上的圖',to:{id:seen.id,of:'result',family:familyOf(seen),name:'畫面上的圖'}});}
  const at=now.turns.indexOf(turn),asked=now.turns.slice(0,at+1).findLast(t=>t.pictures.length&&!t.cast),many=(asked?.pictures.length??0)>1;
  asked?.pictures.forEach((picture,n)=>{
   const from=asked.of?.[n];if(from&&ids.has(from.id)||!from&&!isBlob(picture))return; // Its bytes are not here yet.
   const name='附上的'+(many?'第 '+(n+1)+' 張圖':'圖');out.push({label:'用來改'+name,to:{...from?{id:from.id,of:'result',family:from.family}:{},photo:isBlob(picture)?picture:null,name}});
  });
  return [...out,fresh];
 }
 // Fills the rows of buttons. They change with what lies in the box.
 function aim(turn){
  const v=views.get(turn);if(!v)return;
  const aims=aimsOf(turn),words=(what,n)=>{const b=btn(what,()=>{},'button');b.dataset.do='prompt';b.dataset.aim=n;return b;};
  for(const row of v.answer.querySelectorAll('.code-go')){
   const only=!row.closest('.code').querySelector('pre'),key=JSON.stringify(only?'only':aims.map(a=>a.label));if(row.dataset.key===key&&row.childElementCount)continue;
   row.dataset.key=key;if(only)row.replaceChildren(words('加進「不要出現」',0));
   else if(aims.length<5)row.replaceChildren(...aims.map((a,n)=>words(a.label,n)));
   else{const more=make('details'),say=make('summary','button','改附上的圖…');more.append(say,...aims.map((a,n)=>words(a.label,n)).filter((_,n)=>aims[n].label.includes('附上')));row.replaceChildren(...aims.map((a,n)=>words(a.label,n)).filter((_,n)=>!aims[n].label.includes('附上')),more);}
  }
  // An answer without a block: the one prompt in it, in the words that will be taken. Of a whole answer nobody knows for which picture it is, so it goes where one is.
  const one=turn.answer&&!v.deeds.hidden?v.one:null,told=!one||one.whole?'':[one.text&&'提示詞：'+one.text,one.avoid.length?'不要出現：'+one.avoid.join('、'):''].filter(Boolean).join('　'),labels=!one?[]:one.whole?['整段放進提示詞']:!one.text?['加進「不要出現」']:aims.map(a=>a.label),key=JSON.stringify([labels,v.blocks.length>1&&told]);
  if(v.deeds.dataset.key===key)return;v.deeds.dataset.key=key;for(const e of [...v.deeds.children].slice(1,-1))e.remove();
  const say=v.blocks.length>1&&told?[make('p','quiet',shorten(told,60))]:[];
  v.deeds.firstChild.after(...say,...labels.map((label,n)=>{const b=words(label,n);b.className='text-action';return b;}));
 }
 const aimAll=()=>{if(!panel.hidden)for(const turn of views.keys())aim(turn);};
 function toPrompt(text,avoid,aim){
  if(matchMedia('(max-width:1180px)').matches)close(false); // The panel lies over the box there.
  if(text.trim())void takeNext(text.trim(),{chat:true,...aim?.to},avoid?[['avoid',avoid]]:[]).then(()=>{prompt.scrollTop=0;});else if(avoid)moreToAvoid(avoid);
 }
 // Puts the conversation of the moment on the panel.
 function render(){
  for(const url of urls)URL.revokeObjectURL(url);urls=[];views=new Map();log.replaceChildren();down.hidden=true;
  if(!now.turns.length)void renderStart();
  else{log.append(...now.turns.map(t=>build(t).node));for(const t of now.turns)draw(t);toTop(now.turns.at(-1),top=>{log.scrollTop=top;});const talk=now;void meet(talk).then(()=>{if(talk===now)void refresh();});}
  renderForm();remember();
 }
 // Another tab changed this conversation. What is looked at stays where it is.
 function show(){
  if(!log.childElementCount)return;
  if(!now.turns.length||!views.size){render();return;}
  for(const [t,v] of views)if(!now.turns.includes(t)){v.node.remove();views.delete(t);}
  now.turns.forEach((t,i)=>{const {node}=views.get(t)??build(t);if(log.children[i]!==node)log.insertBefore(node,log.children[i]??null);});
  for(const t of now.turns)draw(t);
 }
 // Keep the start and the first words that differ. If two questions are the same,
 // a second question kept in this browser can tell the conversations apart.
 function pastTitles(past){
  const name=t=>shorten(t.topic?'診斷：'+t.topic:t.shown??t.question,Infinity)||'圖片';
  const titles=past.map(t=>name(t.turns[0])),names=titles.map((title,i)=>past[i].turns[1]?title+' · '+name(past[i].turns[1]):title);
  // The longest shared start is with a neighbour in alphabetical order.
  const shared=new Map();let last='';
  for(const text of [...new Set(names)].sort()){
   let n=0;
   for(const ch of last){if(!text.startsWith(ch,n))break;n+=ch.length;}
   shared.set(last,Math.max(shared.get(last)??0,n));shared.set(text,n);last=text;
  }
  return titles.map((title,i)=>{
   const n=shared.get(names[i]),text=n>=title.length?names[i]:title;
   if(n<=5||n===text.length)return text;
   const start=[...text.slice(0,n)];
   return start.slice(0,2).join('')+'…'+start.slice(-2).join('')+text.slice(n);
  });
 }
 const OPEN='M5 5h14v10h-8l-4 4v-4H5z',BIN='M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5';
 async function renderStart(){
  const turn=++listing;let past=[];
  try{
   const all=await store('readonly',s=>s.getAll());past=all.filter(t=>t.turns.length&&!unsaved.has(t.id)).map(named);
   if(!headsOf)for(const h of all.find(t=>t.id===HEADS)?.heads??[])if(!heads.has(h.id))heads.set(h.id,h); // As they were the last time, for a page without a connection.
  }catch{}
  const theirs=await elsewhere();if(turn!==listing||now.turns.length)return;
  past=[...past,...unsaved.values()].filter(talk=>!heads.get(talk.id)?.ended);
  const have=new Set(past.map(talk=>talk.id)),when=talk=>Date.parse(heads.get(talk.id)?.changed)||talk.changed;
  past.push(...[...heads.values()].filter(h=>!h.ended&&!have.has(h.id)).map(h=>({id:h.id,changed:Date.parse(h.changed),head:h,turns:[{...h.begins,question:h.begins?.question??'',end:h.end,pictures:[]}]})));
  past.sort((a,b)=>when(b)-when(a));
  const waiting=talk=>run?.talk.id!==talk.id&&talk.turns.at(-1).end==='waits',answered=talk=>[run,...waits].some(x=>x?.talk.id===talk.id)||heads.get(talk.id)?.asking||waiting(talk)||talk.turns.some(t=>theirs.has(t.id)),same=listed;
  for(const t of past.flatMap(talk=>talk.turns))if(theirs.has(t.id))follow(t);
  listed=JSON.stringify(past.map(talk=>[talk.id,waiting(talk)||answered(talk)||when(talk),waiting(talk)]).concat(moving.length));
  if(listed===same&&log.querySelector('.talk-start'))return; // Somebody may be about to click in it.
  const start=make('div','talk-start'),hello=make('div','talk-hello');
  hello.append(make('h3','','想問什麼？'),make('p','','可以貼圖片給它看，也可以請它寫提示詞，直接拿來畫。'),make('p','quiet',!here()?'對話先存在這個瀏覽器。':moving.length?'正在把這個瀏覽器的對話存到電腦，還有 '+moving.length+' 段。':'對話存在這台電腦上，手機和電腦看得到同樣的內容。'));start.append(hello);
  if(past.length){
   const list=make('section'),titles=pastTitles(past);const head=make('header','talk-head'),free=past.filter(talk=>!answered(talk));head.append(make('h4','','先前的對話'));list.append(head);
   if(free.length>1)head.append(setIcon(btn('',()=>clearAll(free,past.length-free.length),'icon'),'清空所有對話','M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5'));
   for(const [i,talk] of past.entries()){
    const row=make('div','talk-row'),open=make('button','talk-past'),going=answered(talk),first=talk.turns[0],head=heads.get(talk.id),pic=head?head.picture?.folder?null:head.picture:first.cast?.[first.now]??Object.values(first.cast??{}).at(-1),date=new Date(when(talk)).toLocaleString('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
    if(pic){const img=make('img');img.alt='';setThumb(img,'/api/thumb/'+pic.id+(pic.of==='result'?'':'?of='+pic.of),'/'+(pic.of==='result'?'image':pic.of)+'/'+pic.id);open.append(img);}
    open.type='button';open.append(make('span','',shorten(titles[i],90)),make('small','',!going?date:waiting(talk)?'等上一題':'回答中…'));
    open.onclick=async()=>{if(talk.head){if(await openTalk(talk.id))caret(box);return;}now=[run,...waits].find(x=>x?.talk.id===talk.id)?.talk??talk;render();words.fit();caret(box);};row.append(open);
    noctqMenu.of(row,()=>({label:'這段對話',at:open,groups:[[['打開',OPEN,()=>open.click()]],[!going&&['刪除',BIN,()=>row.lastElementChild.click()]]]}));
    if(!going){
     const drop=btn('×',async()=>{
      if(heads.has(talk.id)){if(await deleted(talk.id,true))toast('已刪除這段對話。',()=>{back();void deleted(talk.id,false);});caret(box);return;}
      const said=()=>{tabs.postMessage(talk.id);look();};
      unsaved.delete(talk.id);await store('readwrite',s=>s.delete(talk.id)).catch(()=>{});said();caret(box);
      toast('已刪除這段對話。',()=>{back();void store('readwrite',s=>{ // Another tab can have asked something in it since then.
       s.get(talk.id).onsuccess=e=>{if(!e.target.result)s.put(talk);};
      }).catch(()=>{unsaved.set(talk.id,talk);}).then(said);});
     },'icon');drop.setAttribute('aria-label','刪除這段對話');drop.title='刪除';row.append(drop);
    }
    list.append(row);
   }
   start.append(list);
  }
  log.replaceChildren(start);
 }

 // ---------- asking ----------
 // The computer goes on with a question when the connection breaks, as it does on a phone whose screen goes dark. The page comes back for the answer, also after a reload.
 // The workbench says something every five seconds. After a longer silence the connection is dead, even when nobody has said so.
 const SILENT=16000,HEAD={'Content-Type':'application/json','X-NoctQ-Board':'1'},missing=new Set(),parted=new Set(); // missing: the answers that the workbench does not have any more. parted: he waited for this one and stopped that. News alone does not begin it again, so he can ask once more.
 const doors=[[window,'online'],[window,'pageshow'],[document,'visibilitychange']];
 const rest=(ms,signal)=>new Promise(ok=>{ // It ends early when the page is looked at again, or when the network is back.
  const all=[...doors,[signal,'abort']],end=()=>{clearTimeout(clock);for(const [on,what] of all)on.removeEventListener(what,end);ok();},clock=setTimeout(end,ms);
  for(const [on,what] of all)on.addEventListener(what,end);
 });
 for(const [on,what] of doors)on.addEventListener(what,()=>{if(run?.heard&&Date.now()-run.heard>7000&&!document.hidden)run.cut?.abort();});
 async function tellStop(id){
  for(let n=0;n<4;n++){try{if((await fetch('/api/talk/'+id+'/stop',{method:'POST',keepalive:true,headers:HEAD,body:'{}'})).ok)return;}catch{}await new Promise(ok=>setTimeout(ok,1500));}
 }
 // The last question of this conversation was cut off here. The answer may still be written, or be whole by now.
 async function resume(){
  const turn=now.turns.at(-1);
  if(!run&&turn?.end==='waits'&&!away.has(turn.id)){await ask(turn);return;} // The page was loaded again meanwhile.
  if(run||turn?.end!=='cut'||!turn.ask||away.has(turn.id)||missing.has(turn.ask))return;
  const {ask:id}=turn;await ask(turn,turn.earlier,true);
  // Asked on another device a moment ago. The workbench may hear of the question later than of the turn.
  if(!run&&turn.end==='cut'&&turn.ask===id&&Date.now()-since.get(id)<60000)setTimeout(()=>{missing.delete(id);if(now.turns.at(-1)===turn&&!panel.hidden)void resume();},2500);
 }
 // late: the question was asked before, and only its answer is wanted. instead: the questions that this one cut in on. early: one before it whose answer still comes.
 // before: the answer that stands there when somebody asks the same again. It is kept as earlier until the first new word, so a page that is loaded again has it too.
 async function ask(turn,before=null,late=false,talk=now,instead=[]){
  waits=waits.filter(x=>x.turn.id!==turn.id||x.free?.()); // It waits no longer, whoever asks it.
  const mine=run={talk,turn,before,instead,next:null,early:null,stop:new AbortController(),state:null,since:Date.now(),kept:Date.now(),lost:false,heard:0,cut:null},{signal}=mine.stop;let over=false,nobody=false,free=()=>{};
  if(!late)Object.assign(turn,{earlier:before,ask:turn.end==='waits'?turn.id:crypto.randomUUID(),answer:'',end:'cut',error:'',detail:'',full:0,long:false,blind:false,lost:null}); // What is kept is cut off until the end has come.
  signal.addEventListener('abort',()=>{if(!over&&!mine.next)for(const id of [turn.ask,...mine.instead])void tellStop(id);}); // The question that cut in tells it itself.
  for(const t of talk.turns)draw(t);renderForm();tick();
  const clock=setInterval(()=>{if(!turn.answer)draw(turn);},1000),pause=talk.turns.some(t=>t.pictures.length)?10000:2000; // The browser writes the pictures again every time.
  const stage=m=>m?.state+(/^正在/.test(m?.text??'')?m.text:'');
  const hear=(m,to=turn)=>{ // to: whose answer it is.
   if(m.done||m.error){if(to===turn)over=true;to.lost=m.lost??null;talkRoom.learn(to.model,m,mine.guess+wordTokens(to.answer));}
   if(m.state){if(to===turn){if(stage(m)!==stage(mine.state))mine.since=Date.now();mine.state=m;draw(turn);}} // Its text says who is in the way.
   else if(m.text){const first=!to.answer;to.answer=m.anew?m.text:to.answer+m.text;to.earlier=null;if(first)draw(to);else soon();if(Date.now()-mine.kept>pause){mine.kept=Date.now();void keep(talk,to);}}
   if(m.done){to.end=['length','stopped'].includes(m.done)?m.done:'stop';to.full=m.full||0;if(m.load>=1)write(localStorage,LOADS,{...read(localStorage,LOADS),[to.model]:m.load});}
   if(m.error){to.end='error';to.error=m.error;to.detail=m.detail||'';to.long=!!m.long;to.blind=!!m.blind;}
  };
  // The conversation up to this question, as much of it as the model can read, see room.js.
  const compose=async tight=>{const {messages,fit,total}=await talkRoom.compose(talk.turns,turn,{tight,smaller});turn.fit=fit;mine.guess=total;draw(turn);return JSON.stringify({id:turn.ask,model:turn.model,messages,plain:plain.checked,think:turn.think,...(mine.instead.length?{instead:mine.instead}:{})});};
  try{
   free=await claim(turn,signal,late);if(!free){free=()=>{};before=null;nobody=true;throw Error();} // Another tab was faster.
   live.add(turn);let words='';
   // One connection. It throws when that breaks. False: the workbench does not know the question.
   const line=async(first,to=turn)=>{
    const cut=mine.cut=new AbortController(),stop=()=>cut.abort();signal.addEventListener('abort',stop);
    let limit=first&&words.length>2e5?180000:30000;mine.heard=Date.now(); // Pictures take their time to get there.
    const dog=setInterval(()=>{if(Date.now()-mine.heard>limit)cut.abort();},1000);
    try{
     const r=await (first?fetch('/api/talk',{method:'POST',signal:cut.signal,headers:HEAD,body:words}):fetch('/api/talk/'+to.ask,{signal:cut.signal,cache:'no-store'}));
     if(r.status===404&&!first){missing.add(to.ask);return false;}
     if(!r.ok){const said=(await r.json().catch(()=>null))?.error;if(r.status===503||r.status>500&&!said)throw Error();hear({error:said||'工作台沒有接受這個問題，請再試一次。'},to);return true;}
     limit=SILENT;mine.heard=Date.now();mine.lost=false;if(to===turn)mine.instead=[];tries=0;draw(turn);
     const reader=r.body.pipeThrough(new TextDecoderStream()).getReader();let held='';
     for(;;){
      const {done,value}=await reader.read();if(done)break;
      mine.heard=Date.now();const lines=(held+value).split('\n');held=lines.pop();for(const line of lines)if(line.trim())hear(JSON.parse(line),to);
     }
     if(to.end==='cut')throw Error();return true;
    }finally{clearInterval(dog);signal.removeEventListener('abort',stop);mine.heard=0;}
   };
   let tries=0;
   const retry=()=>{mine.lost=true;draw(turn);return rest(Math.min(5000,400*2**tries++),signal);};
   // An answer before this one was cut off, because its tab was loaded again or closed. The computer has gone on with it, and it belongs to this question.
   const finish=async old=>{
    hear({state:'wait',text:'上一題還沒答完'});const release=await claim(old,signal);await brief(meet(talk));
    if(old.end!=='cut'||!talk.turns.includes(old)){release();return;} // Another tab was faster.
    live.add(old);mine.early=old;draw(old);
    while(old.end==='cut'&&!signal.aborted){
     try{if(!await line(false,old))break;}
     catch{if(old.end==='cut'&&!signal.aborted)await retry();}
    }
    if(old.end==='cut'&&signal.aborted)parted.add(old.ask);
    if(!old.answer&&old.earlier&&(old.end!=='cut'||!signal.aborted))fallBack(old,old.earlier);
    mine.early=null;draw(old);await brief(keep(talk,old).then(ok=>{if(ok)live.delete(old);release();}));
   };
   if(!late){
    await brief(keep(talk,turn));
    await brief(meet(talk));
    const open=talk.turns.slice(0,talk.turns.indexOf(turn)).filter(t=>away.has(t.id));
    if(open.length){ // What another tab still writes belongs to this question.
     hear({state:'wait',text:'另一個分頁還在回答上一題'});for(const t of open)await freed(t,signal);
     await brief(meet(talk));
    }
    for(const t of talk.turns.slice(0,talk.turns.indexOf(turn)))if(t.end==='cut'&&t.ask&&!missing.has(t.ask))await finish(t);
    await brief(pull(talk).then(()=>learned(turn)).then(()=>noctqShared.sync())); // What was asked on another device belongs to it, and that one can follow.
    words=await compose();
   }
   for(let first=!late;!over&&!signal.aborted;){
    try{
     if(await line(first)){
      if(!turn.long||turn.whole||mine.tight||signal.aborted)break;
      // It was more than we thought. The model is still there, so the same question goes out at once with less beside it.
      mine.tight=first=true;over=false;Object.assign(turn,{ask:crypto.randomUUID(),end:'cut',error:'',detail:'',long:false});void keep(talk,turn);words=await compose(true);continue;
     }
     if(late||turn.answer){nobody=late;break;} // The workbench was started anew. What came until then is all there is.
     first=true;
    }catch{
     if(over||signal.aborted)break;
     first=false;await retry();
    }
   }
  }catch(e){if(!over&&!signal.aborted&&!nobody)hear({error:reason(e,'請再試一次。')});}
  const {next}=mine,asked=turn.ask,whole=['stop','length','error'].includes(turn.end);if(signal.aborted&&!whole)turn.end=next?'cutin':'stopped';
  over=true;const stopped=turn.end==='stopped',cut=turn.end==='cutin';let gone=false;
  clearInterval(clock);clearTimeout(painting);painting=0;run=null;ended={at:Date.now(),model:turn.model,warm:!!turn.answer||(stopped||cut)&&mine.state?.state==='read'};
  // A question that was asked a moment ago on the other device may still be on its way. Then the earlier answer waits a little longer.
  const soonest=nobody&&Date.now()-since.get(turn.ask)<60000;
  if(!turn.answer&&before&&!soonest)fallBack(turn,before,stopped||cut||nobody&&since.has(turn.ask)); // It brings the id of the earlier answer back too. The one that has to be stopped is in asked.
  else if(!turn.answer&&stopped&&signal.aborted&&!turn.cast&&now===talk&&!box.value.trim()&&!pictures.length&&!pending){ // As if it had not been sent.
   gone=true;talk.turns.splice(talk.turns.indexOf(turn),1);views.get(turn)?.node.remove();views.delete(turn);box.value=turn.question;turn.pictures.forEach((blob,i)=>hold(blob,turn.told?.[i],null,turn.of?.[i]));
  }
  live.add(turn);const kept=keep(talk,turn,gone).then(ok=>{if(ok||gone)live.delete(turn);free();});
  if(next){void ask(next,null,false,talk,whole?[]:[asked,...mine.instead]);return;}
  if(!talk.turns.length){await brief(kept);if(now===talk&&!talk.turns.length)render();}
  for(const t of now.turns)draw(t);renderForm();remember();metricsNext=0;tick();void refreshHardware();
  if(now!==talk&&!now.turns.length)void renderStart(); // The list said that it was being answered.
  if(panel.hidden&&!waits.length)leave();
  if(levelsOf(turn.model)===null)models.look(); // Its engine was closed until now, and has told how much it can think.
  if(!stopped&&!nobody)tellEnd(talk,!!turn.answer&&['stop','length'].includes(turn.end),!!turn.cast);
  void goOn();
 }
 // Nothing came of a question that was asked again. The earlier answer is still good.
 function fallBack(turn,earlier,quiet=false){const note=quiet?'':endNote(turn);Object.assign(turn,earlier,{earlier:null});if(note)toastError(note);}
 // The diagnosis that waited for this answer. Another tab can have asked it by now.
 async function goOn(){
  const next=waits[0];if(!next||run)return;
  await brief(meet(next.talk));if(run)return;waits=waits.filter(x=>x!==next);next.free?.();if(next.turn.end==='waits')await ask(next.turn,null,false,next.talk);else void goOn();
 }
 function callOff(turn){const mine=waits.find(x=>x.turn===turn);waits=waits.filter(x=>x!==mine);mine?.free?.();turn.end='stopped';void keep(mine?.talk??now,turn);draw(turn);}
 // The tab in which it waits holds a lock with its name. So a page that is loaded again finds the ones that nobody would send any more, and sends them.
 const WAITS='noctq.waits.',holdPlace=turn=>new Promise(ok=>{if(!navigator.locks)ok(()=>{});else navigator.locks.request(WAITS+turn.id,{ifAvailable:true},lock=>lock?new Promise(free=>ok(()=>{free();})):ok(null)).catch(()=>ok(()=>{}));});
 function wait(talk,turn){const mine={talk,turn,free:null};waits.push(mine);void holdPlace(turn).then(free=>{mine.free=free;if(!waits.includes(mine))free?.();});}
 async function pickUp(){
  const all=(await store('readonly',s=>s.getAll()).catch(()=>[])).map(named).filter(t=>t.turns.at(-1)?.end==='waits');if(!all.length)return;
  if(!panel.hidden&&now.turns.length)await meet(now); // What was cut off here goes on first.
  const theirs=await elsewhere();
  for(const talk of all.sort((a,b)=>a.changed-b.changed)){
   const turn=talk.turns.at(-1),here=()=>run?.turn.id===turn.id||waits.some(x=>x.turn.id===turn.id);if(here()||theirs.has(turn.id))continue;
   const free=await holdPlace(turn);if(!free)continue;if(here()){free();continue;}
   waits.push(talk.id===now.id?{talk:now,turn:now.turns.at(-1),free}:{talk,turn,free});
  }
  if(!now.turns.length&&!panel.hidden)void renderStart();void goOn();
 }
 // A diagnosis has a conversation of its own, so that nothing old misleads the model. While another answer is written it waits, and goes out by itself.
 function diagnose(what){
  const turn={id:crypto.randomUUID(),pictures:[],answer:'',model:model.value,think:talkLevels.sent(model.value),...what};
  now=fresh();now.turns.push(turn);if(run){turn.end='waits';wait(now,turn);void keep(now,turn);}
  open(false);render();if(!run)void ask(turn);
 }
 function tellEnd(talk,good,diagnosis=false){
  const go=()=>{open(hasKeys.matches);if(now!==talk){now=talk;render();}}; // On a phone the keyboard would come up over the answer.
  if(!seen()){opener.classList.add('news');if(diagnosis)toast(good?'診斷好了。':'診斷沒有答完。',!document.querySelector('dialog[open]')&&go,good?'看結果':'看原因');}else if(now!==talk)toast(good?'上一段對話回答好了。':'上一段對話沒有回答完。');
  if(!document.hasFocus()){titleMark=good?diagnosis?'✓ 診斷好了 · ':'✓ 回答好了 · ':'！ 沒有回答完 · ';showRuntime();}
  tellAway(good?diagnosis?'診斷好了':'回答好了':'沒有回答完',good?diagnosis?'新的提示詞寫好了。':'模型已經寫完。':'打開對話看原因。',go);
 }
 function send(){
  if(run&&run.talk!==now){toast('上一段對話還在回答，答完再送。');return;}
  if(pending){ // A picture that was just added goes along. Nothing goes that was typed after the click, and no question about a picture that did not arrive.
   const mine=pressed={batch:adding,draft:box.value,talk:now,misses}; // Pressed again meanwhile, only the last press counts. Else the first one sends, and the other finds an empty box.
   void mine.batch.then(()=>{if(pressed!==mine||misses!==mine.misses)return;if(mine.batch===adding&&mine.draft===box.value&&mine.talk===now)send();else toast('內容改過了，請再按一次送出。');});return;
  }
  pressed=null;
  const question=box.value.trim();if(!question&&!pictures.length)return;
  if(pictures.some(x=>x.waits&&!noctqShared.pictures.here(x.waits.name))){toast('照片還沒傳到。等它出現，或先移除它再送出。');return;}
  const turn={id:crypto.randomUUID(),question,pictures:pictures.map(x=>x.blob??{name:x.waits.name,w:x.waits.w,h:x.waits.h}),...(pictures.some(x=>x.told)?{told:pictures.map(x=>x.told)}:{}),...(pictures.some(x=>x.of)?{of:pictures.map(x=>x.of)}:{}),model:model.value,think:talkLevels.sent(model.value),...(whole?{whole}:{})};
  whole=false;
  if(!now.turns.length){log.replaceChildren();listing++;}
  words.asked();now.turns.push(turn);box.value='';letGo();log.append(build(turn).node);if(run)cutIn(turn);else void ask(turn);toTop(turn);remember();back();
 }
 // The answer stops where it is, and this is asked at once. The model sees what it had written until then.
 function cutIn(turn){
  const last=run.next??run.turn;last.on=true;Object.assign(turn,{answer:'',end:'next',error:'',detail:'',full:0});
  if(run.next){last.end='cutin';void keep(run.talk,last);}
  run.next=turn;run.stop.abort();for(const t of now.turns)draw(t);renderForm();
 }
 function again(turn){if(run)return;const {answer,end,error,detail,ask:id,full,model:by,think}=turn;turn.model=model.value;turn.think=talkLevels.sent(model.value);void ask(turn,answer?{answer,end,error,detail,ask:id,full,model:by,think}:turn.earlier);toTop(turn);back();}
 function renderForm(){
  const b=el('talkSend'),here=run?.talk===now,filled=!!box.value.trim()||!!pictures.length||!!pending,words=here?filled?'打岔':'停止':'送出';if(b.textContent!==words){b.lastElementChild.textContent=words;b.ariaLabel=b.title=words==='停止'?'停止回答':words;}
  b.disabled=!here&&!filled;el('talkStop').hidden=!here||!filled;
  const hint=here?'可以直接打岔，問下一句':hasKeys.matches?'輸入問題。Enter 送出，Shift＋Enter 換行':'輸入問題';if(box.placeholder!==hint)box.placeholder=hint;
  count();
 }
 // Before it is sent: what has no room any more. The person can send all of it anyhow.
 let counting=0;const roomLine=el('talkRoom');
 function count(){
  clearTimeout(counting);if(!panel.hidden)counting=setTimeout(async()=>{
   const talk=now,draft={id:'',question:box.value,pictures:pictures.map(x=>x.blob??x.waits),told:pictures.map(x=>x.told)},{used,fit}=await talkRoom.plan([...talk.turns.map(t=>t===run?.turn||t===run?.next?{...t,on:true}:t),draft],model.value,talkLevels.sent(model.value),{whole});
   if(talk!==now)return;const share=Math.round(used*100),text=whole&&used>1?'會全部附上，約是模型讀得下的 '+share+'%，可能讀不完。':fit?'這次放不下全部。'+fitWords(fit)+'。':used>.7&&(box.value.trim()||pictures.length)?'這次送出約占模型讀得下的 '+share+'%。':'';
   const [say,b]=roomLine.children;if(say.textContent!==text)say.textContent=text;b.textContent=whole?'放不下的不附':'全部附上';b.hidden=!fit&&!(whole&&used>1);roomLine.hidden=!text;
  },200);
 }
 roomLine.lastElementChild.onclick=()=>{whole=!whole;count();caret(box);};
 form.onsubmit=e=>{e.preventDefault();send();};
 // The same button sends and stops. With words in the box it cuts in, and a button beside it stops. The second half of a double click must not stop what the first one sent.
 const halt=e=>{if(e.detail<2){run?.stop.abort();caret(box);}};
 el('talkSend').onclick=e=>{if(e.currentTarget.textContent==='停止'){e.preventDefault();halt(e);}};el('talkStop').onclick=halt;
 box.oninput=()=>{renderForm();remember();};
 // Enter also ends a word in an input method. Such an Enter, and one that is still held down after it, never sends.
 box.addEventListener('compositionend',e=>{composedAt=e.timeStamp;});
 box.onkeydown=e=>{
  if(e.key!=='Enter'||e.shiftKey||e.altKey||e.isComposing||e.keyCode===229||!hasKeys.matches&&!e.ctrlKey&&!e.metaKey)return;
  e.preventDefault();if(!e.repeat&&e.timeStamp-composedAt>100)send();
 };

 // ---------- pictures ----------
 // area: at most so many squares of 32 pixels, see room.js.
 async function smaller(source,area=Infinity){
  if(typeof source==='string'){ // the address of a picture that the page shows with fewer pixels
   const r=await fetch(source,{cache:'no-store'});if(!r.ok)throw Error();source=await r.blob();
  }
  const picture=source instanceof Blob?await createImageBitmap(source):source,w=picture.naturalWidth??picture.width,h=picture.naturalHeight??picture.height,scale=Math.min(1,2048/Math.max(w,h),Math.sqrt(area*1024/(w*h))),cv=make('canvas');
  cv.width=Math.max(1,Math.round(w*scale));cv.height=Math.max(1,Math.round(h*scale));
  const ctx=cv.getContext('2d');ctx.imageSmoothingQuality='high';ctx.fillStyle='#fff';ctx.fillRect(0,0,cv.width,cv.height);ctx.drawImage(picture,0,0,cv.width,cv.height);picture.close?.();
  const blob=await new Promise(ok=>cv.toBlob(ok,'image/jpeg',.9));if(!blob)throw Error();return blob;
 }
 // A source is a picture, a file, or a function that brings one. The place of a picture that is still on its way is seen at once.
 function attach(sources,what='個檔案'){
  const ghosts=sources.map(()=>make('div','ref is-coming'));el('talkPictures').append(...ghosts);
  pending++;renderForm();showTiles();
  adding=adding.then(async()=>{
   let bad=0;for(const [n,s] of sources.entries()){try{const blob=await smaller(typeof s==='function'?await s():s);ghosts[n].remove();hold(blob,s.told,null,s.of);}catch{bad++;ghosts[n].remove();}}
   pending--;misses+=bad;showTiles();if(bad)toastError('有 '+bad+' '+what+'讀不到，沒有加入。');renderForm();caret(box);
  });
 }
 // told: what was asked for when it was drawn. That stands for the picture when it has no room any more.
 // waits: its name and size, when the bytes are still on another device or on the workbench.
 // of: {id, family} of the job that drew it, so that a proposal can change this very picture.
 function hold(blob,told='',waits=null,of=null){
  const x={blob,told:told??'',waits,of:of??null,at:Date.now()},tile=x.tile=make('div','ref has-file'),view=thumb(blob??waits,got=>{x.blob=got;x.waits=null;if(pictures.includes(x)){keepPictures();noctqShared.tell();}}),off=btn('×',()=>{drop(x);caret(box);},'ref-remove');
  off.ariaLabel=off.title='移除這張圖';tile.append(view,off);pictures.push(x);el('talkPictures').append(tile);showTiles();keepPictures();
 }
 function drop(x){pictures=pictures.filter(p=>p!==x);URL.revokeObjectURL(x.tile.querySelector('img').src);x.tile.remove();showTiles();keepPictures();}
 const showTiles=()=>{el('talkPictures').hidden=!el('talkPictures').childElementCount;renderForm();};
 function letGo(){for(const x of pictures)URL.revokeObjectURL(x.tile.querySelector('img').src);pictures=[];el('talkPictures').replaceChildren();showTiles();keepPictures();}
 const shownPicture=()=>{const photo=el('canvasPhoto');return !photo.hidden&&photo.complete&&photo.naturalWidth?photo:null;},add=el('talkAdd');
 add.addEventListener('toggle',()=>{if(add.open)el('talkCanvas').disabled=!shownPicture();});
 el('talkCanvas').onclick=()=>{const photo=shownPicture();add.open=false;if(photo){const source=photo.getAttribute('src')===photo.dataset.of?photo:photo.dataset.of;attach([Object.assign(()=>source,{of:placeIn(pictureHere())})]);}};
 const placeIn=j=>j?{id:j.id,family:familyOf(j)}:null;
 // Finished pictures of the workbench, the newest and the old ones. ids: of jobs.
 function bring(ids){
  const some=ids.filter(id=>{const j=everyJob().find(x=>x.id===id);return !j||j.result;});choosing=false;open();
  if(some.length)attach(some.map(id=>{const j=everyJob().find(x=>x.id===id);return Object.assign(async()=>{const r=await fetch('/image/'+id);if(!r.ok)throw Error();return r.blob();},{told:j?asked(j):'',of:placeIn(j)});}),'張圖');
  if(some.length<ids.length)toast('沒畫成的沒有圖，所以沒有加入。');
 }
 // The library is where they are chosen, with its search, its folders and all that is older.
 let choosing=false;
 function choose(){add.open=false;studio.library(true);if(showTrash)el('gallery').click();if(managing)el('manage').click();choosing=true;el('manage').click();}
 function bulk(){
  if(!managing)choosing=false;const b=el('bulkTalk');el('history').classList.toggle('for-talk',choosing);
  b.hidden=showTrash;b.disabled=!selected.size;b.classList.toggle('primary',choosing);if(choosing)el('manage').textContent='取消';b.title='加入對話';
 }
 el('talkLibrary').onclick=choose;el('bulkTalk').onclick=()=>{const ids=[...selected];el('manage').click();bring(ids);};
 new MutationObserver(()=>{if(el('history').hidden&&choosing&&managing)el('manage').click();}).observe(el('history'),{attributes:true,attributeFilter:['hidden']});

 el('talkPick').onclick=()=>{add.open=false;el('talkFile').click();};
 el('talkFile').onchange=()=>{const files=[...el('talkFile').files];el('talkFile').value='';if(files.length)attach(files);};
 // What the workbench adds to a question by itself. It can be read here, and left out.
 const rules=el('talkRules'),plain=el('talkPlain');plain.checked=read(localStorage,'noctq.talkPlain')===true;
 const showRules=()=>{const bare=plain.checked;{const s=rules.firstElementChild;s.title=bare?'指示：純 prompt':'指示';s.setAttribute('aria-label',s.title);rules.classList.toggle('bare',bare);}el('talkRulesNote').textContent=bare?'模型只收到你們的對話，不會多送任何字。':'每次提問，前面都會加上這段：';el('talkRule').hidden=bare;};
 rules.addEventListener('toggle',async()=>{
  if(!rules.open||el('talkRule').textContent)return;
  try{const r=await fetch('/api/talk');el('talkRule').textContent=(await r.json()).rules;}catch{el('talkRulesNote').textContent='讀不到內容，請再打開一次。';}
 });
 plain.onchange=()=>{write(localStorage,'noctq.talkPlain',plain.checked);showRules();};showRules();
 const carries=e=>e.dataTransfer?.types?.includes('Files');
 panel.addEventListener('dragover',e=>{if(carries(e)){e.preventDefault();desktop.classList.remove('drag');panel.classList.add('drag');}});
 panel.addEventListener('dragleave',e=>{if(!panel.contains(e.relatedTarget))panel.classList.remove('drag');});
 panel.addEventListener('drop',e=>{panel.classList.remove('drag');const files=[...e.dataTransfer?.files??[]];if(files.length){e.preventDefault();attach(files);}});
 for(const name of ['dragend','blur'])window.addEventListener(name,()=>panel.classList.remove('drag'));
 // A table from a spreadsheet comes with a picture of itself. Its words are what is meant.
 panel.addEventListener('paste',e=>{const files=[...e.clipboardData?.files??[]];if(files.length&&!e.clipboardData.types.includes('text/plain')){e.preventDefault();attach(files);}});

 // ---------- the panel ----------
 function open(focus=true){
  studio.info(false);studio.library(false);el('styleAnswer').hidden=true;
  if(panel.hidden){panel.hidden=false;if(log.childElementCount){log.scrollTop=place;seeEnd();look();}else render();}
  opener.classList.remove('news');metricsNext=0;void refreshHardware();tick();light();remember();count();aimAll();if(focus)caret(box,el('talkClose'));
 }
 function close(focus=true){place=log.scrollTop;panel.hidden=true;light();remember();leave();if(focus)opener.focus({preventScroll:true});}
 // The model leaves the card with the panel. An answer that is still written comes to its end first.
 function leave(){
  if(run)return;ended=null;
  void fetch('/api/gpu-release',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:'{"talk":true}'}).catch(()=>{}).then(()=>{metricsNext=0;void refreshHardware();}); // Without an answer it leaves by itself a little later.
 }
 const light=()=>opener.setAttribute('aria-expanded',String(seen()));
 const watch=new MutationObserver(()=>{light();if(seen())opener.classList.remove('news');});
 watch.observe(imagePreview,{attributes:true,attributeFilter:['open']});
 for(const id of ['styleAnswer','history'])watch.observe(el(id),{attributes:true,attributeFilter:['hidden']});
 opener.onclick=()=>open();el('talkClose').onclick=()=>close();
 el('talkNew').onclick=()=>{if(now.turns.length){now=fresh();render();}caret(box);};
 let press=null;
 el('talkFree').onclick=()=>{press?.();back();};
 // What the card means for the next question, whoever asks it: the conversation, or the window of a diagnosis.
 function cardNow(){
  // The reading of the card trails the end of an answer by up to two seconds, and the server needs a moment to see that it was stopped.
  // The model is still there then, or it is on its way out. A picture that waited for the answer takes the card at once.
  const lease=hardware?.lease,busy=lease?.state==='busy',ending=busy&&lease.mine&&lease.task==='talk'&&Date.now()<ended?.at+15000,next=(!busy||ending)&&(data.active?'image':data.analyzing?'vision':'');
  const stays=!!ended?.warm&&ended.model===model.value&&(ending||!busy&&!(Date.parse(hardware?.sampled_at)>ended.at)),tag=LARGE.find(([id])=>id===model.value)?.[1].split('/').pop();
  return cardLine({offline:pollingError,running:!!run,ending,outside:outsideNow(),lease:next?{state:'busy',mine:true,task:next}:stays?{state:'warm',mine:true,kept:'talk'}:lease,
   loaded:stays||!!hardware?.loaded?.some(name=>name===tag||name===tag+':latest'),seconds:usual()});
 }
 const free=line=>line.warn?freeOutside:()=>{ended=null;el('gpuRelease').click();};
 function tick(){
  if(panel.hidden)return;
  const line=cardNow(),text=el('talkCardText'),b=el('talkFree');if(text.textContent!==line.text)text.textContent=line.text;
  el('talkCard').classList.toggle('warn',!!line.warn);b.hidden=!line.button;if(b.textContent!==(line.button??''))b.textContent=line.button;b.disabled=releasing||freeing;
  press=free(line);
 }
 model.replaceChildren(...LARGE.map(([id])=>new Option(HELPERS[id],id)));fitNames(model);model.hidden=LARGE.length<2;
 {const kept=helperNamed(read(localStorage,'noctq.talkModel'));
  if(LARGE.some(([id])=>id===kept))model.value=kept;else if(quickest)model.value=quickest;}
 model.onchange=()=>{write(localStorage,'noctq.talkModel',model.value);tick();count();drawEfforts();};
 addEventListener('storage',e=>{const v=e.key==='noctq.talkModel'&&read(localStorage,e.key);if(LARGE.some(([id])=>id===v)){model.value=v;model.dispatchEvent(new Event('change'));}});
 effortChoice(el('talkThink'),{model:()=>model.value,chosen:id=>talkLevels.of(id),choose:(id,level)=>{talkLevels.choose(id,level);count();},say:text=>text&&toastError(text)});
 model.onkeydown=e=>{if(e.key==='Escape'&&e.target.localName==='option')e.stopPropagation();}; // It closes the list, and the panel stays.
 renderForm();
 // The database takes nothing any more while the page goes. This does, and the next page puts it back.
 // The question stands in the list of everything that is made or waits, too.
 queue.join(()=>{if(!run)return [];const stands=!run.turn.answer&&(run.state?.state??'wait')==='wait';return [{id:'q'+run.turn.id,title:(run.turn.shown??run.turn.question).trim()||'附圖的問題',sub:stands?'對話，等顯示卡':'對話，正在回答',doing:!stands,word:stands?'取消':'停止',act:async()=>{run?.stop.abort();}},...waits.map(({turn})=>({id:'q'+turn.id,title:turn.shown??turn.question,sub:'對話，等上一題答完',doing:false,word:'取消',act:async()=>callOff(turn)}))];});
 const PART='noctq.talkPart';addEventListener('pagehide',()=>{if(run?.turn.answer)write(sessionStorage,PART,{id:run.talk.id,turn:run.turn.id,answer:run.turn.answer});});
 opener.hidden=false;
 // A reload brings the conversation back. A new tab starts closed.
 if(last?.draft)box.value=last.draft;
 if(owed){
  pending++;
  adding=(async()=>{
   const left=await store('readonly',s=>s.get(DRAFT+last.tab)).catch(()=>null),kept=left?.pictures??[],had=owed;pending--;owed=0;kept.forEach((blob,i)=>hold(blob,left.told?.[i],null,left.of?.[i]));
   if(kept.length<had)void noctqShared.ready.then(()=>adding).then(()=>{if(pictures.length<had)toastError('剛才附上的圖片沒有留下來，請再加一次。');});renderForm();
  })();
 }
 void store('readwrite',s=>{ // The drafts of tabs that were closed.
  const r=s.getAll(IDBKeyRange.bound(DRAFT,DRAFT+'\uffff'));r.onsuccess=()=>{for(const d of r.result)if(d.changed<Date.now()-7*864e5)s.delete(d.id);};
 }).catch(()=>{});
 void (async()=>{
  try{
   const part=read(sessionStorage,PART);sessionStorage.removeItem(PART);
   if(part){const talk=named(await store('readonly',s=>s.get(part.id))),turn=talk?.turns.find(t=>t.id===part.turn);if(turn?.end==='cut'&&part.answer.length>turn.answer.length){turn.answer=part.answer;await keep(talk,turn);}}
   if(last?.id){const kept=named(await store('readonly',s=>s.get(last.id)));if(kept)now=kept;else if(heads.has(last.id))void openTalk(last.id,true);else unopened=last.id;}
  }catch{}
  if(!panel.hidden)render();else if(last?.open)open(false);starting=false;renderForm();void pickUp();
 })();
 // An answer that is on its way while nobody sees it, for the island.
 function going(){
  if(!run||seen())return null;
  const {turn,state,since,lost}=run,said=waitWords(lost?{state:'lost'}:state,(Date.now()-since)/1000,usual());
  return {question:turn.shown??turn.question,model:turn.model.split('/').pop(),...(turn.answer&&!lost?{title:'正在回答',detail:''}:said)};
 }
 // Notices and pictures stand above the words. When the keyboard comes up, the words and the button to send them stay in sight.
 {const show=()=>requestAnimationFrame(()=>{if(document.activeElement!==box)return;for(const e of [el('talkSend'),box])e.scrollIntoView({block:'nearest',behavior:'instant'});});box.addEventListener('focus',show);window.visualViewport?.addEventListener('resize',show);}
 // typing: something that opens by itself would take the box away. back: true when the box has the focus again.
 return {going,tick,card(){const line=cardNow();return {...line,press:free(line),busy:releasing||freeing};},bring,bulk,aim:aimAll,choosing:()=>choosing,diagnose,typing:()=>seen()&&(panel.contains(document.activeElement)||!!box.value.trim()||!!pictures.length),back:()=>{if(!panel.hidden)caret(box);}};
}
if(LARGE.length)talk=createTalk();
