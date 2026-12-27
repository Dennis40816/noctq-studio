// 診斷: a group of pictures and all that was asked for go into a new conversation together. The model looks for the reason why something does not get better, and writes one new prompt.
// The window chooses what goes along. The answer ends with a block that names the picture to go on from. The page makes a card of it, see markNext().
'use strict';
// BEGIN PURE
// Every picture has a tag, which stands on it too: 3 is version 3, 0 the person's own first file, B5 the base of version 5 that is no longer in the group, R3 the second picture of version 3.
const castName=tag=>tag==='0'?'起始圖':tag[0]==='B'?'版本 '+tag.slice(1)+' 的底圖':tag[0]==='R'?'版本 '+tag.slice(1)+' 的參考圖':'版本 '+tag;
const isVersion=item=>/^[1-9]\d*$/.test(item.tag),after=name=>name+(/\d$/.test(name)?' ':'');
// Two versions with the same one were asked for in the same words and settings. Only the seed can be another one.
function askedFor(job,base){
 const o=job.options??{};if(o.region_mask||job.reference2_url)return null; // Nobody can tell whether these are the same.
 return JSON.stringify([kindName(job),base,asked(job),o.expanded?job.prompt:'',o.preset,o.aspect,!!o.turbo,!!o.fine,o.sampler??'',o.schedule??'',o.negative??'',o.style?.name,o.style?.text,o.style?.lora,o.style?.strength]);
}
// Everything that belongs to the story of a group, oldest first. The numbers are those of the group window. now: the id of the picture that is looked at. older: so many versions are not loaded yet.
function castOf(jobs,now,older=0){
 const all=[...jobs].sort((a,b)=>a.created<b.created?-1:a.created>b.created?1:a.id<b.id?-1:1),number=new Map(all.map((j,i)=>[j.id,String(older+i+1)])),items=[],brought=new Map();
 for(const job of all){
  const tag=number.get(job.id),from=job.options?.previous;let base='';
  if(job.reference_url){
   base=number.get(from)??'';
   if(!base){ // The workbench keeps the base with every job, so it is still there. A job that has nothing else beside it can be gone on from later, see takeNext().
    const plain=!job.reference2_url&&!job.options?.region_mask;let item=brought.get(from??'');
    if(!item){item={tag:from?'B'+tag:'0',key:'base:'+(from??''),id:job.id,of:'reference',plain};brought.set(from??'',item);items.push(item);}
    else if(plain&&!item.plain)Object.assign(item,{id:job.id,plain});
    base=item.tag;
   }
  }
  if(job.reference2_url)items.push({tag:'R'+tag,key:'with:'+job.id,id:job.id,of:'reference2'});
  items.push({tag,key:job.id,id:job.id,of:'result',job,base,none:noPicture(job),now:job.id===now,ask:askedFor(job,base)});
 }
 return items;
}
// A picture that was drawn once more by itself has a sentence about what was missed. The person did not write it, and it may be the reason why it worked.
function addedTo(job,twin){
 const missed=job.options?.missed;if(!missed?.length)return '';
 const known=(job.prompt+'\n'+(twin?sentText(twin):'')).split('\n').map(l=>l.trim()),more=sentText(job).split('\n').map(l=>l.trim()).filter(l=>l&&!known.includes(l)).join(' ');
 return '工作台自動補畫，因為上一張沒有照做：'+missed.join('、')+'。'+(more?'送出時多加的字：'+more:'');
}
const cutAt=(text,most)=>most&&text.length>most?text.slice(0,most)+'（後面省略）':text;
// What the model is told of one version. A job without any words of the person only has a title, which is nobody's request. cast: what goes along. short: so many letters of the words that were written further.
function factsOf(item,cast,{liked=false,shown=true,quality=()=>'',lora=file=>file,turbo=true,short=0}={}){
 const {job,tag,base,none}=item,o=job.options??{},r=job.result,seed=r?.seed??o.seed,style=o.style,typed=o.refine||o.extend_only||o.cutout_only||o.style_only?'':asked(job).trim(),long=o.style_only?o.style_details?.trim()??'':o.expanded?job.prompt.trim():'',name=castName(tag),like=liked?'我比較喜歡這張':'';
 const twin=item.ask&&cast.find(x=>x.ask===item.ask&&Number(x.tag)<Number(tag)&&!x.job.options?.missed?.length),added=addedTo(job,twin?.job),other=twin&&Number.isInteger(seed)&&seed!==(twin.job.result?.seed??twin.job.options?.seed);
 const kind=kindName(job),steps=r?.steps?(turbo?r.turbo?'加速 ':'完整 ':'')+r.steps+' 步':'',head=twin?[(added?'我寫的字和設定同':'文字和設定同')+castName(twin.tag)+(other?(added?'，換了種子 ':'，只換種子 ')+seed:''),like]:[
  (kind==='生圖'?'新圖':kind)+(base?'，底圖是'+castName(base):'')+(job.reference2_url?'，參考圖是 R'+tag:''),
  [quality(o.preset),steps,o.sampler||o.schedule?'畫法 '+[o.sampler,o.schedule].filter(Boolean).join(' · '):'',r?.size?.join(' × '),Number.isInteger(seed)&&r?'種子 '+seed:''].filter(Boolean).join('，'),
  style?.name?'畫風「'+style.name+'」'+(style.lora?'，LoRA '+lora(style.lora)+'，強度 '+(style.strength??1):''):'',like];
 const checks=r?.checks?.level==='warn'?checkView(r.checks):null,saw=[ // The first sentence of a warning says what was seen. The others advise the person, and so does one that begins with 請.
  ...followPoints(r?.followed).map(p=>p.want+'，'+VERDICTS[p.verdict][1]+(p.verdict!=='yes'&&p.seen?'，看到的是'+p.seen.replace(/[。.]$/,''):'')),
  ...checks?.items.length?[checks.items.map(x=>[x.title,x.detail.split('。')[0]].filter(t=>t&&!t.startsWith('請')).join('：')).join('；')+(checks.share?'，'+checks.share:'')]:[]].join('；');
 return [[name,...head].filter(Boolean).join('｜'),
  ...twin?[]:['我寫的：'+(typed||'沒有寫字'),long&&long!==typed?'補寫後送出的：'+cutAt(long,short):'',o.negative?'排除詞：'+o.negative:''],added,
  saw?'工作台核對：'+saw:'',none?'沒有成品：'+none+(job.error&&none!=='已停止'?'，'+job.error.replace(/\s+/g,' ').trim():''):shown?'':'（這張只附文字，沒有附圖）'].filter(Boolean).join('\n');
}
// The names and values that this page really has.
function settingsText({quality=[],turbo=false,styles=[],ratios=[],pose=false}){
 const list=all=>all.join('、');
 return ['改圖和畫新圖都有：','- 畫質：'+quality.join('／')+'。',
  turbo&&'- 步數：加速／完整／40 步。在「進階」裡。從一張圖改時，換動作或加東西用加速。只改顏色這類小地方，而加速動到了別處時，改用完整。圖完全沒有變時，換步數沒有用，換種子和寫法。不用底圖重新畫時用完整：加速比較快，但是東西的數量、困難的姿勢和手比較容易畫錯。',
  '- 種子：留白是每次隨機，填數字就固定。','- 畫風：不指定'+(styles.length?'，或 '+list(styles):'')+'。有 LoRA 的畫風可以在「編輯」裡調強度，0.2 到 1.6。',
  '- 不要出現：寫不要的東西。改圖時由補寫改成那裡應該是什麼樣子，所以補寫關著就沒有作用。','- 補寫：開或關。開的時候，模型會先把我寫的字寫得更詳細再送出。改圖平常是關的。','- 張數：1 到 100。一次畫好幾張時，每張種子不同。改圖平常還會每張換個說法，要改的事一樣，一種說法改不動時可以多畫幾張。畫新圖開著補寫時，每張補寫不同內容。',
  '只有改圖時有：','- 底圖：可以換成這組的任何一張。','- 參考圖：再加一張圖，並寫明要從它拿什麼。','- 只改一部分：在底圖上塗出要改的範圍，只改那裡。',pose&&'- 照一張照片的姿勢：人物擺成照片裡的姿勢。',
  '- 畫面範圍：原圖比例，或延伸到 '+list(ratios)+'。','- 拿來：改這張／學畫風／寫成文字。',
  '只有畫新圖時有：','- 形狀：'+list(ratios)+'。','- 背景：一般／透明／無縫圖樣。','畫好之後可以做：放大精修、去背、延伸畫面。'].filter(Boolean).join('\n');
}
// How this model edits. docs/GUIDE.md says the same to the person.
const EDITS=`- 每次改圖，它都看得到底圖，也會照著底圖畫。要求寫得含糊時，它就照抄底圖，看起來像沒有改。
- 它只看得到底圖、參考圖和這一次的提示詞，看不到其他版本，也看不到以前的要求。「改回來」「像第一張那樣」對它沒有意義，「再大一點」太含糊。
- 最有效的是一句清楚的話：哪一樣東西、在畫面哪裡、改完是什麼樣子。例如「把桌上左邊的白色杯子換成藍色陶碗，碗裡裝著橘子」。
- 要拿掉東西時，寫出那個位置改完會看到什麼。例如「拿掉杯子，那裡只剩平整的木桌面」。
- 有東西不能跟著變時，直接寫出來。例如「腳踏車還停在他旁邊」。
- 連續改很多次，細節會一點一點走樣。這時回到比較早、比較好的那一張，把還要的改動合成一句，一次改完，會比接著最新的改好。
- 提示詞裡還留著很長的舊描述時，畫面會被拉回舊描述的樣子。
- 同一張底圖、同一句話，只換種子再畫，結果通常差不多。`;
const REPLY=`用「我最想改善的」那一行的語言回答。那一行沒有寫時，用臺灣慣用的繁體中文。整份回答簡短，照這個順序：
1. 主要原因：先用一句話說。
2. 要求有沒有做到：每個要求一行，寫版本、要求、有或沒有、圖上實際看到什麼。先看圖再判斷。工作台的核對可能看錯，以圖為準。看不出來就寫看不出來。結果相同的可以寫在一起。
3. 為什麼：一到三點，指出是哪個版本的哪些字，或哪個設定。
4. 設定：寫出名稱、改成什麼、為什麼。名稱和值用上面列出的。不用改就寫「設定不用改」。要改的也寫進第 5 點的「設定：」那一行，我按一下就會全部套用。
5. 最後給一個程式碼區塊，裡面是新的提示詞。第一行寫從哪一張改，第二行開始是提示詞，像這樣：
\`\`\`
底圖：版本 3
把左邊天空的紅色風箏放大，佔滿天空的左半邊，石橋和河面維持原本的樣子
\`\`\`
第一行只有三種寫法：「底圖：版本 N」、「底圖：起始圖」、「底圖：無」。「底圖：無」是不用底圖，重新畫一張。
第二行開始的字會原封不動交給繪圖模型，所以不要寫版本編號，也不要寫說明。
- 從一張圖改時：用一到三句，把所有還算數的要求合在一起，每一樣都寫出東西、位置和改完的樣子。那張圖上已經做到的不用再寫。
- 重新畫時：寫出整張圖完成後的樣子。
- 每個還算數的要求都要寫進去，照我的意思，不減弱，也不加強。前後衝突時，以後面的為準。用我寫要求時用的語言。
- 底圖優先選我比較喜歡的那張。選別張時，在第 4 點說明為什麼。
- 要改設定時，在「底圖：」下面加一行「設定：」，寫名稱和新的值，用、分開，例如「設定：畫風強度 0.8、張數 4」。能寫的有：步數、畫質、畫風、畫風強度、種子、張數、補寫、形狀。種子要隨機就寫「種子 隨機」。只寫和現在不一樣的，都不用改就不要寫這一行。
- 圖上一直多出我沒要的東西，或原本的排除詞要改時，再加一行「不要出現：」和東西的名稱，用、分開。這一行會換掉原本的，所以還需要的也要寫進去。全部不要了就寫「不要出現：無」。不用改就不要寫這一行。
- 這兩行的下一行才開始寫提示詞。
整份回答只放一個這樣的區塊。之後我再問，要給新的提示詞時，也用同樣的寫法。`;
// All that the model reads beside the pictures. cast: what goes along. shown: the tags of those whose picture does. liked: tags. total: the versions of the whole group.
// tell: how factsOf() names things. whole: the full words of the older versions too. known: the styles that need no words, because they come with the workbench.
function askText({cast,shown,note='',liked=[],now='',total=0,settings='',tell={},whole=true,known=[]}){
 const versions=cast.filter(isVersion),pictures=cast.filter(i=>shown.includes(i.tag)),brought=pictures.filter(i=>!isVersion(i)),styles=new Map(versions.map(i=>i.job.options?.style).filter(s=>s?.name&&s.text&&!known.includes(s.name)).map(s=>[s.name,s.text]));
 const full=new Set([...liked,now,...versions.slice(-2).map(i=>i.tag)]);
 const own=i=>i.tag==='0'?'0 是起始圖，是我自己加進來的，不是這裡畫的。':i.tag[0]==='B'?i.tag+' 是'+castName(i.tag)+'，它已經不在這組。':i.tag+' 是'+castName(i.tag)+'。';
 const parts=[['圖',[...pictures.length?['每張圖上方黑條裡的編號是工作台加的，不屬於圖的內容。'+(pictures.some(isVersion)?'編號 '+pictures.find(isVersion).tag+' 就是'+castName(pictures.find(isVersion).tag)+'。':''),...brought.map(own)]:['這次沒有附圖，請看文字和工作台的核對。'],
   (total>versions.length?'這組有 '+total+' 個版本，這裡是其中 '+versions.length+' 個，由舊到新':'由舊到新共 '+versions.length+' 個版本')+'，附上 '+pictures.length+' 張圖。'].join('\n')+'\n\n'
   +[...versions.map(i=>factsOf(i,versions,{...tell,liked:liked.includes(i.tag),shown:shown.includes(i.tag),short:whole||full.has(i.tag)?0:200})),...[...styles].map(([name,text])=>'畫風「'+name+'」的內容：'+cutAt(text.trim(),whole?0:200))].join('\n\n')],
  ['我最想改善的',note.trim()||'我沒有另外寫。請從比較新的要求看出我想要什麼。'],['我比較喜歡的',liked.map(castName).join('、')||'我沒有標。'],now&&['我正在看的',castName(now)],['這個繪圖模型怎麼改圖',EDITS],['可以調整的設定',settings],['請這樣回答',REPLY]];
 return (Math.max(total,versions.length)>1?'我用繪圖模型畫了一組圖，有些地方一直改不好。請把附上的圖和我寫過的要求一起看過，找出原因，再寫一句可以直接拿去用的新提示詞。':'我用繪圖模型畫了一張圖，想讓它更好。請把附上的圖和我寫過的要求一起看過，找出可以改善的地方，再寫一句可以直接拿去用的新提示詞。')+'\n\n'+parts.filter(Boolean).map(([name,text])=>'【'+name+'】\n'+text).join('\n\n');
}
// How large the pictures may be, and which of them go along. sizes: the tokens that each would take. order: which matter most. forced: those that the person put back.
// First all get smaller, down to a size where one still sees what is on them. Then the last in the order stay out. Whatever the person puts back goes along, and all get smaller for it.
const AREAS=[2100,1600,1200,900,600,400];
function fitCast(sizes,room,order=sizes.map((_,i)=>i),forced=[]){
 const need=(area,list)=>list.reduce((sum,i)=>sum+Math.min(area,sizes[i])+2,0),all=sizes.map((_,i)=>i),area=AREAS.find(a=>need(a,all)<=room);
 if(area||!all.length)return {area:area??AREAS[0],shown:all};
 const least=AREAS.at(-1),shown=new Set();let left=room;
 for(const i of order)if((left-=Math.min(least,sizes[i])+2)>=0)shown.add(i);else break;
 if(!shown.size)shown.add(order[0]); // One picture always goes along, however little room there is.
 for(const i of forced)shown.add(i);
 const list=all.filter(i=>shown.has(i));return {area:need(least,list)<=room?least:Math.max(64,Math.floor(room/list.length)-2),shown:list};
}
// The first line of the block: 底圖：版本 3. Gives the tag, '' for a new picture, '?' for something that nobody can read, null when it is no such line.
// The answer has the language of the person, so the line comes in simplified letters or in English too. An English one only counts when it names a picture.
const BASE_LINE=/^[\s>*_`#•-]*(?:\d{1,3}[.)、]\s*)?[\s*_]*(底[圖图]|base(?:\s+(?:image|picture))?)[\s*_]*(?:[:：=＝]|(?:[是為为用]|\s)(?=\s*(?:版本|第\s*\d|編號|编号|起始|[無无]\s*$)))[\s*_]*(.*)$/i;
const DIGITS={〇:0,零:0,一:1,二:2,兩:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9};
const numberOf=said=>{if(/^\d+$/.test(said))return Number(said);const [tens,ones]=said.includes('十')?said.split('十'):['0',said];return (tens===''?1:Number(DIGITS[tens]??tens))*10+(ones===''?0:DIGITS[ones]??NaN);};
function baseOf(line){
 const m=BASE_LINE.exec(line??'');if(!m)return null;
 const said=m[2].normalize('NFKC').replace(/[\s*_`「」『』【】[\]()"'“”。.#]/g,'').replace(/图/g,'圖').replace(/编号/g,'編號').replace(/张/g,'張').replace(/起始圖像|起始圖片/,'起始圖').replace(/^(?:version|ver|v)(?=\d)/i,'版本');
 const number=/^(?:第|版本|編號|圖)*(\d+)/.exec(said)?.[1]??/^(?:第|版本|編號|圖)+([〇零一二兩两三四五六七八九十]{1,3})/.exec(said)?.[1],n=number?numberOf(number):NaN;
 const tag=/^(?:無|无|没有|沒有|不用|不需要|none|nobase|new(?:image|picture)?$|新圖|畫新圖|重新畫|重新画)/i.test(said)?'':/^(?:起始圖|原圖|最初的圖|start(?:ing)?(?:image|picture)?$|original|(?:版本|編號)?0(?!\d))/i.test(said)?'0'
  :/^(?:版本|編號)?B\d+/i.test(said)?'B'+/\d+/.exec(said)[0]:Number.isInteger(n)&&n>0?(/^版本[^的]+的底圖/.test(said)?'B':'')+n:'?';
 return /^b/i.test(m[1])&&(tag==='?'||/^\d+$/.test(tag)&&n>0&&!/^(?:第|版本|編號|圖)*\d+$/.test(said))?null:tag;
}
const SAME_LINE=/(?:底[圖图]|base)[\s*_]*[:：=＝].*?(?:[\d〇零一二兩两三四五六七八九十]|[圖图]|[無无])[\s*_」』】)）]*(?:[，,。；;｜|]|\s(?!的底))[\s*_]*(.+)$/i; // Some models write all of it in one line.
// A line that only says what comes next, and the same words in front of the prompt itself.
const LABEL=/^[\s>*_`#•【-]*(?:\d{1,3}[.)、]\s*)?[\s*_]*(?:(?:新的?|new|正面|正向|主要?|完整|最終|最终|生圖|生图|繪圖|绘图|畫圖|画图|中文|英文|positive|main|final)\s*)*(?:提示[詞词](?:主[體体])?|prompt)(?:\s?[（(][^（()）\n]{0,30}[)）])?(?:如下)?[\s*_】]*[:：]?[\s*_]*/i;
const labelOf=text=>LABEL.exec(text.slice(0,120))?.[0]??'',isLabel=line=>{const said=labelOf(line);return !!said&&!line.slice(said.length).trim();};
const bare=text=>{const at=text.indexOf('\n'),said=labelOf(text);return (at>0&&isLabel(text.slice(0,at))?text.slice(at):/[:：][\s*_]*$/.test(said)?text.slice(said.length):text).trim()||text;};
// Reads what a model proposes: the words of the picture, and apart from them what must not be seen in it. The chat and the diagnosis use this one reader.
// A label counts at the start of a line, with a colon, alone on its line, or in brackets. So a sentence that only has such words in it stays whole.
const OUT_NOUN='(?:(?:負面|负面|反向|負向|负向|反面|拒絕|拒绝|排除)(?:的)?(?:提示)?(?:關鍵|关键)?[詞词字]|(?:負面|负面|反向|負向|负向)(?:提示|描述)|(?:提示[詞词]|prompt)\\s?[（(](?:負面|负面|反向|negative)[)）]|negative[ _-]?(?:prompts?|words|terms))';
const OUT_VERB='(?:(?:不要|避免|禁止|不希望|不想看到)出[現现](?:的)?(?:東西|东西|內容|内容|元素|[詞词])?|避免|排除(?:項目|项目|內容|内容)?|負面|负面|反向|negatives?|excludes?|avoid)';
const OUT_NAME=OUT_NOUN+'|'+OUT_VERB,ASIDE='(?:\\s?[（(【][^（()）【】\\n]{0,30}[)）】])?',COLON='[:：﹕]';
const OUT_HEAD=new RegExp('^[\\s>*_`#•\\-【\\[]*(?:\\d{1,3}[.)、]\\s*)?([\\s*_`#【\\[]*)(?:(?:以下|下面)是?)?(?:('+OUT_NOUN+')|'+OUT_VERB+')'+ASIDE+'(?:如下)?([\\s*_`】\\]]*)('+COLON+'?)[\\s*_`]*','i');
const OUT_INSIDE=new RegExp('(?:[。.！!；;，,][\\s*_【]{0,6}(?:'+OUT_NAME+')|[、\\s][*_【]{0,4}'+OUT_NOUN+')'+ASIDE+'[\\s*_】]{0,6}'+COLON,'gi');
// The label at the start of this line, or null. noun: no picture has such a word by itself. rest: what follows it.
function outHead(line){
 const text=line.trim(),m=OUT_HEAD.exec(text.slice(0,100));if(!m)return null;
 const rest=text.slice(m[0].length).trim(),noun=!!m[2],closed=!!m[4]||m[3].includes('】')||m[3].includes(']')||noun&&/\*\*|__/.test(m[1]+text.slice(0,4))&&/\*\*|__/.test(m[3]);
 return closed||!rest?{noun,rest,colon:closed}:null;
}
const signsIn=(text,sign)=>text.split(sign).length-1;
// Words in quotation marks that did not end yet: they stand in the picture.
const inQuotes=(before,after)=>[['「','」'],['『','』'],['“','”'],['《','》']].some(([a,b])=>signsIn(before,a)>signsIn(before,b)&&after.includes(b))||signsIn(before.replace(/\d"/g,''),'"')%2===1&&after.includes('"'); // 24" is a size.
const WRITTEN=/(?:寫|写|字|標語|标语|牌|說|说|says?|reads?|sign|words|text)[^。.]{0,30}[:：]\s*$/i; // What follows such a line is written in the picture.
const OTHER_LABEL=/^[\s*#>_\-]*(?:[^\s:：,，、。()（）[\]*]{1,8}|[a-z][a-z ]{0,20})[\s*_]{0,4}[:：]/i,isBullet=line=>/^\s*(?:[-*+•]|\d{1,2}[.)])\s/.test(line),goesOn=line=>/[、,，;；]\s*$/.test(line);
function itemsOf(text){
 const clean=text.trim().replace(/^[\s*_`]+|[\s*_`。.]+$/g,'');if(/^(?:無|无|没有|沒有|不用|不需要|none|n\/a|-)?$/i.test(clean))return [];
 const seen=new Set();
 return clean.split(/[、,，;；。\n]/).map(part=>{
  let word=part.trim().replace(/^[-*+•>_`\s]+|^\d{1,2}[.)]\s+|[*_`\s]+$/g,'').replace(/^(?:以及|或是|或者|and |or )/i,'').replace(/[.\s]+$/,'');
  if(/^[「『“"].*[」』”"]$/.test(word))word=word.slice(1,-1);
  if(signsIn(word,'(')!==signsIn(word,')')||/^\(.*\)$/.test(word))word=word.replace(/^\(+|(?::\d*\.?\d+)?\)+$/g,''); // Weights such as (text, logo:1.3) are of other programs.
  return word.trim();
 }).filter(word=>word&&!/^\d+$/.test(word)&&!seen.has(word.toLowerCase())&&seen.add(word.toLowerCase()));
}
// A short sentence behind the list can belong to it. One that says how something is to look belongs to the picture.
function listEnd(text){
 const at=text.search(/。(?=\s*[^\s*_`。])/),rest=at<0?'':text.slice(at+1).trim();
 return at<0||rest.length<=8&&!/要|保持|維持|维持|是|有|呈/.test(rest)?[text,'']:[text.slice(0,at),rest];
}
// {text, avoid}. avoid is missing when nothing is said about it, and [] when it says that there is nothing. text is empty when these are nothing but exclusions.
function promptParts(text){
 const lines=text.split('\n'),kept=[],out=[];let found=false;
 for(let at=0;at<lines.length;){
  const line=lines[at],head=outHead(line),said=kept.some(l=>l.trim());let taken=0,rest='';
  if(head&&!inQuotes(kept.join('\n'),lines.slice(at).join('\n'))){
   let end=at+1,words=[head.rest];const next=()=>{let k=end;while(k<lines.length&&!lines[k].trim())k++;return k;};
   if(!head.rest){
    const from=next();
    if(from<lines.length&&!outHead(lines[from])&&!isLabel(lines[from])){
     const list=isBullet(lines[from]);end=from+1;words=[lines[from]];
     // With a list, or behind the words of the picture, all lines up to the next gap belong to it. In front of them one line does, unless it goes on.
     for(let k=list?next():end;k<lines.length&&lines[k].trim()&&!outHead(lines[k])&&(list?isBullet(lines[k]):(said||goesOn(words.at(-1)))&&!OTHER_LABEL.test(lines[k]));k=list?next():end){words.push(lines[k]);end=k+1;}
    }
   }else while(goesOn(words.at(-1))&&end<lines.length&&lines[end].trim()&&!outHead(lines[end]))words.push(lines[end++]);
   if(!head.rest&&words.length===1&&!words[0]&&!head.colon)words=null;
   // "不要出現：狗" can also be written on a sign.
   if(words&&!head.noun){
    let k=kept.length-1;while(k>=0&&kept[k].trim()&&!WRITTEN.test(kept[k]))k--;
    const after=lines[end];
    if(k>=0&&kept[k].trim()||kept.at(-1)?.trim()&&after?.trim()&&!OTHER_LABEL.test(after)&&!isLabel(after))words=null;
   }
   if(words){const [list,more]=words.length===1?listEnd(words[0]):[words.join('\n'),''];out.push(...itemsOf(list));rest=more;taken=end-at;}
  }
  if(taken){found=true;if(rest)kept.push(rest);at+=taken;continue;}
  // All of it in one line, as some models write it: a sentence, and then the label.
  let cut=-1;for(const m of line.matchAll(OUT_INSIDE)){
   const from=m.index+1,before=line.slice(0,from);if(inQuotes(kept.join('\n')+before,line.slice(from))||/(?:寫|写|標|标|牌|說|说|says?|reads?)[^。.「『“"]{0,20}[:：][^」』”"]*$/i.test(before))continue;
   cut=from;break;
  }
  if(cut>=0){
   let end=at+1;const words=[line.slice(cut).replace(/^[\s*_]+/,'')];words[0]=words[0].slice(words[0].search(/[:：﹕]/)+1);while(goesOn(words.at(-1))&&end<lines.length&&lines[end].trim()&&!outHead(lines[end]))words.push(lines[end++]);
   const [list,more]=words.length===1?listEnd(words[0]):[words.join('\n'),''];out.push(...itemsOf(list));found=true;
   kept.push((line.slice(0,cut).replace(/[\s*_，,、]+$/,'')+(more?' '+more:'')).trim());at=end;continue;
  }
  kept.push(line);at++;
 }
 if(!found)return {text:bare(text.trim())};
 const rest=bare(kept.join('\n').replace(/\n{3,}/g,'\n\n').trim()).replace(/^[\s*_【]*(?:正面|正向|positive)[\s*_】]*[:：][\s*_]*/i,''),seen=new Set();
 return {text:isLabel(rest)?'':rest,avoid:out.filter(w=>!seen.has(w.toLowerCase())&&seen.add(w.toLowerCase()))};
}
// The field of a new picture. now: what stands there, null for the usual words. The usual ones that are still there stay, and nothing is there twice. add: his own stay too, else the new ones take their place.
function leftOut(now,usual,words,add=false){
 const parts=text=>text.split(/[,，、;；\n]/).map(w=>w.trim()).filter(Boolean),low=w=>w.toLowerCase(),mine=now??usual,known=new Set(parts(usual).map(low)),there=new Set(parts(mine).map(low));
 const base=add?mine.trim():[...known].every(w=>there.has(w))?usual:parts(mine).filter(w=>known.has(low(w))).join('，'),had=new Set(parts(base).map(low));
 const all=[base,...words.filter(w=>!had.has(low(w)))].filter(Boolean).join('，');return all===usual?null:all;
}
// What was added to the usual words, or all of it when they were changed.
const addedOut=(now,usual)=>now===null?'':(usual&&now.trim().startsWith(usual)?now.trim().slice(usual.length).replace(/^[\s,，、;；]+/,'').replaceAll('，','、'):now.trim());
// Of a diagnosis: a block with nothing else in it is the prompt itself.
const avoidOf=text=>{const parts=promptParts(text);return parts.text?parts:{text};};
// A block that has only exclusions, by its own words, its name, or the line right above it. Gives them, or null.
const plainEnd=block=>{const text=['words','heading'].includes(block?.kind)?block.text:block?.kind==='list'&&!block.items.at(-1).list?block.items.at(-1).text:'';return text.split('\n').at(-1).trim();};
const callsOut=line=>{const head=outHead(line);return !!head&&!head.rest||/[:：][\s*_]*$/.test(line)&&new RegExp(OUT_NOUN,'i').test(line)&&!new RegExp('(?:沒有|没有|不用|不需要|without|no)\\s?(?:'+OUT_NOUN+')','i').test(line)&&!/提示[詞词]|prompt/i.test(line.replace(new RegExp(OUT_NOUN,'gi'),''));}; // A line that names both says what the next words are of neither.
const EXPLAINS=/因為|因为|可以|如果|所以|工作台|欄|栏|建議|建议|because|you can|\bif\b/i; // Not a list, but a sentence about it.
function onlyOut(blocks,at){
 const block=blocks[at],above=callsOut(plainEnd(blocks[at-1])),list=words=>words.length&&words.every(w=>w.length<=40&&!EXPLAINS.test(w))?words:null;
 if(block.kind==='code'){
  const named=!!block.lang&&outHead(block.lang)?.rest==='';if(!named&&!PLAIN_CODE.test(block.lang))return null; // Some other file.
  const parts=promptParts(block.text);if(parts.avoid)return parts.text?null:parts.avoid;
  return parts.text===block.text.trim()&&(above||named)?itemsOf(block.text):null;
 }
 if(block.kind==='words'){const parts=promptParts(block.text);return parts.avoid&&!parts.text&&(parts.avoid.length||!callsOut(plainEnd(block)))?parts.avoid.length?list(parts.avoid):[]:above&&!parts.avoid&&!/[。！？!?].*\S/.test(block.text)?list(itemsOf(block.text)):null;}
 return block.kind==='list'&&above?list(itemsOf(block.items.map(i=>i.text).join('\n'))):null;
}
// The line with the settings to change. They come as [key, value], and what cannot be read comes back as it was written.
const SET_LINE=/^[\s>*_`#•-]*(?:設定|设定|設置|设置|settings?)[\s*_]*[:：][\s*_]*(.*)$/i,SET_KEYS=[['畫風強度','strength'],['風格強度','strength'],['步數','steps'],['畫質','quality'],['畫風','style'],['種子','seed'],['張數','count'],['補寫','write'],['形狀','shape']];
const SET_NAMES=Object.fromEntries([...SET_KEYS].reverse().map(([name,key])=>[key,name])),SET_OLD='数画质风强种张补写状开关随机',SET_NEW='數畫質風強種張補寫狀開關隨機',setWords=text=>text.normalize('NFKC').replace(/[数画质风强种张补写状开关随机]/g,c=>SET_NEW[SET_OLD.indexOf(c)]);
const SET_VALUES={
 steps:v=>/加速|turbo|^8\b/i.test(v)?'turbo':/完整|full|^25\b/i.test(v)?'all':/^40\b/.test(v)?'fine':'',
 write:v=>/^(?:開|打開|on\b)/i.test(v)?'on':/^(?:關|off\b)/i.test(v)?'off':'',
 seed:v=>/隨機|留白|random/i.test(v)?null:/^\d+/.exec(v)?.[0]??'',
 count:v=>{const n=Number(/^\d+/.exec(v)?.[0]);return n>0&&n<=100?String(n):'';},
 strength:v=>{const n=Number(/^\d*\.?\d+/.exec(v)?.[0]);return n>=.2&&n<=1.6?String(n):'';}, // As far as its slider goes.
};
function settingsOf(said){
 const set=[],unread=[];
 if(!/^\s*(?:不用改|不變|無|没有|沒有|none|-)?[\s。.]*$/i.test(said))for(const part of said.split(/[、，,;；｜|]/)){
  const text=part.replace(/[*_`。]/g,'').trim();if(!text)continue;
  const plain=setWords(text).replace(/^[「\s]+/,''),found=SET_KEYS.find(([name])=>plain.startsWith(name)),after=found&&plain.slice(found[0].length).replace(/^.*(?:→|->|改成|改為|換成)/,'').replace(/^[」\s:=是]+/,'').replace(/[」\s]+$/,'').replace(/^「/,'');
  const value=found&&after?SET_VALUES[found[1]]?SET_VALUES[found[1]](after):after:'';
  if(value===''||value===undefined||set.some(x=>x[0]===found[1]))unread.push(text);else set.push([found[1],value??'']);
 }
 return {set,unread};
}
const settingName=(key,value)=>key==='avoid'?'不要出現：'+(value||'清空'):SET_NAMES[key]+' '+({turbo:'加速',all:'完整',fine:'40 步',on:'開',off:'關'}[value]??(value||'隨機'));
// Both lines may stand in any order in front of the words.
function advice(text){
 let set=[],unread=[],avoid;
 for(let n=0;n<2;n++){
  const at=text.indexOf('\n'),line=at<0?'':SET_LINE.exec(text.slice(0,at));if(line&&!set.length&&!unread.length){({set,unread}=settingsOf(line[1]));text=text.slice(at+1).trim();}
  if(avoid===undefined){const told=avoidOf(text);text=told.text;avoid=told.avoid;}
 }
 return {text,...avoid?{avoid}:{},...set.length?{set}:{},...unread.length?{unread}:{}};
}
// Finds the new prompt in an answer: the last block that begins with the line about the base, or has that line above it, or else the last block.
// cast: {tag: {id, of}} of the pictures one can go on from. now: the one that was looked at. ended: no more words come, so a block without its end counts too.
function nextOf(blocks,{cast={},now='',ended=true}={}){
 const codes=blocks.map((b,at)=>({b,at})).filter(({b,at})=>b.kind==='code'&&(b.closed||ended)&&b.text.trim()&&!onlyOut(blocks,at)).reverse();
 const found=(at,said,text)=>{
  if(said==='0'&&!cast[0]&&cast[1])said='1'; // The first picture was made here.
  if(said?.[0]==='B'&&!cast[said])said=cast[said.slice(1)]?.from||said; // The base of version 5 can be a version itself.
  const versions=Object.keys(cast).filter(tag=>/^\d+$/.test(tag)&&tag!=='0'),base=said===''||said!==null&&cast[said]?said:cast[now]?now:versions.at(-1)??(cast[0]?'0':'');
  const instead=!base?'所以會畫新圖。':base===now?'先用你正在看的'+castName(base)+'。':'先用'+(base==='0'?'':'最新的')+castName(base)+'。';
  return {at,base,...advice(text),name:base&&castName(base),note:base===said?'':(said==='?'?'看不出它要從哪一張改，':said?after(castName(said))+'不在這組，':'它沒有寫從哪一張改，')+instead,...cast[base]};
 };
 const read=b=>{ // The line can also stand behind the marks that open the block.
  const lines=b.text.split('\n'),n=lines.findIndex(l=>l.trim()),lang=baseOf(b.lang);if(lang!==null)return [lang,bare(b.text.trim())];
  return [baseOf(lines[n]),bare(lines.slice(n+1).join('\n').trim())||SAME_LINE.exec(lines[n])?.[1]||''];
 };
 for(const {b,at} of codes){const [said,text]=read(b);if(said!==null&&text)return found(at,said,text);}
 const above=at=>{ // The words between this block and the one before it, the last line first. A line like 提示詞： may stand in between.
  const lines=[];for(let i=at-1;i>=0&&blocks[i].kind!=='code';i--)lines.unshift(...blocks[i].src.split('\n'));
  const all=lines.filter(l=>l.trim()).reverse();while(all.length&&isLabel(all[0]))all.shift();return all[0];
 };
 for(const {b,at} of codes){const said=baseOf(above(at));if(said!==null&&read(b)[0]===null)return found(at,said,bare(b.text.trim()));}
 const last=ended&&codes.find(({b})=>PLAIN_CODE.test(b.lang)&&read(b)[0]===null);return last?found(last.at,null,bare(last.b.text.trim())):null;
}
// The blocks of an answer, with the one that is the new prompt marked for nextTree(). turn: the diagnosis that the answer belongs to.
function markNext(blocks,turn,ended){
 const next=turn?.cast?nextOf(blocks,{cast:turn.cast,now:turn.now,ended}):null;if(!next)return blocks;
 return blocks.map((b,at)=>at===next.at?{...next,family:turn.group?.family??'',kind:'next',src:b.src+'\n'+JSON.stringify(next)}:b);
}
function nextTree({name,text,note,id,of,family,avoid,set=[],unread}){
 const all=[...set,...avoid?[['avoid',avoid.join('、')]]:[]],chips=all.map(([key,value])=>['button',[settingName(key,value)],{type:'button',class:'chip','data-do':'set','data-key':key,'data-value':value,'aria-pressed':'true',title:'再按一次就不套用這一項'}]);
 const button=(label,what,cls)=>['button',[label],{type:'button',class:cls,'data-do':what}],go=button('用這句'+(name?'改'+name:'畫新圖'),'next','primary');
 Object.assign(go[2],{'data-name':name,'data-id':id??'','data-of':of??'','data-family':family??''});
 return ['section',[['div',[['h3',['新提示詞 · '+(name?'從'+after(name)+'改':'畫新圖')]],...id?[['img',[],{src:'/api/thumb/'+id+(of==='result'?'':'?of='+of),alt:name}]]:[]],{class:'next-head'}],
  ['p',[text]],...all.length?[['div',chips,{class:'next-set',role:'group','aria-label':'一起套用的設定'}]]:[],...unread?[['p',['要自己改的設定：'+unread.join('、')],{class:'quiet'}]]:[],...note?[['p',[note],{class:'quiet'}]]:[],['div',[go,button('複製','copy','button'),button('繼續問','ask','button')],{class:'row'}]],{class:'next-step'}];
}
// END PURE

;(()=>{
 if(!LARGE.length)return; // Nobody could answer.
 const dialog=el('diagnoseDialog'),grid=el('diagnosePictures'),hint=el('diagnoseHint'),note=el('diagnoseNote'),way=el('diagnoseWay'),size=el('diagnoseSize'),words=el('diagnoseWords'),go=el('diagnoseGo');
 const make=(tag,cls='',text='')=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e;};
 // What was chosen for a group stays until the page is loaded again, so a window that was closed by mistake loses nothing.
 // out: taken out. put: pictures that go along although there is little room. marks: liked here. ours: those whose star was set here. off: a star that does not count this time.
 // busy: how many stars are on their way, by picture. picked: the ones that were ticked in the window of the group. only: those of them that go along, or null for the whole group.
 const kept=new Map(),fresh=()=>({note:'',out:new Set(),put:new Set(),marks:new Set(),ours:new Set(),off:new Set(),busy:new Map(),every:null,whole:false,line:false,picked:null,only:null});
 let family='',now='',mine=fresh(),cast=[],nodes=new Map(),loading=false,lost=false,due=false,reading=false,opener=null,stars=Promise.resolve();
 const jobs=()=>data.jobs.filter(j=>familyOf(j)===family&&!j.archived_at),lined=()=>{const j=jobs().find(j=>j.id===now);return j?stepsTo(j).filter(x=>familyOf(x)===family&&!x.archived_at).map(x=>x.id):[];};
 // The server knows how many there are. So many older ones are not loaded yet.
 const older=()=>{const all=jobs();return loading||lost?Math.max(0,groupAll(family,all.map(placeOf).find(Boolean))-all.length):0;},groupSize=()=>jobs().length+older();
 // Which of them the window shows: the whole group, or only the way that led to the picture that is looked at. That picture can be in the trash by now, and then there is no way to it.
 function castNow(){
  const all=castOf(jobs(),now,older()),line=new Set(mine.line&&!mine.picked?lined():[]);if(!line.size)return all;
  const tags=new Set(all.filter(i=>line.has(i.id)&&isVersion(i)).flatMap(i=>[i.tag,i.base,'R'+i.tag]));return all.filter(i=>isVersion(i)?line.has(i.id):tags.has(i.tag));
 }
 const belongs=(item,to)=>to.has(item.key)||!isVersion(item)&&cast.some(i=>isVersion(i)&&to.has(i.key)&&(i.base===item.tag||'R'+i.tag===item.tag));
 const chosen=item=>mine.only?mine.only.has(item.key)||!mine.out.has(item.key)&&belongs(item,mine.only)&&!isVersion(item):!mine.out.has(item.key);
 const starred=item=>!!item.job?.starred&&!mine.every&&!mine.off.has(item.key)&&!mine.busy.has(item.key),likes=item=>isVersion(item)&&!item.none&&(mine.marks.has(item.key)||starred(item));
 // Counts what would be sent. The model reads the words first, and the pictures get the room that is left.
 function plan(){
  const model=el('talkModel').value,level=talkLevels.sent(model),sent=cast.filter(chosen),pictures=sent.filter(i=>!i.none),liked=sent.filter(likes).map(i=>i.tag),at=cast.find(i=>i.now);
  const known=[...looks.map(x=>x.name),GAME_LOOK.name],settings=settingsText({quality:Object.values(presets).map(p=>p.label),turbo:!!PAGE.turboLora,styles:[...known,...ownLooks.map(x=>x.name)],ratios:Object.keys(ASPECT_NAMES),pose:!!PAGE.pose});
  const about={cast:sent,liked,now:at&&chosen(at)?at.tag:'',total:groupSize(),note:note.value,settings,known,tell:{quality:key=>presets[key]?.label??'',lora:file=>loraName(file),turbo:!!PAGE.turboLora}};
  const room=talkRoom.free(model,level)-4100,text=(shown,whole)=>askText({...about,shown,whole}),all=pictures.map(i=>i.tag); // 4000 for the questions that follow.
  const long=wordTokens(text(all,true)),less=wordTokens(text(all,false)),cuts=long>room/3&&less<long,whole=!cuts||mine.whole,left=room-(whole?long:less);
  const line=lined().reverse(),place=i=>likes(i)?0:i.now?1:isVersion(i)&&line.includes(i.id)?2+line.indexOf(i.id)/1e4:i.tag==='0'||i.tag==='1'?3:4,order=pictures.map((_,n)=>n).sort((a,b)=>place(pictures[a])-place(pictures[b])||b-a);
  const sizes=pictures.map(i=>talkRoom.shotTokens({area:2100,size:i.job?.result.size},model)),{area,shown}=fitCast(sizes,left,order,pictures.flatMap((i,n)=>mine.put.has(i.key)?[n]:[]));
  const tags=shown.map(n=>pictures[n].tag),first=pictures.find(i=>i.job?.result.size),[w,h]=first?sizeAt(...first.job.result.size,area,true):[0,0],round=n=>n>=100?Math.round(n/10)*10:n;
  return {sent,pictures,liked,cuts,whole,area,tags,text:sent.length?text(tags,whole):note.value.trim(),bare:sent.length?text([],true):'',each:w?round(w)+' × '+round(h):'',shots:shown.map(n=>({id:pictures[n].id,of:pictures[n].of,tag:pictures[n].tag,area,...pictures[n].job?{size:pictures[n].job.result.size}:{}}))};
 }
 // ---------- the pictures ----------
 function like(item){
  const {key}=item,on=likes(item),{busy,ours}=mine;
  const star=value=>{busy.set(key,(busy.get(key)??0)+1);stars=stars.then(async()=>{const good=await setStars([key],value),left=busy.get(key)-1;if(left)busy.set(key,left);else busy.delete(key);if(!good&&value)ours.delete(key);draw();});};
  if(!on){mine.off.delete(key);mine.marks.add(key);if(!item.job.starred||busy.has(key)){ours.add(key);star(true);}}
  else if(mine.ours.delete(key)){mine.marks.delete(key);star(false);}
  else{mine.marks.delete(key);if(item.job.starred){mine.off.add(key);toast('這次不算，收藏還在。');}}
  draw();
 }
 // × takes it out, ＋ puts it back. A picture that only had no room goes along when it is put back, and the others get smaller.
 function turn(item){
  const bare=item.node.hasAttribute('data-bare'),out=!chosen(item);
  if(bare&&!out)mine.put.add(item.key);
  else if(out){mine.out.delete(item.key);mine.only?.add(item.key);}
  else{mine.out.add(item.key);mine.only?.delete(item.key);mine.put.delete(item.key);}
  draw();
 }
 const seen=item=>item.job??{title:castName(item.tag),result:{url:'/'+item.of+'/'+item.id}},everything=()=>cast.filter(i=>!i.none).map(seen);
 const large=(item,trigger)=>openImagePreview(seen(item),trigger,everything);
 function tile(item){
  const node=make('article','exhibit'),own=isVersion(item),view=make(item.none?'div':'button','exhibit-picture'),told=make(item.none?'div':'button','exhibit-words'),foot=make('div','exhibit-foot'),drop=btn('',()=>turn(nodes.get(item.key).item),'exhibit-drop');let zoom=null;
  if(item.none)view.append(...lacking(item.job));
  else{
   const img=make('img');img.alt='';setThumb(img,item.job?item.job.result.thumb_url:item.of==='reference'?'/api/thumb/'+item.id+'?of=reference':'','/'+(own?'image':item.of)+'/'+item.id);view.type=told.type='button';view.append(img);
   if(own){const star=make('span','exhibit-star');setIcon(star,'',STAR);star.removeAttribute('aria-label');star.removeAttribute('title');view.append(star);
    zoom=make('button','exhibit-large');zoom.type='button';setIcon(zoom,'放大看','M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5');zoom.onclick=()=>large(nodes.get(item.key).item,zoom);} // A tap on the picture marks it, so the way to see it large has its own sign.
   view.onclick=()=>{const at=nodes.get(item.key).item;own?like(at):large(at,view);};told.onclick=()=>large(nodes.get(item.key).item,told);
  }
  told.append(make('b'),make('span'));foot.append(told,drop);node.append(view,...zoom?[zoom]:[],foot);return node;
 }
 const put=(node,text)=>{if(node.textContent!==text)node.textContent=text;};
 function drawTiles(plan){
  const several=new Set(jobs().map(placeOf)).size>1,seen=new Map(),shape=cast.find(i=>i.job?.result?.size)?.job.result.size;
  grid.style.setProperty('--shape',String(shape?Math.max(.75,Math.min(1.8,shape[0]/shape[1])):4/3));
  const front=mine.picked?[...cast].sort((a,b)=>belongs(b,mine.picked)-belongs(a,mine.picked)):cast; // The ticked ones first. They stay there, whatever is pressed.
  front.forEach((item,i)=>{
   const look=JSON.stringify([item.id,item.none,item.job?.result?.thumb_url]),old=nodes.get(item.key),entry=old?.look===look?old:{look,node:tile(item)},{node}=entry,view=node.firstChild,[told,drop]=node.lastChild.children;
   item.node=node;entry.item=item;seen.set(item.key,entry);
   const name=castName(item.tag),out=!chosen(item),bare=!out&&!item.none&&!plan.tags.includes(item.tag),on=likes(item),place=several&&item.job?noctqFolders.name(item.job)||'成品':'';
   node.toggleAttribute('data-out',out);node.toggleAttribute('data-bare',bare);node.toggleAttribute('data-liked',on&&!out);
   if(!item.none&&isVersion(item)){view.setAttribute('aria-pressed',String(on));view.setAttribute('aria-label','比較喜歡：'+name);}else if(!item.none)view.setAttribute('aria-label','放大看：'+name);
   put(drop,out||bare?'＋':'×');drop.title=out?'放回':bare?'也附上圖':'拿掉';drop.setAttribute('aria-label',drop.title+'：'+name);
   put(told.children[0],name+(item.now?' · 目前':''));put(told.children[1],[bare?'只附文字':'',place,item.job?saysOf(item.job):item.tag==='0'?'你加的圖':''].filter(Boolean).join(' · '));
   if(!item.none)told.setAttribute('aria-label','放大看：'+told.textContent);
   if(node.children.length>2)node.children[1].setAttribute('aria-label','放大看：'+name);
   if(grid.children[i]!==node)grid.insertBefore(node,grid.children[i]??null);
  });
  while(grid.children.length>cast.length)grid.lastElementChild.remove();nodes=seen;
 }
 // ---------- the window ----------
 function draw(){
  if(!dialog.open)return;
  const all=jobs(),line=lined(),total=groupSize(),away=older();
  for(const id of mine.ours)if(!mine.busy.has(id)&&all.length&&!all.find(j=>j.id===id)?.starred){mine.ours.delete(id);mine.marks.delete(id);} // Its star was taken away somewhere else.
  if(mine.every===null&&!loading){const done=all.filter(j=>j.result&&!j.missing);mine.every=done.length>1&&done.every(j=>j.starred&&!mine.ours.has(j.id));} // A star on every one says nothing about them, unless one was only given here.
  cast=castNow();const p=plan(),count=p.sent.filter(isVersion).length,places=new Set(all.map(placeOf)).size,missing=p.pictures.length-p.tags.length;
  put(el('diagnoseTitle'),total<2?'診斷這張圖':!count||count===total||loading&&!mine.only&&count===all.length?'診斷這組圖':count>1?'診斷這 '+count+' 張':'診斷其中 1 張');
  const part=mine.picked?.size??line.length,some=mine.picked?!!mine.only:mine.line;way.hidden=!part||part>=total;
  [...way.children].forEach((b,i)=>{put(b,!i?'整組 '+total+' 張':mine.picked?'勾選的 '+(mine.only?count:part)+' 張':'這張的來歷 '+part+' 張');b.setAttribute('aria-pressed',String(some===!!i));});
  put(hint,reading?p.shots.length?'另外附上 '+p.shots.length+' 張圖'+(p.each?'，每張約 '+p.each:'')+'。':'沒有附圖。':[loading?due?'較早的圖載入後，就會自己送出。':'正在載入較早的圖…':lost&&away>0?'較早的 '+away+' 張沒有載入。現在送出，就只看這裡的。':'',!cast.some(i=>isVersion(i)&&!i.none)?'這組沒有成品，只會送出文字。':total<2?'看這張圖和你寫過的字，再寫一句新提示詞。':mine.every&&!p.liked.length?'這組全部都收藏過，所以沒有先標。點圖標出比較喜歡的。':'點圖標出比較喜歡的，會存成收藏。不標也可以。',places>1?'這組放在 '+places+' 個地方，這裡的編號是整組一起算的。':''].filter(Boolean).join('\n'));
  const said=!p.sent.length?'沒有選任何一張，只會送出你寫的那一行。':missing?'圖太多，一次看不完。先附 '+p.tags.length+' 張圖，另外 '+missing+' 張只附文字。點 ＋ 就能放回。':p.area<400?'附 '+p.tags.length+' 張，每張縮到約 '+p.each+'，小地方可能看不清楚。':p.area<1200&&p.tags.length?'圖比較多，每張會縮到約 '+p.each+'。':'';
  put(size.children[0],[said,p.cuts&&!p.whole?'較早的補寫全文只附開頭。':''].filter(Boolean).join('\n'));size.children[1].hidden=!missing;size.children[2].hidden=!p.cuts||p.whole;size.hidden=!size.children[0].textContent;
  const wish=total<2?'想改善哪裡？':'哪裡一直改不好？';if(!note.placeholder.startsWith(wish)){note.placeholder=wish+'可以不寫';note.setAttribute('aria-label',wish);}
  put(go,due?'等圖載入…':'開始診斷');
  grid.hidden=reading;words.hidden=!reading;put(el('diagnoseShow'),reading?'回到圖片':'會送出的內容');el('diagnoseCopy').hidden=!reading;if(reading)put(el('diagnoseText'),p.text);else drawTiles(p);
 }
 // job: the picture that is looked at. ids: only these, the others are shown as taken out.
 function open(job,trigger=null,ids=null){
  if(dialog.open||!job)return;
  family=familyOf(job);now=job.id;mine=kept.get(family)??fresh();kept.set(family,mine);mine.picked=ids&&new Set(ids);mine.only=ids&&new Set(ids);mine.every=null;opener=trigger;reading=lost=due=false;loading=true;nodes=new Map();grid.replaceChildren();
  note.value=mine.note;dialog.showModal();draw();
  const near=()=>{if(!mine.picked)cast.find(i=>i.now)?.node?.scrollIntoView({block:'nearest'});},mark=family;near();
  void wholeFamily(family).then(()=>false,()=>true).then(missing=>{
   if(family!==mark||!dialog.open||!loading)return;const goes=due&&!missing;loading=due=false;lost=missing;draw();near();if(!cast.length){dialog.close();toast('這組圖已經不在圖庫裡。');}else if(goes)send();
  });
 }
 function send(){
  if(loading){due=true;draw();return;} // The numbers and the older pictures are not there yet. It goes out by itself when they are.
  const p=plan(),names=p.liked.map(castName).join('、'),wish=note.value.trim(),total=groupSize(),away=older();
  if(!p.text){toast('先點 ＋ 放回一張圖，或寫一句話。');return;}
  dialog.close();document.querySelector('.batch-dialog[open]')?.close();
  if(!p.sent.length){talk.diagnose({question:p.text});return;}
  const versions=p.sent.filter(isVersion),count=versions.length,at=cast.find(i=>i.now),topic=wish||saysOf((versions.find(i=>i.now)??versions.at(-1))?.job??{});
  talk.diagnose({question:p.text,shown:'診斷'+(total<2?'這張圖':count<total?' '+total+' 張中的 '+count+' 張':'這組 '+count+' 張'),topic,bare:p.shots.length?p.bare:'',
   about:[names&&'比較喜歡：'+names,wish&&'想改善：'+wish,away>0&&'較早的 '+away+' 張沒有載入，所以沒有一起看。'].filter(Boolean).join('\n'),shots:p.shots,group:{family,id:now},
   now:at&&!at.none?at.tag:'',cast:Object.fromEntries(cast.filter(i=>!i.none&&i.of!=='reference2').map(({tag,id,of,base})=>[tag,{id,of,...base?{from:base}:{}}]))});
 }
 // The way back of a phone leaves the text first, as the button beside it says.
 dialog.addEventListener('cancel',e=>{if(e.target===dialog&&reading){e.preventDefault();reading=false;draw();}});
 dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  due=false;
  if(dialog.contains(el('toast')))(document.querySelector('.batch-dialog[open]')??document.body).append(el('toast'));
  nodes=new Map();grid.replaceChildren();if(opener?.isConnected)opener.focus({preventScroll:true});opener=null;
 });
 note.oninput=()=>{mine.note=note.value;draw();};
 note.onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.isComposing){e.preventDefault();send();}};
 [...way.children].forEach((b,i)=>{b.onclick=()=>{if(mine.picked)mine.only=i?new Set(mine.picked):null;else mine.line=!!i;draw();grid.scrollTop=0;};});
 el('diagnoseShow').onclick=()=>{reading=!reading;draw();words.scrollTop=0;};el('diagnoseCopy').onclick=()=>void copy(plan().text,'已複製。');
 size.children[1].onclick=()=>{for(const i of cast)if(chosen(i))mine.put.add(i.key);draw();};size.children[2].onclick=()=>{mine.whole=true;draw();};
 go.onclick=e=>{if(!(e.detail>1))send();};
 // They go on at the canvas or in the conversation, so this window makes way first.
 for(const id of ['previewEdit','previewTalk'])el(id).addEventListener('click',()=>{if(dialog.open){opener=null;dialog.close();}},true);
 el('previewDiagnose').onclick=()=>{const job=data.jobs.find(j=>j.id===previewJob?.id);el('imagePreviewMenu').open=false;imagePreview.close();if(dialog.open)return;open(job,previewTrigger);};


 // ---------- in the conversation ----------
 // The question of a diagnosis: not the long text, but what was chosen.
 function card(turn){
  const node=make('div','asked-card'),row=make('div','asked-pictures'),text=make('div','asked-text'),most=8;text.hidden=true;text.append(make('p','',turn.question));
  const shotOf=({id,of,tag})=>everyJob().find(j=>of==='result'&&j.id===id&&j.result)??{title:castName(tag),result:{url:'/'+(of==='result'?'image':of)+'/'+id}},shots=()=>turn.shots.map(shotOf);
  const add=list=>{for(const shot of list){const {id,of,tag}=shot;
   const b=make('button'),img=make('img'),name=castName(tag);b.type='button';b.title=name;b.setAttribute('aria-label','放大看：'+name);img.alt=name;
   setThumb(img,of==='reference2'?'':'/api/thumb/'+id+(of==='result'?'':'?of='+of),'/'+(of==='result'?'image':of)+'/'+id);b.append(img,make('small','',name)); // The answer speaks of these numbers.
   b.onclick=()=>openImagePreview(shotOf(shot),b,shots);row.append(b);
  }};
  add(turn.shots.slice(0,most));
  if(turn.shots.length>most){const rest=btn('還有 '+(turn.shots.length-most)+' 張',()=>{rest.remove();add(turn.shots.slice(most));row.children[most].focus({preventScroll:true});},'text-action');row.append(rest);}
  const unfold=()=>{text.hidden=!text.hidden;more.textContent=text.hidden?'看送出的全文':'收起';},more=btn('看送出的全文',unfold,'text-action');
  text.append(btn('收起',()=>{unfold();more.focus({preventScroll:true});node.scrollIntoView({block:'nearest'});},'button')); // It stays at the lower edge while the text is read, which is many screens long.
  const again=btn('重新診斷',()=>open(data.jobs.find(j=>j.id===turn.group.id)??{id:turn.group.id,family:turn.group.family},again),'text-action'),deeds=make('div','row');
  const words=make('p');words.append(make('b','',turn.shown),turn.about?'\n'+turn.about:'');deeds.append(more,again);
  if(row.children.length)node.append(row);node.append(words,deeds,text);return node;
 }
 window.noctqDiagnose={open,card,sync:draw,button:(ids=[])=>ids.length>1?'診斷這 '+ids.length+' 張':ids.length?'診斷這張':'診斷'};
})();
