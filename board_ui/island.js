/* The island: one pill near the top that says what the workbench does right now, and the page of that work, which grows out of the pill.
   While nothing runs it rests: no pill, only a small sign of the graphics card. The card is on its page in every state, and board.js writes its numbers there.
   Below what goes on stand the last tasks, and a press on one shows it in the same form. They are read only while the page is open.
   Else it asks the server for nothing but the training, as its window does. Everything else is what board.js knows: it calls look() whenever that may have changed, and ended(), again() and series() for what is over.
   Which words, rows and buttons there are is decided in the pure part, for the phone and the desktop alike. tests/ui-logic.test.cjs runs it without a page. */
// BEGIN PURE
const isleView=(()=>{
 // The stages of a picture in the order in which they happen, with the words of the server that belong to them.
 const STAGES=[
  ['wait','等待顯卡',/^(已送出|排隊中|檢查顯卡|等待顯卡|ComfyUI 沒有回應)/],
  ['load','載入模型',/^(載入模型與準備|接回)/],
  ['write','補寫細節',/^(補寫|校對|補上|等補寫|載入 )/],
  ['draw','繪製',/^(載入生圖模型|取樣中|生成中)/],
  ['end','收尾',/^(解碼中|處理與儲存|貼回選區|檢查成品)/],
 ];
 const stageKey=stage=>STAGES.find(s=>s[2].test(stage??''))?.[0]??'';
 const away=stage=>/^ComfyUI 沒有回應/.test(stage??''),reason=stage=>/^等待顯卡：([\s\S]+)$/.exec(stage??'')?.[1]??(away(stage)?stage:'');
 // The step of ComfyUI that a failure names. The page may never have seen that stage when it broke at once.
 const brokeIn=j=>{const at=/ComfyUI 在 (\S+) 步驟(?:停止|失敗)/.exec(j.error??'')?.[1]??'';return /Sampler/.test(at)?'draw':/^(VAEDecode|Save)/.test(at)?'end':'';};
 const halted=j=>j.status==='failed'&&/^(已停止|停止後)/.test(j.stage??'');

 // ---- time ----
 const pad=n=>String(n).padStart(2,'0');
 const span=s=>{const n=Math.max(1,Math.round(s));return n<60?n+' 秒':n<3600?Math.floor(n/60)+' 分'+(n%60?' '+pad(n%60)+' 秒':''):Math.floor(n/3600)+' 小時'+(Math.floor(n%3600/60)?' '+Math.floor(n%3600/60)+' 分':'');};
 const longLeft=s=>s<600?span(roundLeft(s)):span(Math.round(s/60)*60);
 const shortLeft=s=>s<100?span(Math.min(95,roundLeft(s))):span(Math.round(s/60)*60); // For the closed island: never minutes and seconds.
 const rowTime=s=>s<60?Math.max(1,Math.round(s))+' 秒':s<3600?Math.floor(s/60)+':'+pad(Math.floor(s%60)):span(s); // Beside a stage there is little room.
 const clockAt=ms=>{const d=new Date(ms);return pad(d.getHours())+':'+pad(d.getMinutes());};

 // ---- shape ----
 const RATIOS={'16:9':16/9,'9:16':9/16,'1:1':1,'4:3':4/3,'3:4':.75,'3:2':1.5,'2:3':2/3};
 const ratioName=r=>Object.entries(RATIOS).map(([k,v])=>[k,Math.abs(r/v-1)]).sort((a,b)=>a[1]-b[1]).filter(x=>x[1]<.035)[0]?.[0]??'';
 const helping=job=>job.helpers??(job.reference2_url?[{url:job.reference2_url}]:[]); // The pictures that help with an edit.
 const wayUp=r=>r>1.03?'橫式':r<.97?'直式':'方形';
 // The size of the picture to come, by the rules of the server. base: {w, h, exact} of the picture that an edit begins with. exact: false while only the proportions are known.
 function shapeOf(job,{presets,limits,own},base){
  const o=job.options??{},p=presets[o.preset],made=job.result?.size,size=(wh,exact=true)=>({w:wh[0],h:wh[1],exact});
  if(made)return size(made);
  if(!job.reference_url){
   const typed=ownSize(o.aspect,own),known=typed??(o.backdrop==='tile'?p?.render:p?.text)?.[o.aspect||'16:9'];
   return known?size(known):size([16,9],false);
  }
  if(o.size)return size(o.size);
  if(!base)return size(o.extend?o.extend.split(':').map(Number):[1,1],false);
  const whole=[base.w,base.h];
  if(o.extend)return size(extendSize(p,...whole,o.extend)??o.extend.split(':').map(Number),base.exact);
  if(o.refine)return size(refineSize(limits.refine,...whole)??whole,base.exact);
  const side=o.region_mask?0:editSide(p,...whole,helping(job).length?o.helper_size||'small':'');
  return size(side?encodedSize(...whole,side):whole,base.exact);
 }

 // ---- the way ----
 // log: {key: [from, to]} in ms, what this page saw itself, step: [n, total] and written: true. A stage that was over before the page looked has no time, and none is made up.
 function wayOf(job,{log={},looking=null,again=false,slow=false,now,does}){
  const o=job.options??{},t=job.result?.timing,ended=['done','failed'].includes(job.status),writes=!!(o.expand||log.written||log.write||t?.write>0);
  let list=STAGES.filter(s=>s[0]!=='write'||writes).map(([key,name])=>({key,name}));
  if(writes&&slow)list.splice(1,2,list[2],list[1]); // A large model writes before ComfyUI begins.
  const at=ended?-1:list.findIndex(s=>s.key===(stageKey(job.stage)||(job.status==='waiting'?'':'wait')));
  const known=t&&{wait:t.wait,load:t.prepare,write:t.write,draw:t.sample,end:(t.decode??0)+(t.save??0)+(t.composite??0)+(t.check??0)};
  const broken=job.status==='failed',broke=broken?Math.max(0,list.findLastIndex(s=>log[s.key]),list.findIndex(s=>s.key===brokeIn(job))):-1;
  list=list.map((s,i)=>{
   const mine=log[s.key],gone=mine?.[0]?((mine[1]??now)-mine[0])/1000:null;
   if(!ended&&i===at){
    const row={...s,state:'now',time:gone>=1?rowTime(gone):''};
    if(s.key==='draw'&&job.stage==='取樣中'&&job.total>0){const share=Math.min(1,job.step/job.total);return {...row,share,count:job.step+' / '+job.total+' 步',percent:Math.round(share*100)+'%'};}
    const goes=does??doingOf(job.stage),ahead=/^(?:補寫|校對描述，)第 (\d+) 件（排隊中）/.exec(job.stage),checks=goes.pen>=0&&goes.short==='校對描述'; // ahead: a large model writes for the line too before it leaves the card.
    return {...row,note:checks?goes.says:goes.of?'第 '+(goes.pen+1)+' 份，'+goes.of:ahead?'也寫排隊中的，第 '+ahead[1]+' 件':s.key==='write'?goes.pen<0?goes.says:'':s.key==='draw'?/^生成中/.test(job.stage)?'收不到進度，圖照樣在畫':'載入生圖模型':s.key==='end'?{解碼中:'解碼',處理與儲存:'存檔',貼回選區:'貼回選區',檢查成品:'檢查成品'}[job.stage]:reason(job.stage)};
   }
   if(broken&&i===broke)return {...s,state:halted(job)?'halt':'bad',time:'',note:s.key==='draw'&&log.step?'停在第 '+log.step[0]+' / '+log.step[1]+' 步':''};
   const done=broken?i<broke:ended||i<at,took=known?known[s.key]:gone;
   return {...s,state:done?'done':'next',time:done&&took>=.5?rowTime(took):''};
  });
  if(o.follow&&!broken){
   const points=followPoints(job.result?.followed),seen=!!job.result?.followed,missed=points.filter(p=>p.verdict==='no').map(p=>p.want),lost=looking?.failed?.id===job.id;
   list.push({key:'check',name:'看圖核對',state:seen?'done':lost?'bad':looking?.now===job.id?'now':'next',time:'',note:missed.length?'沒有照做：'+missed.join('、'):lost?'沒有核對成功':''});
   if(o.redraw&&(!seen||missed.length))list.push({key:'again',name:'自動重畫',state:job.result?.redrawn?'done':again?'now':'next',time:'',note:seen||again?'':'沒照做才會'});
  }
  return list;
 }

 // ---- which one goes first, and what it says ----
 const TRAIN={describe:'寫描述',check:'檢查描述',cut:'去背',train:'訓練',try:'試畫'},TRAINED={describe:'描述寫好了',check:'描述檢查好了',cut:'去背做好了',train:'練好了',try:'試畫好了'};
 const READ=[['prepare','整理參考圖'],['gpu','檢查顯卡'],['loading','啟動讀圖服務'],['analyze','讀圖'],['release','讓出顯存']];
 const upright=s=>[ratioName(s.w/s.h),wayUp(s.w/s.h)].filter(Boolean).join(' ');
 const framed=(s,more)=>({...s,ratio:s.w/s.h,name:ratioName(s.w/s.h),up:wayUp(s.w/s.h),...more});

 // n: what is told about a job that is over. Without it the job goes on, or is the next one.
 function drawing(v,w,j,n){
  const {data,now}=w,o=j.options??{},done=j.status==='done',halt=halted(j),bad=j.status==='failed'&&!halt,going=!n&&j.status!=='waiting'&&!done;
  const key=stageKey(j.stage)||'wait',why=going?reason(j.stage):'',stage=key==='wait'&&!why?'準備中':STAGES.find(s=>s[0]===key)[1];
  const left=going&&!w.lost&&!why?w.left:null,gone=(now-Date.parse(j.created))/1000,stop=going?data.stop:null,asks=!!stop?.requested||going&&w.pressed;
  const shape=shapeOf(j,w,w.base(j)),alike=!!j.reference_url&&!o.extend;
  Object.assign(v,{kind:'draw',id:j.id,tone:bad?'need':'run'});
  v.shape=framed(shape,{src:(j.result&&(w.seen?.(j.result)??j.result.url))??(n?n.last??'':j.preview?w.preview(j):''),sharp:!!j.result,under:!j.result&&alike?j.reference_url:'',base:j.reference_url??'',dim:bad||halt||!!w.lost,dash:!!why||!!w.lost,
   seen:going&&w.onCanvas, // The page behind shows the growing picture itself. Then the small frame only keeps its edge.
   share:done||key==='end'?1:j.stage==='取樣中'&&j.total?j.step/j.total:0});
  // While its words are written that is what it says, in the words of the page behind it, see doing() in board.js. How long still stands beside it.
  const log=w.log(j.id),b=n?n.batch:data.batch,writes=going&&key==='write',does=writes?w.doing?.(j)??doingOf(j.stage,{nth:Math.max(0,b?.ids.indexOf(j.id)??0),many:b?.vary?b.total:1}):undefined;
  if(does?.pen>=0)v.shape.words=does.words?.(does.pen); // They stand where the picture will be.
  v.way=wayOf(j,{does,log,looking:data.looking,again:data.jobs.some(x=>x.id===data.redrawing&&x.options?.redraw_of===j.id),slow:w.slow(j),now});
  const time=left==null?'':left<1.5?'快好了':'剩 '+longLeft(left),short=left==null?'':left<1.5?'快好了':'剩 '+shortLeft(left),first=writes?does.says:!why?stage:away(j.stage)?'等待 ComfyUI':'等待顯卡';
  const nothing=done&&!(n&&b?.total>1)&&!!j.result?.checks?.items?.some(i=>i.code==='unchanged'); // It is not the answer, so it is not called one.
  v.big=nothing?'沒有改到':done?'畫好了':halt?'已停止':bad?'沒畫成':asks?'停止中':writes?first:time||first;v.say=done||halt||bad||asks?v.big:writes?does.short:short||first;
  const again=data.redrawing===j.id,whole=!!n&&b?.total>1,took=n?.took!==undefined?n.took:whole?(Date.parse(b.ended)-Date.parse(data.jobs.find(x=>x.id===b.ids[0])?.created))/1000:j.result?.timing?.total??j.result?.seconds;
  v.sub=done?[took>0&&(whole?'整組用了 ':'用了 ')+span(took),n?.again&&(n.missed.length?'上一張沒有照做「'+n.missed.join('、')+'」，所以補畫了這張':o.ladder&&o.broken==='unchanged'?'上一張看不出有改動，所以換做法畫了這張':'上一張是壞的，所以重畫了這張')].filter(Boolean):halt?[n?.back?'句子已放回輸入框':'']:bad?[j.error||'沒有回報原因']:
   [writes&&!asks&&does.far,o.ladder&&!asks?o.round?'換做法再畫（第 '+o.round+' 次：'+o.ladder.name+'）':'換一個種子再畫':time&&!asks?again?'自動重畫'+(o.round>1?'，第 '+o.round+' 次':''):key==='draw'?'繪製中':writes?time:first:again?'自動重畫':'',gone>=1&&(why?'已等 ':'已用 ')+span(gone),left>120&&'約 '+clockAt(now+left*1000)+' 畫好'];
  v.step=j.stage==='取樣中'&&j.total&&going?j.step+' / '+j.total:writes&&!asks?short:'';if(writes&&!asks)v.whole=first;
  const steps=j.result?.steps,seed=j.result?.seed??o.seed; // While it is drawn the way shows the steps. Here they would make the line longer in the middle of the work.
  v.what={id:j.id,asked:w.says(j),sent:w.sent(j)!==w.asked(j)?w.sent(j):'',soon:going&&!!o.expand,pictures:[...helping(j).map(h=>[h.url,'參考圖']),...(j.style_urls??[]).map(u=>[u,'畫風參考'])].filter(p=>p[0]),
   facts:[w.kind(j),o.style?.name&&'畫風「'+o.style.name+'」'+(o.style.strength&&o.style.strength!==1?' '+o.style.strength:''),w.presets[o.preset]?.label,steps&&steps+' 步'+(o.turbo?'（加速）':''),Number.isInteger(seed)&&'種子 '+seed,w.unet&&w.unet.replace(/\.safetensors$/,'')].filter(Boolean)};
  if(b&&b.total>1&&(n||b.current===j.id)){
   const at=b.total-(b.left??0),sum=w.batchLeft,rest=b.total-b.done,pen=does?.pen>=0?does.pen:-1;v.of=n?'':writes?does.of:at+'/'+b.total;
   v.series={title:!n?pen<0?'第 '+at+' 張，共 '+b.total+' 張':'共 '+b.total+' 張':rest?'畫好 '+b.done+' 張，共 '+b.total+' 張':b.total+' 張都畫好了',time:!n&&sum&&!w.lost&&!why?'全部剩 '+longLeft(sum)+(sum>120?'，約 '+clockAt(now+sum*1000):''):'',
    frames:Array.from({length:b.total},(_,i)=>{const x=data.jobs.find(y=>y.id===b.ids[i]),runs=!n&&x?.id===j.id;return {n:i+1,id:x?.id??'',src:x?.result?.thumb_url??(runs&&x.preview?w.preview(x):''),state:pen===i?'now':!x?n?'none':'next':x.result?'done':x.status==='failed'?halted(x)?'halt':'bad':pen<0?'now':'next',...(pen===i?{says:does.says}:{}),share:runs&&x.total?x.step/x.total:0};})};
   if(n&&rest){v.big=halt?'已停止':'沒有畫完';v.say=v.big;v.sub=['畫好 '+b.done+' 張，共 '+b.total+' 張',!halt&&(j.error||b.reason)];}
   if(n&&!rest&&b.warned){v.sub.push('其中 '+b.warned+' 張請確認');v.ask=true;}
   if(n)v.missing=rest; // Not v.rest: that one says that nothing goes on.
  }
  if(going){
   const many=!!b?.left;
   if(asks)v.foot.push({do:'stop',icon:'stop',word:'停止中',off:true});
   else if(stop){v.foot.push({do:'stop',icon:'stop',word:many?'停止整組':'停止',only:!many});if(many)v.foot.push({do:'rest',icon:'done',word:'畫完這張就停'});}
   v.foot.push({do:v.series?'group':'show',icon:'go',word:v.series?'看這一組':'到畫面上看',only:v.foot.length>1});
   v.stop=!!stop&&!asks;v.stopping=!!stop&&asks;
   if(stop?.problem&&!w.pressed){v.tone='need';v.say=v.big='還沒停下來';v.sub=[];v.told=stop.problem;v.stop=!stop.requested;v.foot=[{do:'stop',icon:'stop',word:'再停一次',main:true,off:!!stop.requested}];}
  }else if(n){
   if(v.missing)v.foot.push({do:'more',icon:'back',word:'帶回設定，準備剩下 '+v.missing+' 張',main:true},...(b.done?[{do:'group',icon:'go',word:'看這一組',only:true}]:[]),...(bad?[{do:'seen',icon:'cross',word:'知道了',only:true}]:[]));
   else if(done)v.foot.push(v.series?{do:'group',icon:'go',word:'看這一組',main:true}:{do:'show',icon:'go',word:'看這張圖',main:true},...(n.again&&n.first?[{do:'first',icon:'back',word:'看上一張'}]:[]));
   else if(halt)v.foot.push(n.back?{do:'box',icon:'pen',word:'回到輸入框',main:true}:{do:'redo',icon:'back',word:w.redo(j,'帶回設定'),main:true});
   else v.foot.push({do:'redo',icon:'back',word:w.redo(j,'帶回設定'),main:true},{do:'seen',word:'知道了'});
   v.fresh=done;
  }else v.foot.push({do:'show',icon:'go',word:'到畫面上看'});
  return v;
 }

 function reading(v,w){
  const {now,phone}=w,{word,stage,started,usual,picture}=w.reading,at=READ.findIndex(s=>s[0]===stage),gone=Math.max(0,(now-started)/1000),left=usual&&usual>gone?usual-gone:null,share=usual?Math.min(.97,gone/usual):0,stop=w.data.stop,asks=!!stop?.requested||!!stop&&w.pressed;
  Object.assign(v,{kind:'read',icon:'eye',share,say:asks?'停止中':left?(phone?'':word+'，')+'剩 '+shortLeft(left):word,big:asks?'停止中':left?'剩 '+longLeft(left):word+'中',
   sub:[(left||asks)&&word+'中',started&&'已用 '+span(gone)],stop:!!stop&&!asks,stopping:asks,
   way:at<0?[]:READ.map(([key,name],i)=>({key,name:word==='讀圖'?name:key==='loading'?'啟動模型':key==='analyze'?word:name,state:i<at?'done':i===at?'now':'next',time:''})),
   foot:[...(stop?[{do:'stop',icon:'stop',word:asks?'停止中':'停止',off:asks}]:[]),{do:'box',icon:'go',word:'回到輸入框'}]});
  if(picture)v.shape=framed({w:picture.w,h:picture.h,exact:true},{src:picture.src,sharp:true,under:'',base:'',share});
  return v;
 }

 // A video of the page /video. Its first picture stands beside it when it has one.
 function filming(v,w){
  const f=w.film,left=f.stopping?null:f.left,going=f.state==='drawing';
  Object.assign(v,{kind:'film',icon:'film',id:f.id,share:f.share,say:f.stopping?'停止中':left?'剩 '+shortLeft(left):going&&f.share?'做影片':f.says,big:f.stopping?'停止中':left?'剩 '+longLeft(left):'做影片',
   sub:[f.stopping?'':left?'做影片，'+f.says:f.says,f.gone>=1&&'已用 '+span(f.gone),left>120&&'約 '+clockAt(w.now+left*1000)+' 做好'],stop:!f.stopping,stopping:f.stopping,
   what:{asked:f.words,sent:'',pictures:f.src?[[f.src,'開頭圖']]:[],facts:[]},foot:[{do:'stop',icon:'stop',word:f.stopping?'停止中':'停止',off:f.stopping},{do:'film',icon:'go',word:'打開影片',main:true}]});
  return v;
 }
 const FILMED={done:'影片做好了',written:'影片的描述寫好了',odd:'影片的描述要看一下',failed:'影片沒有做好'};
 const lends=run=>/讓出|等顯示卡|等顯卡|還沒有空位/.test(run.text??'');
 const numbers=({run,far})=>{ // The slow list knows the names, the numbers come more often. The latter only count while they are about the same work.
  const own=far?.going&&far.step===run.step?far:null,from=own?.total?own:run,left=own&&(own.left!=null||own.after)?Math.max(0,(own.left??0)+(own.after??0)-(lends(run)?0:own.age??0)):null;
  return {own,done:from.done??0,total:from.total??0,share:from.total?from.done/from.total:0,left,phase:own?.phase};
 };
 const steps=(run,n)=>n.done+' / '+n.total+(run.step==='train'&&n.phase!=='try'?' 步':' 張');
 function training(v,w){
  const {run}=w.training,n=numbers(w.training),what=TRAIN[run.step]??'訓練',percent=Math.round(n.share*100)+'%',note=lends(run)?run.text:'';
  Object.assign(v,{kind:'train',icon:'train',share:n.share,say:run.stopping?'停止中':n.left?'剩 '+shortLeft(n.left):what,big:run.stopping?'停止中':n.left?'剩 '+longLeft(n.left):what+'中',sub:[what+(run.name?'「'+run.name+'」':''),n.left>120&&!note&&!run.stopping&&'約 '+clockAt(w.now+n.left*1000)+' 做完'],
   curve:n.own?.curve?.length>1?n.own.curve:null,curveTotal:n.own?.total,loss:n.own?.loss?.[1],
   way:run.step==='train'&&n.phase?[['ready','準備'],['train','訓練'],['try','試畫']].map(([key,name],i,all)=>{const at=all.findIndex(x=>x[0]===n.phase);return {key,name,state:i<at?'done':i>at?'next':'now',time:'',...(i===at&&n.total?{share:n.share,count:steps(run,n),percent}:{}),note:i===at?note:''};})
    :[{key:run.step??'train',name:what,state:'now',time:'',...(n.total?{share:n.share,count:steps(run,n),percent}:{}),note:note||run.file||''}],
   foot:[{do:'train',icon:'go',word:'打開訓練視窗',main:true},...(run.name?[{do:'trainStop',icon:'stop',word:run.stopping?'停止中':'停止訓練',off:!!run.stopping,only:!run.stopping}]:[])]});
  if(n.phase&&n.phase!=='train')v.curve=null;
  return v;
 }

 // The card in one or two words. card: {share: of its memory, or null, busy, kept: a model stays on it, known: somebody says who has it, soon: the first answer is on its way, warned: a program that does not stand in the line fills it}
 const cardWord=c=>c.warned?'顯存被佔用':c.busy?'顯卡使用中':c.kept?'模型還留著':c.known?'顯卡空閒':c.soon||c.share!==null?'顯卡':'顯卡未回報';

 // shown: the picture that the open page tells of. It stays there until the page is closed, or until new work begins.
 function viewOf(w){
  const {data}=w,job=data.jobs.find(j=>j.id===data.active),line=data.line??[],run=w.training?.run,news=w.news??[],trained=w.trained,filmed=w.filmed;
  const bad=news.find(n=>n.kind==='bad'||n.kind==='halt'&&n.age<=4),good=news.filter(n=>n.kind==='done'),young=good.find(n=>n.age<=6||n.id===w.shown),old=news.find(n=>n.kind!=='bad'),next=line[0]&&data.jobs.find(j=>j.id===line[0].id),check=data.looking?.now&&data.jobs.find(j=>j.id===data.looking.now);
  let v={tone:'run',signs:[],needs:[],after:[],foot:[],way:[],sub:[],more:line.length},told=null;
  const about=n=>{told=n;return drawing(v,w,n.job,n);};
  // The workbench can still name a finished picture as the one that runs. Its end is what there is to tell, and it is not told once more as other news.
  const over=job&&/^(done|failed)$/.test(job.status)&&news.find(n=>n.id===job.id&&!n.goesOn);
  if(over)about(over);
  else if(job)drawing(v,w,job);
  else if(w.between&&next){drawing(v,w,next);Object.assign(v,{say:'換下一件',big:'換下一件',sub:[],stopping:true,more:line.length-1});}
  else if(w.reading)reading(v,w);
  else if(w.talk){const t=w.talk;Object.assign(v,{kind:'talk',icon:'talk',share:t.part??0,say:t.title,big:t.title,sub:[t.detail],what:{asked:t.question,sent:'',pictures:[],facts:[t.model].filter(Boolean)},foot:[{do:'talk',icon:'go',word:'打開對話',main:true}]});}
  else if(w.write){const s=w.write,off=!!s.stopping;Object.assign(v,{kind:'write',icon:'pen',share:0,say:off?'正在停':s.short,of:off?'':s.of,step:off||s.seen?'':s.far,big:off?'正在停':s.says,whole:off?'':s.says,sub:[!off&&s.far],foot:[...(s.seen?[]:[{do:'write',icon:'go',word:'回到補寫',main:true}]),{do:'writeStop',icon:'stop',word:off?'正在停':'停止補寫',off}]});}
  else if(bad){about(bad);}
  else if(young)about(young);
  else if(w.film)filming(v,w);
  else if(filmed)Object.assign(v,{kind:'filmed',icon:'film',id:filmed.id,tone:filmed.state==='done'||filmed.state==='written'?'run':'need',fresh:true,small:w.phone&&filmed.age>8,share:filmed.state==='done'?1:0,say:FILMED[filmed.state]??FILMED.done,big:FILMED[filmed.state]??FILMED.done,sub:[filmed.error||(filmed.state==='written'?'看過再做':'')],
   what:{asked:filmed.words,sent:'',pictures:filmed.src?[[filmed.src,'開頭圖']]:[],facts:[]},foot:[{do:'film',icon:'go',word:'打開影片',main:true},{do:'filmSeen',word:'知道了'}]});
  else if(trained&&!run&&(trained.failed||!data.line_note))Object.assign(v,{kind:'trained',icon:'train',tone:trained.failed?'need':'run',fresh:true,small:w.phone&&trained.age>8,share:trained.failed?0:1,say:trained.failed?'沒有完成':TRAINED[trained.step]??'做好了',big:'「'+trained.name+'」'+(trained.failed?'沒有完成':TRAINED[trained.step]??'做好了'),sub:[trained.failed?trained.text||'訓練視窗裡寫著原因':trained.step==='train'||trained.step==='try'?'可以挑一份了':'打開訓練視窗接著做'],foot:[{do:'train',icon:'go',word:'打開訓練視窗',main:true},{do:'trainSeen',word:'知道了'}]});
  else if(run)training(v,w);
  else if(data.line_note)Object.assign(v,{kind:'line',icon:'list',tone:'need',say:'排隊停住了',big:'排隊停住了',sub:[data.line_note],foot:[{do:'line',icon:'list',word:'排隊清單',main:true}]});
  else if(old){about(old);v.small=true;}
  else if(check){drawing(v,w,check);Object.assign(v,{say:'看圖核對',big:'看圖核對中',sub:[],small:true,foot:[{do:'show',icon:'go',word:'看這張圖',main:true}]});}
  else if(w.bring)Object.assign(v,{kind:'bring',icon:'disk',share:w.bring.share,say:'匯入中',big:'匯入中',sub:[w.bring.part],what:{asked:w.bring.text,sent:'',pictures:[],facts:[]},foot:[{do:'bring',icon:'go',word:'打開匯入視窗',main:true}]});
  else if(w.backup){const b=w.backup;Object.assign(v,{kind:'backup',icon:'disk',share:b.total?b.done/b.total:0,small:true,say:b.do==='restore'?'還原中':'備份中',big:b.do==='restore'?'還原中':'備份中',sub:[b.total&&b.done+' / '+b.total+' 個檔案'],foot:[{do:'backup',icon:'go',word:'打開備份設定',main:true}]});}
  else if(w.lost)v.kind='lost';
  else Object.assign(v,{kind:'card',rest:true,icon:'card',tone:w.card.warned?'need':'run',share:w.card.share??0,say:cardWord(w.card),big:cardWord(w.card),foot:w.card.busy&&w.trains?[{do:'train',icon:'go',word:'打開訓練視窗',main:true}]:[]});
  v.card=v.rest||w.lost?null:{share:w.card.share??0,tone:w.card.warned?'need':''};v.light=w.lost||w.card.warned?'':w.card.busy?'work':w.card.kept||w.card.known?'calm':''; // It says that the card still answers. // Beside the work. At rest it is the sign itself.
  if(w.lost){ // What was seen last stays, but no number goes on.
   const upgrade=/升級/.test(w.lost);v.say=upgrade?'更新中':'連不上';v.big=upgrade?'工作台更新中':'連不上工作台';v.sub=[upgrade?'更新完會自己接上，草稿都還在':v.kind==='lost'?'正在重連，草稿都還在':'電腦上的工作會繼續，下面是最後看到的樣子'];
   Object.assign(v,{tone:'lost',icon:v.icon??'off',stop:false,stopping:false,small:false,step:'',told:'',way:v.way.map(r=>r.state==='now'?{...r,time:''}:r),foot:[{do:'retry',icon:'again',word:'現在再試',main:true}]});
   if(v.series)v.series.time='';
  }
  // ---- everything that goes on beside it ----
  const others=news.filter(n=>n!==told),fine=others.filter(n=>n.kind==='done');
  for(const n of others.filter(n=>n.kind!=='done')){
   if(n.kind==='halt'&&!n.batch)continue;
   const short=n.batch&&n.batch.total-n.batch.done;v.signs.push({icon:'need',tone:'need'});
   v.needs.push({key:'n'+n.id,tone:'need',icon:'need',title:short?'畫好 '+n.batch.done+' 張，共 '+n.batch.total+' 張':'沒畫成：'+w.says(n.job),sub:[short&&n.kind==='halt'?'':n.job.error||n.batch?.reason||'沒有回報原因',n.goesOn&&'其餘的接著畫'],act:short?{do:'more',id:n.id,word:'準備剩下 '+short+' 張'}:{do:'redo',id:n.id,word:w.redo(n.job,'帶回設定')},open:'show',id:n.id});
  }
  if(fine.length>1){v.signs.push({icon:'done',src:fine[0].job.result?.thumb_url});v.needs.push({key:'fine',icon:'done',src:fine[0].job.result?.thumb_url,title:'另外畫好 '+fine.length+' 張',sub:[],open:'library'});}
  else for(const n of fine){v.signs.push({icon:'done',src:n.job.result?.thumb_url});v.needs.push({key:'n'+n.id,icon:'done',src:n.job.result?.thumb_url,title:'畫好了：'+w.says(n.job),sub:[n.batch?.warned&&'其中 '+n.batch.warned+' 張請確認'],open:n.batch?'group':'show',id:n.id});}
  if(trained&&v.kind!=='trained'){v.signs.push({icon:'need',tone:'need'});v.needs.push({key:'trained',tone:'need',icon:'need',title:'「'+trained.name+'」'+(trained.failed?'沒有完成':TRAINED[trained.step]??'做好了'),sub:[trained.failed?trained.text||'訓練視窗裡寫著原因':''],open:'train'});}
  if(filmed&&v.kind!=='filmed'){const bad=!['done','written'].includes(filmed.state);v.signs.push({icon:bad?'need':'done',...(bad?{tone:'need'}:{})});v.needs.push({key:'filmed',tone:bad?'need':undefined,icon:bad?'need':'film',title:(FILMED[filmed.state]??FILMED.done)+'：'+filmed.words,sub:[filmed.error],open:'film',id:filmed.id});}
  if(data.line_note&&v.kind!=='line'){v.signs.push({icon:'need',tone:'need'});v.needs.push({key:'note',tone:'need',icon:'need',title:'排隊停住了',sub:[data.line_note],open:'line'});}
  const waits=w.between&&next?line.slice(1):line,few=waits.length>4?3:waits.length;
  for(const [i,x] of waits.slice(0,few).entries()){const j=data.jobs.find(y=>y.id===x.id),s=j&&shapeOf(j,w,w.base(j));v.after.push({key:'l'+x.id,shape:s&&{w:s.w,h:s.h,src:j.reference_thumb_url},icon:'list',title:j?w.says(j):x.text.trim()||'沒有文字的圖',sub:[!i&&'下一件',j?.options?.after&&'接著上一句改',x.count>1&&x.count+' 張',s&&upright(s)],open:'words',id:x.id,act:{do:'cancel',id:x.id,icon:'cross',word:'取消'}});}
  if(waits.length>few)v.after.push({key:'line',icon:'list',title:'還有 '+(waits.length-few)+' 件在排隊',sub:[],open:'line'});
  if(run&&v.kind!=='train'){
   const n=numbers(w.training);v.signs.push({icon:'train',share:n.share});
   v.after.push({key:'train',icon:'train',share:n.share,title:(TRAIN[run.step]??'訓練')+(run.name?'「'+run.name+'」':''),sub:[n.total&&'第 '+steps(run,n),n.total&&Math.round(n.share*100)+'%',n.left&&'剩 '+longLeft(n.left)],note:job?'先把顯卡讓給這張圖':lends(run)?run.text:'',open:'train'});
  }
  if(w.film&&v.kind!=='film'){v.signs.push({icon:'film',share:w.film.share});v.after.push({key:'film',icon:'film',share:w.film.share,title:w.film.words,sub:['做影片，'+w.film.says,w.film.left&&'剩 '+longLeft(w.film.left)],open:'film',id:w.film.id,...(w.film.stopping?{}:{act:{do:'filmStop',id:w.film.id,icon:'stop',word:'停止'}})});}
  if(w.film?.waits)v.after.push({key:'films',icon:'list',title:'還有 '+w.film.waits+' 支影片在排隊',sub:[],open:'line'});
  if(run?.waits?.length)v.after.push({key:'waits',icon:'list',title:'訓練裡還有 '+run.waits.length+' 張圖在排隊',sub:[],open:'line'});
  if(w.talk&&v.kind!=='talk')v.after.push({key:'talk',icon:'talk',share:w.talk.part??0,title:'對話',sub:[w.talk.title,w.talk.detail],open:'talk'});
  if(w.write&&!w.write.seen&&v.kind!=='write')v.after.push({key:'write',icon:'pen',title:'補寫',sub:[w.write.detail],open:'write',...(w.write.stopping?{}:{act:{do:'writeStop',id:'write',icon:'cross',word:'停止補寫'}})});
  if(w.bring&&v.kind!=='bring')v.after.push({key:'bring',icon:'disk',share:w.bring.share,title:w.bring.text,sub:[w.bring.part],open:'bring'});
  if(w.backup&&v.kind!=='backup')v.after.push({key:'backup',icon:'disk',share:w.backup.total?w.backup.done/w.backup.total:0,title:w.backup.do==='restore'?'還原':'備份',sub:[w.backup.total&&w.backup.done+' / '+w.backup.total+' 個檔案'],open:'backup'});
  v.lined=waits.length>0||!!run?.waits?.length||!!w.film?.waits;v.sub=v.sub.filter(Boolean);
  // What ended while something else goes on is heard once, although the island tells of the work.
  const ended=others.find(n=>n.age<4);v.heard=!ended?'':ended.kind==='done'?'畫好了：'+w.says(ended.job):ended.kind==='halt'?'已停止'+(job||w.between?'，接著畫下一件':''):'沒畫成：'+w.says(ended.job);
  const ask=v.ask||v.tone==='need'||v.signs.some(s=>s.tone==='need');v.dot=ask?'ask':v.fresh||v.signs.some(s=>!s.tone&&s.icon==='done')?'new':'';
  if(w.close&&!v.rest)v.small=v.lone=true;
  return v;
 }
 // ---- what is over ----
 // One press is one task: all of its pictures, and what was drawn once more without being asked for (round). going: ids that belong to work which goes on.
 function tasksOf(jobs,going=new Set()){
  const known=new Map(jobs.map(j=>[j.id,j])),found=new Map(),before=(a,b)=>a.created<b.created||a.created===b.created&&(a.nth??0)<(b.nth??0);
  const rootOf=j=>{let id=j.id;for(const seen=new Set();!seen.has(id);){seen.add(id);const o=known.get(id)?.options??{},up=o.series??(o.round===undefined?null:o.redraw_of);if(!up)break;id=up;}return id;};
  for(const j of jobs){const id=rootOf(j);found.has(id)?found.get(id).push(j):found.set(id,[j]);}
  return [...found].filter(([id,all])=>!going.has(id)&&all.every(j=>['done','failed'].includes(j.status)&&!going.has(j.id)))
   .map(([id,all])=>{all.sort((a,b)=>before(a,b)?-1:1);return {id,at:Date.parse(all.at(-1).created),jobs:all};}).sort((a,b)=>b.at-a.at);
 }
 // The trainings: the last result of each, and how the last run ended. Nobody kept more of the others. learnt: the answer of /api/training.
 function trainingsOf({styles=[],last=null}){
  const list=styles.filter(s=>s.made&&s.name!==last?.name).map(s=>({id:'train '+s.name,at:s.made*1000,train:{name:s.name,step:'train',pictures:s.pictures}}));
  const of=styles.find(s=>s.name===last?.name);if(last?.at&&of)list.push({id:'train '+last.name,at:last.at*1000,train:{...last,pictures:of.pictures}}); // A training that was deleted leaves its last run behind.
  return list;
 }
 // The versions of one video are one task, as on the page of the videos.
 function filmsOf(videos){
  const found=new Map();for(const v of videos)if(['done','failed','stopped'].includes(v.state)){const id='film '+(v.family??v.id);found.has(id)?found.get(id).push(v):found.set(id,[v]);}
  return [...found].map(([id,all])=>{all.sort((a,b)=>b.at-a.at);return {id,at:all[0].at*1000,films:all};});
 }
 // How many pictures were asked for with one press: without those that the program drew by itself, and with the ones that were deleted since, as far as a gap in the numbers shows them.
 function wantedOf(jobs){
  const own=jobs.filter(j=>j.options?.round===undefined),places=new Set(jobs.map(j=>j.nth??0)),last=own.some(j=>j.options?.series)?Math.max(...own.map(j=>j.nth??0)):0;
  return own.length+Array.from({length:last},(_,n)=>n).filter(n=>!places.has(n)).length;
 }
 // Room for every picture of an old set, all of one size and as large as they fit. Where they would be too small for a finger, they go on below and the page scrolls.
 function gridOf(n,ratio,width,height,gap,least=64){
  let best=null;for(let cols=1;cols<=n;cols++){const rows=Math.ceil(n/cols),w=Math.min((width-gap*(cols-1))/cols,(height-gap*(rows-1))/rows*ratio);if(!best||w>best.w)best={cols,w};}
  if(Math.min(best.w,best.w/ratio)<least){const cols=Math.max(1,Math.min(n,Math.floor((width+gap)/(least*Math.max(1,ratio)+gap))));best={cols,w:(width-gap*(cols-1))/cols};}
  const {cols}=best,w=Math.floor(best.w),h=Math.floor(best.w/ratio),rows=Math.ceil(n/cols);
  return {cols,w,h,width:cols*w+(cols-1)*gap,height:rows*h+(rows-1)*gap,boxes:Array.from({length:n},(_,i)=>({x:i%cols*(w+gap),y:Math.floor(i/cols)*(h+gap)}))};
 }
 const secondsOf=jobs=>{const s=jobs.reduce((n,j)=>n+(j.result?.timing?.total??j.result?.seconds??0),0);return s>0?s:0;};
 function dayOf(ms,now){
  const day=t=>{const d=new Date(t);return new Date(d.getFullYear(),d.getMonth(),d.getDate());},a=day(ms),far=Math.round((day(now)-a)/864e5);
  return far===0?'今天':far===1?'昨天':(a.getFullYear()===new Date(now).getFullYear()?'':a.getFullYear()+' 年 ')+(a.getMonth()+1)+' 月 '+a.getDate()+' 日（'+'日一二三四五六'[a.getDay()]+'）';
 }
 const FILM={done:'做好了',failed:'沒做成',stopped:'已停止'};
 // What a line of the list says. signs: [word, does it need somebody]. faces: the small pictures, none for what has no picture.
 function lineOf(t,w){
  const at=clockAt(t.at),told=(took,...more)=>[...more,at,took>0&&span(took)].filter(Boolean);
  if(t.train){const s=t.train;return {title:'「'+s.name+'」',icon:'train',faces:[],signs:s.failed?[[s.stopped?'已停止':'沒有完成',!s.stopped]]:[],sub:told(s.seconds,s.failed?TRAIN[s.step]??'訓練':'訓練，'+(TRAINED[s.step]??'做好了'))};}
  if(t.films){const v=t.films[0];return {title:v.words,icon:'film',faces:v.picture?['/api/videos/'+v.id+'/first.png']:[],film:true,signs:v.state==='done'?[]:[[FILM[v.state],v.state==='failed']],sub:told(v.took,'影片'+(t.films.length>1?' '+t.films.length+' 支':''))};}
  const all=t.jobs,many=all.length>1,n=is=>all.filter(is).length,count=(k,word)=>k&&[many?k+' 張'+word:word,true],bad=n(j=>j.status==='failed'&&!halted(j)),seen=all.filter(j=>j.result);
  const signs=[count(bad,'沒畫成'),n(halted)&&['已停止',false],count(n(j=>j.missing),'原檔不在'),count(n(w.warns),'請確認')].filter(Boolean),first=seen[0]??all[0];
  const title=w.says(all[0]),kind=w.kind(first); // A step without words is called by its kind, which is said once.
  return {title,icon:bad?'need':'stop',faces:seen.length?seen.slice(0,4).map(j=>j.result.thumb_url??j.result.url):all[0].reference_thumb_url?[all[0].reference_thumb_url]:[],none:!seen.length,signs,sub:told(secondsOf(all),[title!==kind&&kind,many&&all.length+' 張'].filter(Boolean).join(' '),...changedIn(seen,w).map(f=>f.short))};
 }
 // The settings that every picture of a task has otherwise than the one it was made from, in the words of the list of steps, see change.js.
 const changedIn=(jobs,w)=>{const each=jobs.map(j=>w.changed?.(j)??[]);return (each[0]??[]).filter(f=>each.every(all=>all.some(x=>x.words===f.words)));};
 // One of them on the page, with the same parts as the work of now.
 function pastOf(t,w){
  const v={tone:'run',signs:[],needs:[],after:[],foot:[],way:[],sub:[],checks:[],past:t.id},when=dayOf(t.at,w.now)+' '+clockAt(t.at);
  if(t.train){
   const s=t.train;Object.assign(v,{kind:'trained',icon:'train',tone:s.failed&&!s.stopped?'need':'run',big:s.failed?s.stopped?'已停止':'沒有完成':TRAINED[s.step]??'做好了',sub:[when,s.seconds>0&&'用了 '+span(s.seconds),s.failed&&!s.stopped&&(s.text||'訓練視窗裡寫著原因')],
    what:{asked:'訓練「'+s.name+'」',sent:'',pictures:[],facts:[s.failed&&(TRAIN[s.step]??'訓練'),s.pictures&&s.pictures+' 張圖'].filter(Boolean)},foot:[{do:'training',icon:s.failed?'again':'go',word:s.failed?'到訓練視窗再試':'打開訓練視窗',main:true}]});
  }else if(t.films){
   const f=t.films[0],[width,height]=f.shown??[16,9];Object.assign(v,{kind:'film',icon:'film',tone:f.state==='failed'?'need':'run',big:FILM[f.state],sub:[when,f.took>0&&'用了 '+span(f.took),f.error],shape:f.picture?framed({w:width,h:height,exact:!!f.shown},{src:'/api/videos/'+f.id+'/first.png',sharp:true,under:'',base:'',act:'film'}):null,
    what:{asked:f.words,sent:f.sent&&f.sent!==f.words?f.sent:'',pictures:[],facts:['影片',f.seconds&&f.seconds+' 秒',t.films.length>1&&t.films.length+' 支',Number.isInteger(f.seed)&&'種子 '+f.seed].filter(Boolean)},foot:[{do:'film',icon:'go',word:'看影片',main:true}]});
  }else{
   const all=t.jobs,many=all.length>1,seen=all.filter(j=>j.result),bad=all.filter(j=>j.status==='failed'&&!halted(j)),j=bad.at(-1)??all.findLast(halted)??seen[0]??all[0],kind=j.status==='done'?'done':halted(j)?'halt':'bad',ids=all.map(x=>x.id);
   drawing(v,{...w,data:{...w.data,jobs:all}},j,{id:j.id,job:j,kind,took:secondsOf(all),batch:many?{id:ids[0],ids,total:all.length,done:seen.length,failed:bad.length,warned:0,reason:null}:null});
   v.stop=v.stopping=v.ask=v.fresh=v.missing=undefined;
   if(many){
    const drawn=seen.length?shapeOf(seen[0],w,w.base(seen[0])):null;if(drawn)Object.assign(v.shape,framed(drawn,{}));
    if(kind==='done'){const sum={},add=k=>{sum[k]=seen.reduce((n,x)=>n+(x.result.timing?.[k]??0),0);};for(const k of ['wait','prepare','write','sample','decode','save','composite','check'])add(k);if(seen.some(x=>x.result.timing))v.way=wayOf({...j,result:{timing:sum}},{now:w.now});}
    v.way=v.way.filter(r=>!['check','again'].includes(r.key));
   }
   if(kind==='done')v.way=v.way.filter(r=>r.state!=='next');
   const plainly=j.missing?'原檔已移走或刪除。':(j.error||'沒有回報原因').replace(/ComfyUI 在 \S+ 步驟(?:停止|失敗)。?/,'')||j.error,took=secondsOf(all);
   if(kind==='done'&&j.missing)v.big='原檔不在';
   v.sub=[when,many&&seen.length<all.length&&'畫好 '+seen.length+' 張，共 '+all.length+' 張',took>0&&'用了 '+span(took),(kind==='bad'||j.missing)&&plainly];
   const numbered=all.map((x,i)=>[i+1,x]),sent=numbered.map(([n,x])=>[n,w.sent(x)]).filter(([n,text])=>text!==w.asked(all[n-1])),same=new Set(sent.map(x=>x[1])).size===1&&sent.length===all.length;
   const seeds=all.map(x=>x.result?.seed??x.options?.seed).filter(Number.isInteger),avoid=(j.options?.negative||j.result?.negative||'').trim();
   v.what={...v.what,asked:w.says(all[0]),sent:sent.length&&(same||!many)?sent[0][1]:'',sents:same||!many?[]:sent,avoid,usual:!!avoid&&avoid===w.usual};
   if(many)v.what.facts=v.what.facts.map(f=>/^種子 /.test(f)?'種子 '+(new Set(seeds).size===1?seeds[0]:seeds.slice(0,4).join('、')+(seeds.length>4?' 等 '+seeds.length+' 個':'')):f);
   const changed=changedIn(seen,w);if(changed.length){const same=/^(步數|畫風)/,gone=changed.map(f=>same.exec(f.words)?.[1]).filter(Boolean);v.what.facts=v.what.facts.filter(f=>!(gone.includes('步數')&&/步(（加速）)?$/.test(f)||gone.includes('畫風')&&/^畫風「/.test(f)));v.what.facts.splice(1,0,...changed.map(f=>f.words));} // Said once.
   if(!seen.length&&!v.shape.base){v.what.facts.splice(1,0,[v.shape.name,v.shape.up].filter(Boolean).join(' '));v.shape=null;} // Nothing was drawn and nothing was given: an empty frame would only push the reason away.
   v.checks=numbered.filter(([,x])=>w.warns(x)).map(([n,x])=>({n:many?n:0,id:x.id}));
   // told: a sign with its name below it, for a finger rests on nothing. A refined picture has no words and settings of its own to bring back.
   const once={do:'anew',icon:'again',word:w.redo(j,kind==='done'?'再畫一張':'再試一次')},back=all[0].options?.refine?[]:[{do:'refill',icon:'back',word:'帶回設定',told:true}];
   v.foot=!seen.length?[{...once,main:true},...back]:[many?{do:'group',icon:'go',word:'看這一組',main:true}:{do:'show',icon:'go',word:'看這張圖',main:true},{...once,told:true},...back];
  }
  v.sub=v.sub.filter(Boolean);return v;
 }
 // While an old task is read, one line at the very top, apart from it, tells of the work of now, and of what has just ended.
 function nowOf(view){
  if(!view.kind||view.rest)return [];
  const asks=view.tone==='need',said=view.what?.asked?.trim();
  return [{key:'now',tone:asks?'need':'',icon:asks?'need':view.icon??(view.fresh?'done':'pen'),share:view.shape?.share??view.share??0,title:said||'現在的工作',sub:[view.fresh||['已停止','沒畫成','沒有畫完'].includes(view.big)?'剛才':'現在',view.big,view.of&&!view.whole&&'第 '+view.of.replace('/',' 張，共 ')+' 張',view.told],open:'now',...(view.stop?{act:{do:'stop',id:'',icon:'stop',word:view.series?'停止整組':'停止'}}:{})}];
 }
 // The words that hold the place of the closed island: digits are 0 and seconds take two places, so its width stands still while it counts.
 const ghostOf=t=>t.replace(/(剩 )\d( 秒)/,'$100$2').replace(/\d/g,'0').replace('快好了','剩 00 秒');
 // A finished job can still be active for one poll. Only a different job has taken its place.
 function keepResult(n,current,active){
  if(n.batch?.warned||!n.on&&current!==n.id)return true;
  return n.age<=1.8&&(!active||active===n.id);
 }
 return {viewOf,wayOf,shapeOf,stageKey,ratioName,wayUp,span,longLeft,shortLeft,rowTime,ghostOf,halted,keepResult,tasksOf,trainingsOf,filmsOf,dayOf,lineOf,pastOf,nowOf,wantedOf,gridOf};
})();
// END PURE

function createIsland(){
 const isle=el('isle'),pill=el('islePill'),tap=el('runtimeOpen'),halt=el('emergencyStop'),sheet=el('isleSheet'),scroller=el('isleScroll');
 const {viewOf,shapeOf,stageKey,ghostOf,tasksOf,trainingsOf,filmsOf,dayOf,lineOf,pastOf,nowOf,wantedOf,gridOf}=isleView;
 const ICONS={pen:'M4 20l1-4L16 5l3 3L8 19l-4 1zM14 7l3 3',train:'M3 9l9-4 9 4-9 4-9-4zM7 11v5c3 2 7 2 10 0v-5M21 9v5',eye:'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.3a2.7 2.7 0 1 0 0 5.4 2.7 2.7 0 0 0 0-5.4z',
  talk:'M4 5h16v11H10l-4 4v-4H4z',disk:'M4 7h16v12H4zM8 7V4h8v3M9 13h6',card:'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',need:'M12 5v8M12 17.5v.5',done:'M5 12.5l4.5 4.5L19 7.5',off:'M4 4l16 16M8.5 8.6A7 7 0 0 0 5 11M12 7a10 10 0 0 1 7 4M8.5 14.5a5 5 0 0 1 5-1M12 18.5v.1',
  list:'M8 7h12M8 12h12M8 17h12M4 7h.1M4 12h.1M4 17h.1',up:'M6 15l6-6 6 6',down:'M6 9l6 6 6-6',right:'M9 6l6 6-6 6',left:'M15 6l-6 6 6 6',past:'M4.500 12a7.500 7.500 0 1 0 2.300-5.400L4.500 9M4.500 4.500V9H9M12 8v4.500l3 2',film:'M4 6h16v12H4zM10.500 9.500v5l4-2.500z',cross:'M6 6l12 12M18 6L6 18',go:'M14 5h5v5M19 5l-7 7M10 19H5v-5M5 19l7-7',back:'M9 7l-4 4 4 4M5 11h9a5 5 0 0 1 0 10h-2',again:'M19 12a7 7 0 1 1-2.1-5M19 4v4h-4'};
 const icon=n=>n==='stop'?'<svg class="i-svg" viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none"/></svg>':'<svg class="i-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="'+(ICONS[n]??'')+'"/></svg>';
 const safe=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
 const joined=list=>list.map(x=>'<span>'+safe(x)+'</span>').join(''),kept=(store,key)=>{try{return JSON.parse(store.getItem(key))}catch{return null}},keep=(store,key,value)=>{try{store.setItem(key,JSON.stringify(value))}catch{}};
 // The page allows no style in markup. So data-size carries the sizes, and they are set here.
 // A part is built only when its form changes. Texts and widths that move are set on what stands there, so a press, the focus and the place of the scroll survive.
 const forms=new WeakMap();
 function part(node,form,html,set){
  if(forms.get(node)!==form){const held=node.contains(document.activeElement)&&document.activeElement.dataset;forms.set(node,form);node.innerHTML=html();for(const x of node.querySelectorAll('[data-size]'))for(const one of x.dataset.size.split(';')){const [k,v]=one.split(':');x.style.setProperty(k,v);}if(held)[...node.querySelectorAll('[data-act="'+held.act+'"]')].find(b=>(b.dataset.id??'')===(held.id??''))?.focus({preventScroll:true});}
  set?.(q=>node.querySelector(q));
 }
 const put=(n,t)=>{if(n&&n.textContent!==t)n.textContent=t;},mark=(n,name,value)=>{if(n.getAttribute(name)!==value)n.setAttribute(name,value);},grow=(n,share)=>{if(n)n.style.transform='scaleX('+share.toFixed(3)+')';};
 const picture=(img,src)=>{if(!img)return;if(src){if(img.getAttribute('src')!==src){img.onload=()=>{img.hidden=false;};img.onerror=()=>{img.hidden=true;};img.src=src;if(img.complete&&img.naturalWidth)img.hidden=false;}}else{img.hidden=true;img.removeAttribute('src');}};

 // ---- small pieces ----
 // The frame of a picture in its own shape, as large as it fits into a box.
 const fit=(s,w,h)=>{const r=s.w/s.h,a=Math.min(w,h*r);return [Math.max(12,Math.round(a)),Math.max(12,Math.round(a/r))];};
 const chip=(s,w,h)=>{const [a,b]=fit(s,w,h),edge=name=>'<rect class="'+name+'" x="1" y="1" width="'+(a+4)+'" height="'+(b+4)+'" rx="6"'+(name==='to'?' pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"':'')+'/>';return '<span class="i-chip" data-size="--cw:'+a+';--ch:'+b+'"><b>'+icon('pen')+'<img alt="" hidden></b><svg class="i-edge" aria-hidden="true">'+edge('all')+edge('to')+'</svg></span>';};
 const ring=(name,share,r,tone='',src='')=>'<span class="i-ring '+tone+'" data-size="--r:'+r+'px">'+(tone==='need'?'':'<svg class="i-arc" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="14.5"/><circle cx="16" cy="16" r="14.5" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"/></svg>')+(src?'<img src="'+safe(src)+'" alt="">':icon(name))+'</span>';
 const turned=(arc,share)=>{if(arc){arc.style.strokeDashoffset=100-100*share;arc.style.visibility=share>0?'':'hidden';}};

 const lit=(ring,how)=>{ring.classList.toggle('live',!!how);ring.classList.toggle('calm',how==='calm');};

 // ---- the closed island ----
 const still=t=>t.replace(/剩 [^，]+|快好了/,'剩');
 function drawPill(v){
  mark(isle,'data-tone',v.tone);const s=v.shape,own=v.kind==='draw',node=el('isleMark'),wide=v.rest?24:32;
  if(own)part(node,'c'+fit(s,38,28),()=>chip(s,38,28),q=>{picture(q('img'),s.seen?'':s.src||(s.dim?q('img').getAttribute('src'):''));q('.i-chip').classList.toggle('dash',s.dash);turned(q('.to'),s.sharp?0:s.share);});
  else part(node,'r'+wide+v.icon,()=>ring(v.icon,0,wide),q=>{turned(q('.i-arc circle+circle'),v.share??0);lit(q('.i-ring'),v.rest?v.light:'');});
  part(el('isleGpu'),v.card?'card'+v.card.tone:'',()=>v.card?ring('card',0,24,v.card.tone):'',q=>{if(!v.card)return;turned(q('circle+circle'),v.card.share);lit(q('.i-ring'),v.light);}); // A full disc instead of a ring says that something else crowds it.
  put(el('isleSay'),v.say);put(el('isleGhost'),ghostOf(v.say));put(el('isleStep'),v.step??'');put(el('isleOf'),v.of??'');put(el('isleMore'),v.more?'+'+v.more:'');
  const signs=v.signs.slice(0,2);part(el('isleSigns'),JSON.stringify(signs.map(x=>[x.icon,x.tone,x.src])),()=>signs.map(x=>ring(x.icon,0,24,x.tone??'',x.src)).join(''),()=>signs.forEach((x,i)=>turned(el('isleSigns').children[i].querySelector('circle+circle'),x.share??0)));
  const hold=v.stopping||performance.now()<holds;halt.hidden=!v.stop&&!hold;halt.disabled=!v.stop||hold; // For a moment after the stop the button stays where it was, so a second press hits nothing else.
  const word=v.series?'停止整組':'停止';mark(halt,'aria-label',word);halt.title=word;
  const label=[v.kind==='train'?v.sub[0]:v.kind==='read'&&/^剩/.test(v.say)?v.sub[0]:'',v.whole||v.say,v.of&&!v.whole&&'第 '+v.of.replace('/',' 張，共 ')+' 張',v.more&&v.more+' 件在排隊',v.dot==='ask'&&v.tone!=='need'&&'有事要看',v.card?.tone&&'顯存被佔用','打開詳細和最近的任務'].filter(Boolean).join('，');
  // Whoever has the focus here would hear every new second. So only another state changes the name then.
  if(document.activeElement!==tap||still(label)!==still(tap.getAttribute('aria-label')??''))mark(tap,'aria-label',label);
  place(v);
 }
 // Where the closed island may be. [data-keep] marks what it never covers: the box while somebody writes, the name and the buttons of the header. A panel that is open counts too.
 // It takes the gap whose middle is nearest to the middle of the screen. Without enough room it gives up its parts one by one, and the picture last.
 // data-keep=soft is a picture. Only work may lie on it, and only when there is no other place. The sign of the card goes away then.
 const PARTS=['isleGpu','isleMore','isleSigns','isleStep','isleOf','emergencyStop'],writes=()=>!!document.activeElement?.matches('textarea,input:not([type=checkbox],[type=radio],[type=range])');
 // A keyboard takes height away while the width stays. A phone that is only turned on its side has room.
 const heights={},keyed=()=>{const seen=window.visualViewport,now=seen?Math.min(innerHeight,seen.height*seen.scale):innerHeight;heights[innerWidth]=Math.max(heights[innerWidth]??0,innerHeight);return now<560&&now<heights[innerWidth]-120&&writes();};keyed();
 let placed='',shown;
 // The words can grow without a new word: a larger letter size, or a font that comes late. Then the pill is measured again.
 new ResizeObserver(()=>{if(shown&&!open&&el('isleRow').offsetWidth>pill.offsetWidth+1&&Math.abs(el('isleRow').offsetWidth-parseFloat(pill.style.width))>1){placed='';place(shown);}}).observe(el('isleRow'));
 // Another page, or the box to write in, takes its place at once and not with the next second.
 new MutationObserver(()=>requestAnimationFrame(()=>{if(shown&&!open)place(shown);})).observe(el('desktop'),{attributes:true,attributeFilter:['class','data-view']});
 function place(v){
  shown=v;
  if(open||moves.length)return;
  const top=parseFloat(getComputedStyle(pill).top),wide=innerWidth,typing=keyed(),lone=!!v.lone||typing,tiny=!!v.small||lone,soft=document.querySelector('[data-keep=soft]');
  const free=keep=>{
   const gaps=[],gap=spacing('s2');let from=gap;
   const taken=[...document.querySelectorAll(keep+',.side,.history,#styleAnswer')].filter(x=>x.checkVisibility()).map(x=>x.getBoundingClientRect()).filter(r=>r.width&&r.top<top+48&&r.bottom>top-4).sort((a,b)=>a.left-b.left);
   for(const r of taken){if(r.left-gap>from)gaps.push([from,r.left-gap]);from=Math.max(from,r.right+gap);}if(wide-gap>from)gaps.push([from,wide-gap]);
   return gaps;
  };
  const rooms=[free('[data-keep]'),...(soft&&!v.rest?[free('[data-keep]:not([data-keep=soft])')]:[])];
  // To try which parts have room lays the page out several times. So it is done only when something has changed that counts for it, and not with every second.
  const key=JSON.stringify([tiny,lone,!!v.rest,!!v.card,v.card?.tone,v.dot,wide,innerHeight,rooms,ghostOf(v.say),(v.step??'').replace(/\d/g,'0'),v.of,v.more,v.signs.slice(0,2).map(x=>x.tone),halt.hidden,v.shape&&fit(v.shape,38,28)]);if(key===placed)return;placed=key;
  let gaps=rooms[0];const set=()=>{const w=el('isleRow').offsetWidth,x=gaps.filter(g=>g[1]-g[0]>=w).map(g=>Math.min(Math.max(wide/2-w/2,g[0]),g[1]-w)).sort((a,b)=>Math.abs(a+w/2-wide/2)-Math.abs(b+w/2-wide/2))[0];if(x===undefined)return false;pill.style.width=w+'px';pill.style.translate=x+'px';pill.style.visibility='';return true;};
  for(const [name,on] of [['new',v.dot==='new'],['ask',v.dot==='ask'],['rest',!!v.rest]])pill.classList.toggle(name,on);
  const as=(small,alone)=>{pill.classList.toggle('small',small);pill.classList.toggle('lone',alone);};
  if(v.rest){as(false,false);for(const id of PARTS)el(id).classList.remove('off');if(typing||!set())pill.style.visibility='hidden';return;}
  for(gaps of rooms){
   as(tiny,lone);for(const id of PARTS)el(id).classList.remove('off');
   if(set())return;
   if(!tiny)for(const id of PARTS){el(id).classList.add('off');if(set())return;}
  }
  as(true,true);for(gaps of rooms)if(set())return;
  pill.style.visibility='hidden';
 }

 // ---- the page ----
 let kind='',holding=false,grid=null; // grid: the places of all pictures of an old set that has more than four
 const pointed=matchMedia('(hover:hover) and (pointer:fine)');
 const visible=()=>Math.min(innerHeight,window.visualViewport?.height??innerHeight);
 function layout(v){
  const edge=spacing('side'),gap=spacing('s2'),vw=innerWidth,vh=visible(),low=vh<500,two=vw>820||vw>=640&&low,s=v.shape,side=v.past&&pointed.matches?48+spacing('s4')+gap:gap,w=Math.min(vw-2*side,two?880:560),h=Math.min(vh-2*gap,two&&!low?820:9999),inner=w-2*edge;
  const [left,pic,said,what,card,rare]=['isleLeft','islePic','isleAsked','isleWhat','isleCard','isleRare'].map(el),bare=two&&!s&&!v.curve&&!v.what&&!(low&&v.way.length);
  // The card and the stage that runs are on the screen without scrolling. The picture gets the height that is left.
  const tall=Math.max(150,card.offsetHeight-(rare.hidden?0:rare.offsetHeight+gap));
  const r=!s?1.8:!v.series?s.ratio:(b=>{const few=noctqFour.fit('isle',Math.min(v.series.frames.length,4),s.ratio,...b,gap);return few.width/few.height;})(two?[low?Math.min(380,w*.46):360,low?Math.max(72,h-70-tall):Math.min(460,h-220)]:[inner*.8,vh*.38]),form=s?{w:r,h:1}:v.curve?{w:104,h:42}:null;
  const many=v.past&&v.series?.frames.length>4;if(!many)grid=null;
  const says=!two&&said.offsetHeight?Math.min(48,said.offsetHeight)+spacing('s4'):0; // two lines of the sentence
  let next='stack',size=[inner,0],lw=0,first=false,tight=false; // first: the card stands before everything else. tight: the finished stages stand below the others.
  if(two){const wide=low?Math.min(380,w*.46):360,most=low?Math.max(72,h-70-tall):Math.min(460,h-220);size=fit(form??{w:r,h:1},wide,most);if(many){grid=gridOf(v.series.frames.length,s.ratio,wide,most,gap);size=[grid.width,grid.height];}lw=low?Math.max(size[0],Math.min(320,w*.44)):360;next='two';}
  else if(form){
   // Reserve the heading, footer and the space used by the current step even before its bar appears.
   const section=spacing('s4'),row=22+gap,active=44+2*gap,room=h-(52+44+1+4*section);
   const end=v.way.findIndex(x=>x.key==='end'),way=(end<0?Math.max(0,v.way.length-1):end)*row+active,high=v.past?Math.max(232,vh*.34):vh*.34,above=v.past?high:room-(20+gap+2*section)-tall-says-way,whole=fit(form,inner,high); // An old one has nothing that must stay on the screen, so its picture is not made smaller.
   if(many){grid=gridOf(v.series.frames.length,s.ratio,inner,high,gap);size=[grid.width,grid.height];}
   else if(r>1.1&&above>=Math.min(120,whole[1]))size=fit(form,inner,Math.min(high,above));
   else{size=fit(form,Math.min(inner*.54,inner-128-section),Math.min(420,vh*.44));next='side';first=Math.max(size[1]+48,v.way.length*row+active-row)+section+says+tall>room;tight=first&&tall+way+section>room;}
  }
  for(const [k,x] of Object.entries({'--w':w,'--h':h,'--pw':size[0],'--ph':size[1],'--lw':lw}))if(isle.style.getPropertyValue(k)!==x+'px')isle.style.setProperty(k,x+'px');
  isle.toggleAttribute('data-low',low);isle.toggleAttribute('data-bare',bare);isle.toggleAttribute('data-tight',tight);
  const now=next+(low?bare?'-low-bare':!s&&v.past?'-low-said':'-low':first?'-first':'');if(now===kind)return;kind=now;isle.dataset.kind=next;
  if(two){sheet.prepend(left);left.append(pic);(low&&(s||!v.past)?el('isleSeries'):pic).after(said,what);}
  else{scroller.prepend(pic);(next==='stack'?pic:el('isleWay')).after(said);el('isleSeries').after(what);} // On a phone the sentence is right below the picture, or below what stands beside it.
  if(first||low&&bare)scroller.prepend(card);else (two?low?pic:el('isleWay'):said).after(card);
 }
 function drawPage(v){
  layout(v);const s=v.shape;
  put(el('isleBig'),v.big);isle.toggleAttribute('data-told',!!v.told);part(el('isleSub'),v.sub.map(x=>x.replace(/\d/g,'0')).join('|'),()=>joined(v.sub),()=>[...el('isleSub').children].forEach((n,i)=>put(n,v.sub[i])));
  // The frame has the right shape from the first moment on, also when nothing is drawn yet.
  if(s&&v.series)drawSet(v);
  else if(s)part(el('islePic'),['p',v.id,s.w,s.h,s.exact,s.under,s.base].join(),()=>{
   const [bw,bh]=fit(s,60,60);
   return '<div class="i-held"><button type="button" class="i-frame" data-act="'+(s.act??(v.id?'show':'box'))+'" data-id="'+(v.id??'')+'" aria-label="到畫面上看這張圖"><span class="i-wait">'+icon('pen')+'</span><span class="cell-text"></span>'+(s.under?'<img class="i-under" alt="" src="'+safe(s.under)+'">':'')+'<img class="i-now" alt="目前畫到這裡的樣子" hidden>'+(s.base?'<img class="i-before" alt="底圖" src="'+safe(s.base)+'" hidden>':'')+'</button>'
    +(s.base?'<button type="button" class="i-base" data-act="base" aria-pressed="false" aria-label="看底圖" data-size="--bw:'+Math.max(bw,44)+'px;--bh:'+Math.max(bh,44)+'px"><img alt="" src="'+safe(s.base)+'"><i>底圖</i></button>':'')+'</div><p class="i-cap"><b>'+[s.name,s.up].filter(Boolean).join(' ')+'</b><span>'+(s.exact?s.w+' × '+s.h:'')+'</span></p>';
  },q=>{
   const img=q('.i-now');picture(img,s.src||(s.dim?img.getAttribute('src'):''));img.alt=s.sharp?'成品':'目前畫到這裡的樣子';const frame=q('.i-frame');frame.classList.toggle('dash',!!s.dash);frame.classList.toggle('dim',!!s.dim);
   const said=q('.cell-text');put(said,!s.under&&s.words||'');said.scrollTop=said.scrollHeight;said.classList.toggle('more',said.scrollTop>0);
   q('.i-wait').hidden=!img.hidden||!!s.under||!!said.textContent;if(q('.i-before'))q('.i-before').hidden=!holding;if(q('.i-base'))mark(q('.i-base'),'aria-pressed',String(!!holding));
  });
  else if(v.curve)part(el('islePic'),'curve'+v.curve.length+v.curve.at(-1),()=>{const {line,at}=curveOf(v.curve,v.curveTotal),[x,y]=at.at(-1);return '<button type="button" class="i-open" data-act="curve" title="放大曲線" aria-label="放大誤差曲線" aria-haspopup="dialog"><svg class="i-curve" viewBox="-2 0 104 42" aria-hidden="true"><path class="low" d="M0 40H100"/><path class="to" d="'+line+'"/><circle cx="'+x+'" cy="'+y+'" r="1.6"/></svg></button><p class="i-cap"><b></b></p>';},q=>put(q('b'),v.loss==null?'':'誤差 '+v.loss.toFixed(3)));
  else part(el('islePic'),'',()=>'');
  drawWay(v);drawSeries(v);drawWhat(v);drawChecks(v.checks??[]);drawRows(el('isleNow'),v.past?nowOf(view):[]);drawRows(el('isleNeeds'),v.needs);drawRows(el('isleRows'),v.after);if(!v.past)drawRecent();
  el('isleAfter').hidden=!v.after.length;el('lineOpen').hidden=!v.lined;
  const foot=performance.now()<holds?[{do:'stop',icon:'stop',word:'停止中',off:true}]:v.foot; // The same here: no other button comes under the finger at once.
  part(el('isleFoot'),JSON.stringify(foot),()=>foot.map(b=>'<button type="button" class="i-act'+(b.main?' main':'')+(b.only?' only':'')+(b.told?' told':'')+'" data-act="'+b.do+'" data-id="'+(v.id??'')+'"'+(b.off?' disabled':'')+(b.only?' aria-label="'+b.word+'" title="'+b.word+'"':'')+'>'+(b.icon?icon(b.icon):'')+(b.only?'':'<span>'+b.word+'</span>')+'</button>').join(''),()=>{for(const b of el('isleFoot').children)mark(b,'data-id',v.id??'');}); // The next picture has the same buttons.
  edges();
 }
 // The pictures of one press are seen together, see four.js.
 function drawSet(v){
  const s=v.shape,all=v.series.frames.map(f=>data.jobs.find(j=>j.id===f.id)),n=all.length,[bw,bh]=fit(s,44,44);
  part(el('islePic'),['set',v.series.frames[0].id,s.name,s.up,s.exact,s.base].join(),()=>'<div class="i-held"><div class="i-frame four" role="group" aria-label="這一批的圖"></div><button type="button" class="four-more" data-act="set" data-id="'+(v.id??'')+'"></button>'+(s.base?'<img class="i-before" alt="底圖" src="'+safe(s.base)+'" hidden>':'')+'</div><p class="i-cap"><b>'+[s.name,s.up].filter(Boolean).join(' ')+'</b><span>'+(s.exact?s.w+' × '+s.h:'')+'</span>'
   +(s.base?'<button type="button" class="i-base" data-act="base" aria-pressed="false" aria-label="看底圖" data-size="--bw:'+Math.max(bw,44)+'px;--bh:'+Math.max(bh,44)+'px"><img alt="" src="'+safe(s.base)+'"><i>底圖</i></button>':'')+'</p>',q=>{
   const frame=q('.i-frame'),lay=grid??noctqFour.fit('isle',Math.min(n,4),s.ratio,frame.clientWidth+1,frame.clientHeight+1,spacing('s2')),left=(frame.clientWidth-lay.width)/2,top=(frame.clientHeight-lay.height)/2;
   noctqFour.rest(q('.four-more'),grid?0:n,lay,left,top,!all[fourOf(n,noctqFour.at(all))[3]]?.result); // It takes room from the words in the fourth cell, so it comes first.
   noctqFour.fill(frame,(grid?all.map((_,i)=>i):fourOf(n,noctqFour.at(all))).map(i=>({i,job:all[i],state:v.series.frames[i].state==='none'?'none':undefined})),cell=>{cell.dataset.act='cell';},lay,left,top);
   frame.classList.toggle('dim',!!v.shape.dim&&v.tone==='lost');
   if(s.base){q('.i-before').hidden=!holding;mark(q('.i-base'),'aria-pressed',String(!!holding));}
  });
 }
 const edges=()=>{const more=scroller.scrollHeight-scroller.clientHeight;scroller.classList.toggle('longer',more-scroller.scrollTop>4);scroller.classList.toggle('still',more<=1);};
 const MARKS={done:'做完了',now:'正在做',next:'還沒做',bad:'沒有成功',halt:'停在這裡'};
 function drawWay(v){
  const rows=v.way,node=el('isleWay');
  part(node,rows.map(r=>[r.key,r.state,!!r.time,r.note,r.share!==undefined].join()).join('|'),()=>rows.map(r=>'<li class="'+r.state+'"'+(r.state==='now'?' aria-current="step"':'')+' data-key="'+r.key+'"><span class="i-m" role="img" aria-label="'+MARKS[r.state]+'">'+({done:icon('done'),bad:icon('need'),halt:icon('stop')}[r.state]??'')+'</span><span class="i-n">'+r.name+'</span><span class="i-t"></span>'+(r.share!==undefined?'<span class="i-bar" aria-hidden="true"><i></i></span><span class="i-num"><span></span><span></span></span>':'')+(r.note?'<span class="i-x'+(/^沒有照做/.test(r.note)?' warned':'')+'">'+safe(r.note)+'</span>':'')+'</li>').join(''),
   ()=>rows.forEach((r,i)=>{const li=node.children[i];put(li.querySelector('.i-t'),r.time);if(r.share!==undefined){grow(li.querySelector('.i-bar i'),r.share);const [a,b]=li.querySelector('.i-num').children;put(a,r.count);put(b,r.percent);}}));
 }
 const TILES={done:'畫好了',now:'正在畫',next:'還沒畫',bad:'沒畫成',halt:'已停止',none:'沒有畫'};
 function drawSeries(v){
  const s=v.series,node=el('isleSeries');if(!s||v.past)return part(node,'',()=>'');
  const r=v.shape.ratio,high=Math.round(Math.max(r<1?44/r:0,58)),wide=Math.round(high*r);
  part(node,s.frames.map(f=>f.state+f.id+(f.says??'')).join()+wide,()=>'<header><b></b><span></span></header>'+(s.frames.length<5?'':'<ul class="i-strip" data-size="--tw:'+wide+'px;--th:'+high+'px">'+s.frames.map(f=>'<li><button type="button" class="i-tile '+f.state+'" data-act="cell" data-id="'+f.id+'"'+' data-at="'+(f.n-1)+'" aria-label="第 '+f.n+' 張，'+(f.says??TILES[f.state])+'">'+(f.state==='bad'?icon('need'):f.state==='halt'?icon('stop'):f.state==='done'?'':f.n)+'<img alt="" hidden>'+(f.state==='now'?'<i><u></u></i>':'')+'</button></li>').join('')+'</ul>'),
   q=>{put(q('header b'),s.title);put(q('header span'),s.time);s.frames.forEach((f,i)=>{const tile=node.querySelectorAll('.i-tile')[i];if(!tile)return;picture(tile.querySelector('img'),f.src);grow(tile.querySelector('u'),f.share);});});
  const at=node.querySelector('.now');if(at&&node.dataset.at!==at.dataset.id&&node.checkVisibility()){node.dataset.at=at.dataset.id;const strip=node.querySelector('.i-strip'),li=at.parentElement;strip.scrollLeft=li.offsetLeft-strip.clientWidth/2+li.offsetWidth/2;}
 }
 // Where the words of a task lead to. The page that tells how a picture came about belongs here, as one more entry: [what it does in deeds, its name].
 const LEADS=[['info','全部設定']];
 function drawWhat(v){
  const w=v.what,node=el('isleWhat'),said=el('isleAsked');if(!w){part(said,'',()=>'');return part(node,'',()=>'');}
  // A picture always has a way into the reader. Other tasks unfold their text in place.
  const full=!w.id&&said.dataset.of===String(w.id)&&!!said.querySelector('.i-asked.all');
  const several=!!w.sents?.length,action=w.id?'data-act="words" data-id="'+safe(w.id)+'" aria-haspopup="dialog" aria-controls="readDialog"':'data-act="all" aria-expanded="false" hidden';
  part(said,JSON.stringify([w.id,w.asked]),()=>'<p class="i-asked">'+safe(w.asked)+'</p><button type="button" class="i-more" '+action+'><span>'+(w.id?'怎麼畫的':'全文')+'</span>'+icon(w.id?'right':'down')+'</button>',
   q=>{const p=q('.i-asked');if(!w.id&&!p.classList.contains('all')&&!sheet.hidden)q('[data-act=all]').hidden=p.scrollHeight<=p.clientHeight+2;});
  said.dataset.of=w.id;if(full&&!said.querySelector('.i-asked.all'))deeds.all(said.querySelector('[data-act=all]'));
  const same=node.dataset.of===String(w.id),unfolded=same?[...node.querySelectorAll('[aria-expanded=true]')].map(b=>b.dataset.act):[];
  part(node,JSON.stringify([w.id,w.sent,w.soon,w.facts,w.pictures,w.sents,w.avoid,w.usual]),()=>(several?'<button type="button" class="i-more" data-act="sent" aria-expanded="false"><span>補寫後的句子，'+w.sents.length+' 份</span>'+icon('down')+'</button><div class="i-sent" hidden>'+w.sents.map(([n,text])=>'<p><b>第 '+n+' 張</b> '+safe(text)+'</p>').join('')+'</div>':w.sent?'<button type="button" class="i-more" data-act="sent" aria-expanded="false"><span>補寫後的句子</span>'+icon('down')+'</button><p class="i-sent" hidden>'+safe(w.sent)+'</p>':w.soon?'<button type="button" class="i-more" disabled><span>補寫後的句子</span></button>':'') // It has its place before it is written, so nothing below moves.
   +(w.avoid?'<p class="i-avoid"><b>不要出現</b> '+(w.usual?'平常的那些':safe(w.avoid))+'</p>':'')+(w.pictures.length?'<div class="i-given">'+w.pictures.map(([src,name])=>'<figure><img src="'+safe(src)+'" alt=""><figcaption>'+name+'</figcaption></figure>').join('')+'</div>':'')+'<p class="i-facts">'+joined(w.facts)+'</p>'+(w.id?LEADS.map(([act,word])=>'<button type="button" class="i-more" data-act="'+act+'" data-id="'+w.id+'"><span>'+word+'</span>'+icon('right')+'</button>').join(''):''));
  node.dataset.of=w.id;for(const name of unfolded){const b=node.querySelector('[data-act='+name+'][aria-expanded=false]');if(b)deeds[name](b);}
 }
 function drawRows(node,list){
  part(node,JSON.stringify(list.map(x=>[x.key,x.title,x.note,x.act,x.open,x.shape,x.src,x.tone])),()=>list.map(x=>'<div class="i-row'+(x.tone?' '+x.tone:'')+'" data-key="'+x.key+'">'+(x.open?'<button type="button" class="i-hit" data-act="'+x.open+'" data-id="'+(x.id??'')+'" aria-label="打開：'+safe(x.title)+'"></button>':'')
   +'<span class="i-k">'+(x.shape?chip(x.shape,40,36):ring(x.icon,0,32,x.tone??'',x.src))+'</span><span><span class="i-title">'+safe(x.title)+'</span><small></small>'+(x.note?'<small class="i-note">'+safe(x.note)+'</small>':'')+'</span>'
   +(x.act?'<button type="button" class="i-do'+(x.act.icon?'':' word')+'" data-act="'+x.act.do+'" data-id="'+x.act.id+'" aria-label="'+safe(x.act.word+'：'+shorten(x.title,60))+'">'+(x.act.icon?icon(x.act.icon):x.act.word)+'</button>':x.open?'<span class="i-to">'+icon('right')+'</span>':'')+'</div>').join(''),
   ()=>list.forEach((x,i)=>{const row=node.children[i],small=row.querySelector('small'),subs=x.sub.filter(Boolean);small.hidden=!subs.length;if(small.children.length===subs.length)subs.forEach((t,k)=>put(small.children[k],t));else small.innerHTML=joined(subs);turned(row.querySelector('circle+circle'),x.share??0);picture(row.querySelector('.i-chip img'),x.shape?.src);turned(row.querySelector('.i-edge .to'),0);}));
 }

 // What was found in the pictures, each with its own button to draw it anew.
 function drawChecks(list){
  const node=el('isleChecks'),all=list.map(c=>[c,jobOf(c.id)]).filter(x=>x[1]),form=JSON.stringify(all.map(([c,j])=>[c,j.result,noctqRepair.fixing(j)]));if(node.dataset.form===form)return;node.dataset.form=form;
  node.replaceChildren(...all.map(([c,j])=>{const box=document.createElement('div');box.className='checks';showChecks(box,j,fixLarge);if(c.n)box.querySelector('strong').textContent='第 '+c.n+' 張，請確認';return box;}));
 }

 // ---- the last tasks. They are read and drawn only while the page is open ----
 // chosen: the one that is shown in place of the work of now. listAt: where the list was then. old: what the server told beyond the page's own rows, and how far.
 // known: the tasks as they were counted last, with what they were counted from.
 const ROWS=24,lines=new Map(),gone=new Set();let chosen='',listed=false,listAt=0,old=null,films=[],filmTag='',learnt={},known=null,drawnAs={};
 const later=(a,b)=>a.created>b.created||a.created===b.created&&a.id>b.id;
 function tasks(){
  const key=[data,data.jobs,data.trash,data.batch,data.active,data.redrawing,old,old.turn,films,learnt];if(known?.key.every((x,i)=>x===key[i]))return known.all;
  const here=new Set(data.jobs.map(j=>j.id));for(const j of data.trash??[])if(!here.has(j.id))gone.add(j.id);for(const id of here)gone.delete(id);
  // Up to end every task is known. What lies beyond it came for another reason, and between them some are missing.
  const end=old.base??old.first??(data.has_more===true?firstPage('jobs').at(-1):null),jobs=new Map([...old.rows,...data.jobs.map(j=>[j.id,j])]),more=old.left??!!end;
  const all=tasksOf([...jobs.values()].filter(j=>!gone.has(j.id)&&!j.archived_at&&(!more||!end||!later(end,j))),new Set([data.active,data.redrawing,...(data.batch?.ids??[])].filter(Boolean)));
  if(more&&all.length>1&&all.at(-1).jobs.length>1)all.pop(); // The rest of that set comes with the next rows.
  const last=more&&end?Date.parse(end.created):-Infinity,others=[...trainingsOf(learnt).filter(t=>t.train.name!==run?.name),...filmsOf(films)].filter(t=>t.at>=last);
  known={key,more,all:others.length?[...all,...others].sort((a,b)=>b.at-a.at):all};return known.all;
 }
 async function older(){
  if(old.busy)return;
  const mine=old,base=mine.base??(data.folders?.length?null:firstPage('jobs').at(-1));mine.busy=true;mine.lost=false;
  try{
   const r=await fetch('/api/jobs?'+new URLSearchParams({folder:'all',...(base?{before:base.id}:{})}),{cache:'no-store',signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error();
   const page=await r.json();for(const j of page.jobs)mine.rows.set(j.id,j);mine.base=page.jobs.at(-1)??base;mine.left=page.has_more===true&&page.jobs.length>0;
  }catch{mine.lost=true;}
  finally{mine.busy=false;mine.turn++;if(mine===old&&open)paint();}
 }
 async function askFilms(){
  if(!document.documentElement.dataset.video)return;
  try{const r=await fetch('/api/videos',{cache:'no-store',headers:filmTag?{'If-None-Match':filmTag}:{},signal:AbortSignal.timeout(8000)});if(r.status===304||!r.ok)return;const {videos}=await r.json();filmTag=r.headers.get('ETag')??'';films=videos;if(open)paint();}catch{/* The list does without them until it is opened again. */}
 }
 // Whoever comes near the end gets the next ones without a press.
 function goOn(){
  const all=tasks();if(all.length>old.many){old.many+=ROWS;paint();}else if(known.more&&!old.lost)void older().then(()=>{if(open&&old.many<tasks().length)old.many+=ROWS;if(open)paint();});
 }
 const ending=new IntersectionObserver(seen=>{if(open&&!chosen&&seen.at(-1).isIntersecting)goOn();},{root:scroller,rootMargin:'0px 0px 600px'});
 // The list is folded until he asks for it, at every opening anew. Folded it is not drawn, and nothing is asked for.
 function drawRecent(){
  el('isleList').hidden=!listed;mark(el('isleUnfold'),'aria-expanded',String(listed));if(!listed)return;
  const all=tasks(),some=all.slice(0,old.many),end=el('isleEnd'),form=[old.many,old.busy,old.lost,old.turn,dayOf(Date.now(),Date.now())].join();
  if(drawnAs.all===all&&drawnAs.form===form)return;drawnAs={all,form};const w=about();
  const box=el('isleTasks'),rows=[];let day='';for(const t of some){const d=dayOf(t.at,w.now);if(d!==day)rows.push({key:'day '+d,day:day=d});rows.push({key:t.id,...lineOf(t,w)});}
  const stay=new Set(rows.map(r=>r.key));for(const [key,node] of lines)if(!stay.has(key)){node.remove();lines.delete(key);}
  rows.forEach((r,i)=>{
   let node=lines.get(r.key);if(!node){node=document.createElement(r.day?'h4':'button');if(!r.day){node.type='button';node.className='i-task';node.dataset.act='task';node.dataset.id=r.key;}lines.set(r.key,node);}
   if(r.day)put(node,r.day);else part(node,JSON.stringify(r),()=>'<span class="i-face n'+r.faces.length+(r.none?' none':'')+'">'+r.faces.map(src=>'<img src="'+safe(src)+'" alt="" loading="lazy" decoding="async">').join('')+(!r.faces.length||r.none||r.film?icon(r.icon):'')+'</span><span class="i-told"><span class="i-title">'+safe(r.title)+'</span><small>'+r.signs.map(([word,asks])=>'<b class="'+(asks?'asks':'')+'">'+word+'</b>').join('')+joined(r.sub)+'</small></span>');
   if(box.children[i]!==node)box.insertBefore(node,box.children[i]??null);
  });
  el('isleNone').hidden=!!some.length||known.more;
  const more=some.length<all.length||known.more;end.hidden=!more;end.disabled=!old.lost;put(end,old.lost?'沒有載完，再載入一次':'載入中…');
  ending.unobserve(end);if(more)ending.observe(end);
 }
 // An old task needs its rows among those of the page, so that the large picture, the reader and the box find them.
 function takeIn(jobs){
  const have=new Set(data.jobs.map(j=>j.id)),fresh=jobs.filter(j=>!have.has(j.id));if(!fresh.length)return;
  past.jobs.rows.push(...fresh.filter(j=>!j.folder));noctqFolders.keep(fresh);data=withOlder({...data,jobs:firstPage('jobs'),trash:firstPage('trash')});draw();
 }
 // The pictures around an old one, for the large view: those of the tasks before and after it. More are read when it comes near the end.
 function around(){
  let kept=[];return ()=>{
   if(!open||!old)return kept;
   kept=tasks().flatMap(t=>t.jobs?[...t.jobs].reverse():[]);const at=kept.findIndex(j=>j.id===previewJob?.id);
   if(at>=0&&!data.jobs.some(j=>j.id===kept[at].id)){const row=kept[at];queueMicrotask(()=>takeIn([row]));}
   if(at>kept.length-4&&known.more&&!old.lost)void older();
   return kept;
  };
 }
 const lookAt=()=>chosen?tasks().find(t=>t.id===chosen):null;
 function goTo(id,by=0){
  const t=tasks().find(t=>t.id===id);if(!t)return;if(!chosen)listAt=scroller.scrollTop;
  chosen=id;holding=false;if(t.jobs)takeIn(t.jobs);el('isleSeries').dataset.at='';paint();scroller.scrollTop=0;el('isleLeft').scrollTop=0;sheet.dataset.to='task';sheet.ariaModal='true';
  mark(sheet,'aria-label',[page.big,page.what?.asked,...page.sub].filter(Boolean).join('，'));sheet.focus({preventScroll:true}); // Whoever reads an old one does not write, and the arrow keys are for the tasks. show() has kept where the caret was.
  if(by&&!calmly())for(const x of [scroller,el('isleLeft')])x.animate([{opacity:.3,translate:-by*24+'px'},{opacity:1,translate:'0px'}],{duration:180,easing:EASE});
 }
 // Back to the list at its place. The one that was looked at last is on the screen.
 function leave(){
  const id=chosen;if(!id)return;chosen='';holding=false;sheet.dataset.to='';paint();if(!open)return;
  scroller.scrollTop=listAt;const node=lines.get(id);node?.scrollIntoView({block:'nearest'});if(!writes())(node??sheet).focus({preventScroll:true});
 }
 // by: 1 is the task before in time, -1 the one after it. The end of what is known asks for more first.
 async function step(by){
  const id=chosen,at=()=>tasks().findIndex(t=>t.id===id);let to=tasks()[at()+by];
  if(!to&&by>0&&known.more){await older();if(chosen!==id||!open)return;to=tasks()[at()+by];}
  if(!to)return;const i=tasks().indexOf(to);if(i>=old.many)old.many=i+1;goTo(to.id,by);
 }
 // The later one is at the right, as in the large view.
 for(const [id,by,name] of [['isleEarlier',1,'較早的任務（←）'],['isleLater',-1,'較新的任務（→）']]){const b=el(id);b.innerHTML=icon(by>0?'left':'right');b.title=name;mark(b,'aria-label',name);b.onclick=()=>void step(by);}
 el('isleBack').innerHTML=icon('left');el('islePast').innerHTML=icon('past');el('isleUnfold').innerHTML='<span>最近的任務</span>'+icon('down');
 wireWipe(sheet,e=>!!chosen&&!moves.length&&!e.target.closest('.i-strip'),(x,y)=>{if(Math.abs(x)>Math.abs(y))void step(wayOf(x));});

 // ---- opening and closing: one movement, forward and back ----
 const EASE='cubic-bezier(.2,.8,.2,1)';let moves=[],open=false,writing=null;
 const from=(a,b)=>{const x=a.getBoundingClientRect(),y=b.getBoundingClientRect();return {x:x.left-y.left,y:x.top-y.top,s:x.height/y.height};};
 function movement(back){
  // The page is laid out once and cut to the size of the pill at first. So the island grows out of itself, and nothing is laid out again while it moves.
  const p=pill.getBoundingClientRect(),air=parseFloat(getComputedStyle(pill,'::before').top)||0,s=sheet.getBoundingClientRect(),t={duration:back?200:240,easing:EASE,fill:'both'},list=[],way=frames=>back?frames.reverse():frames;
  if(calmly()||!p.width)return [sheet.animate(way([{opacity:0},{opacity:1}]),{duration:120,fill:'both'})];
  list.push(sheet.animate(way([{clipPath:`inset(${p.top+air-s.top}px ${s.right-p.right}px ${s.bottom-p.bottom+air}px ${p.left-s.left}px round ${p.height/2-air}px)`},{clipPath:'inset(0 0 0 0 round 28px)'}]),t));
  // The small frame and the time have the same proportions in both forms, so they only grow. A copy flies above the part that scrolls.
  const small=pill.querySelector('.i-chip>b'),large=sheet.querySelector('.i-frame');
  if(small&&large){
   const fly=large.cloneNode(true),a=from(small,large),at=large.getBoundingClientRect(),stay=[...large.parentElement.children];fly.classList.add('i-fly');fly.removeAttribute('data-act');fly.inert=true;fly.style.left=at.left-s.left+'px';fly.style.top=at.top-s.top+'px';sheet.append(fly);for(const x of stay)x.style.visibility='hidden';
   const move=fly.animate(way([{transform:`translate(${a.x}px,${a.y}px) scale(${a.s})`,borderRadius:4/a.s+'px'},{transform:'none',borderRadius:'12px'}]),t);move.after=()=>{fly.remove();for(const x of stay)x.style.visibility='';};list.push(move);
  }
  const say=el('isleSay'),big=el('isleBig');if(say.checkVisibility()){const b=from(say,big);list.push(big.animate(way([{transform:`translate(${b.x}px,${b.y}px) scale(${b.s})`},{transform:'none'}]),t));}
  for(const x of [...['isleSub','isleShut','isleCard','isleWay','isleSeries','isleAsked','isleWhat','isleAfter','isleNeeds','isleFoot'].map(el),sheet.querySelector('.i-cap')])if(x)list.push(x.animate(way([{opacity:0,transform:'translateY(-8px)'},{opacity:1,transform:'none'}]),{duration:back?90:170,delay:back?0:70,easing:back?'linear':EASE,fill:'both'}));
  return list;
 }
 const settle=()=>{for(const m of moves){m.after?.();m.cancel();}moves=[];};
 function show(){
  if(open||!view.kind)return;
  const turns=moves.length;open=true;isle.dataset.form='page';mark(tap,'aria-expanded','true');metricsNext=0;watchCard();
  if(turns){for(const m of moves)m.reverse();moves[0].finished.then(()=>{if(open)settle();}).catch(()=>{});return;} // Pressed again while it closes: it turns round where it is.
  // Whoever writes keeps the caret and the keyboard. Everybody else gets the focus into the page.
  writing=writes()?document.activeElement:null;sheet.hidden=false;farNext=0;if(!el('isleRare').hidden)deeds.rare(sheet.querySelector('[data-act=rare]'));begin();page=view=viewOf(facts());drawPage(view);scroller.scrollTop=0;el('isleLeft').scrollTop=0;el('isleSeries').dataset.at='';drawPage(view);
  moves=movement();const mine=moves;mine[0].finished.then(()=>{if(moves===mine&&open)settle();}).catch(()=>{});
  // Its name is what goes on at this moment. It stays so while it is open, or each new second would be read out.
  mark(sheet,'aria-label',[view.big,...view.sub].join('，'));sheet.ariaModal=writing?null:'true';if(!writing)sheet.focus({preventScroll:true});
 }
 // Everything of the list begins anew with each opening, and nothing of it stays while the page is closed.
 function begin(){old={rows:new Map(data.jobs.map(j=>[j.id,j])),first:data.has_more===true?firstPage('jobs').at(-1):null,base:null,left:null,busy:false,lost:false,many:ROWS,turn:0};chosen='';listed=false;known=null;drawnAs={};sheet.dataset.to='';runNext=0;void askTraining();}
 function unfold(){listed=true;if(data.folders?.length&&!old.turn)void older();void askFilms();paint();}
 // atOnce: a finger has pulled it away already.
 function hide(atOnce=false){
  if(!open)return;
  open=false;mark(tap,'aria-expanded','false');if(!chosen){for(const n of news)if(n.id===view.id&&(n.kind==='done'||n.kind==='halt'))n.seen=true;if(view.kind==='trained'&&!view.small&&trained)trained.at=0;if(view.kind==='filmed'&&!view.small)noctqFilms.seen();}
  const end=()=>{if(open)return;settle();sheet.hidden=true;chosen='';known=null;drawnAs={};old=null;gone.clear();lines.clear();el('isleTasks').replaceChildren();sheet.style.clipPath='';isle.dataset.form='pill';holding=false;const at=document.activeElement;if(at===document.body||isle.contains(at))HTMLElement.prototype.focus.call(writing?.checkVisibility()&&!finger.matches?writing:tap,{preventScroll:true});paint();};
  if(atOnce===true)return end();
  if(moves.length)for(const m of moves)m.reverse();else{sheet.style.clipPath='';moves=movement(true);}
  isle.dataset.form='going';moves[0].finished.then(end).catch(()=>{});
 }
 const steady=e=>{if(writes())e.preventDefault();};isle.addEventListener('mousedown',steady);
 tap.onclick=show;for(const id of ['isleShut','isleShade'])el(id).onclick=()=>hide();el('lineOpen').addEventListener('click',()=>hide());el('isleShut').innerHTML=icon('up');
 backCloses(sheet,()=>open,()=>chosen?leave():hide());
 addEventListener('keydown',e=>{
  if(!open||e.isComposing||document.querySelector('dialog[open]'))return; // A window that was opened from here lies over it and closes first.
  if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();chosen?leave():hide();}
  else if(chosen&&/^Arrow(Left|Right)$/.test(e.key)&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!writes()){e.preventDefault();void step(e.key==='ArrowRight'?-1:1);}
  else if(e.key==='Tab'){const all=[...sheet.querySelectorAll('button:not([disabled]),a[href]')].filter(x=>x.checkVisibility()),edge=e.shiftKey?all[0]:all.at(-1),at=document.activeElement;if(at===edge||!sheet.contains(at)||at===sheet&&e.shiftKey){e.preventDefault();(e.shiftKey?all.at(-1):all[0]).focus();}}
 },true);
 // A push upwards takes the page along: from the head or the foot always, from the middle only when there is nothing left to scroll.
 // Not where an old task is read. There it means to read on, also when all of it is on the screen, and only the head takes it.
 let push=null;const once=()=>{const swallow=e=>{e.stopPropagation();e.preventDefault();};addEventListener('click',swallow,{capture:true,once:true});setTimeout(()=>removeEventListener('click',swallow,true),60);};
 sheet.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'||moves.length||!e.isPrimary)return;push={y:e.clientY,x:e.clientX,at:performance.now(),far:0,on:false,edge:!!e.target.closest(chosen?'#isleHead,#isleNow':'#isleHead,#isleFoot')||!chosen&&scroller.scrollHeight<=scroller.clientHeight+1&&!e.target.closest('.i-strip')};});
 addEventListener('pointermove',e=>{
  if(!push||!e.isPrimary)return;const far=push.y-e.clientY;
  if(!push.on){if(!push.edge||far<8||Math.abs(e.clientX-push.x)>far)return;push.on=true;clearTimeout(rest);}
  push.far=Math.max(0,far);sheet.style.clipPath=`inset(0 0 ${push.far}px 0 round 28px)`;el('isleFoot').style.translate=`0 ${-push.far}px`;
 });
 const drop=()=>{
  if(!push)return;const p=push;push=null;if(!p.on)return;el('isleFoot').style.translate='';once();
  if(p.far>56||p.far>16&&p.far/(performance.now()-p.at)>.25)hide();
  else{const cut=sheet.style.clipPath;sheet.style.clipPath='';if(!calmly())sheet.animate([{clipPath:cut},{clipPath:'inset(0 0 0 0 round 28px)'}],{duration:160,easing:EASE});}
 };
 addEventListener('pointerup',drop);addEventListener('pointercancel',drop);
 scroller.addEventListener('scroll',edges,{passive:true});
 // A finger that rests on the picture of an edit sees the picture it began with. A short press goes to the canvas.
 let rest=0;sheet.addEventListener('pointerdown',e=>{clearTimeout(rest);if(e.target.closest('.i-frame')&&page.shape?.base)rest=setTimeout(()=>{holding='held';paint();},220);});
 for(const kind of ['pointerup','pointercancel'])addEventListener(kind,()=>{clearTimeout(rest);if(holding==='held'){holding=false;paint();if(kind==='pointerup')once();}});
 sheet.addEventListener('contextmenu',e=>{if(e.target.closest('.i-frame'))e.preventDefault();});

 // ---- what can be done here. Each one is something that the page could do already ----
 const jobOf=id=>data.jobs.find(j=>j.id===id)??news.find(n=>n.id===id)?.job,read=id=>{for(const n of news)if(n.id===id)n.seen=true;};
 const deeds={
  film(b,id){const f=lookAt()?.films?.[0];if(f)location.assign('/video#watch='+f.id);else noctqFilms.open(id);},filmStop(b,id){void noctqFilms.stop(id);},filmSeen(){noctqFilms.seen();hide();},
  all(b){const on=el('isleAsked').querySelector('.i-asked').classList.toggle('all');mark(b,'aria-expanded',String(on));b.firstChild.textContent=on?'收起':'全文';edges();},
  sent(b){const p=el('isleWhat').querySelector('.i-sent');p.hidden=!p.hidden;mark(b,'aria-expanded',String(!p.hidden));edges();},
  rare(b){const more=el('isleRare');more.hidden=!more.hidden;mark(b,'aria-expanded',String(!more.hidden));edges();},
  base(){holding=!holding;paint();},
  stop:()=>halt.click(),rest:()=>void stopRest(),cancel:(b,id)=>void leaveLine([id]),retry:()=>void poll(),trainStop:()=>void endTraining(),
  show(b,id){
   const j=jobOf(id);if(!j)return;
   openImagePreview(j,b,chosen?around():()=>data.jobs.filter(x=>placeOf(x)===placeOf(j)&&!x.archived_at),null);
  },
  cell(b,id){
   const ids=page.series.frames.map(f=>f.id),j=jobOf(id);
   if(j)openImagePreview(j,b,()=>ids.map(jobOf).filter(Boolean));else noctqRead.open(ids,id,Number(b.dataset.at));
  },
  curve(){noctqCurve.open(far);},words(b,id){noctqRead.from(jobOf(id));},set(b){deeds.group(b,page.id);},
  task(b,id){goTo(id);},back:()=>leave(),now(){leave();scroller.scrollTop=0;sheet.focus({preventScroll:true});},
  recent(b){
   if(listed&&b.id==='isleUnfold'){listed=false;return;}
   if(!listed)unfold();const to=el('isleRecent');scroller.scrollTo({top:scroller.scrollTop+to.getBoundingClientRect().top-scroller.getBoundingClientRect().top,behavior:calmly()?'instant':'smooth'});if(b.id!=='isleUnfold')to.focus({preventScroll:true});
  },
  // The new picture is the work of now, so its page takes the place of the old one.
  async anew(b,id){const j=jobOf(id),was=data.jobs[0]?.id,mine=chosen;if(!j)return;await drawAgain(j,noctqRepair.weighs(j)?'/api/redraw':'/api/again');if(open&&chosen&&chosen===mine&&data.jobs[0]?.id!==was)deeds.now();},
  refill(){const t=lookAt();if(!t?.jobs)return;hide();const first=t.jobs.find(j=>j.options?.round===undefined)??t.jobs[0],count=wantedOf(t.jobs);if(count>1)void restore(first,count);else redo(first);},
  onward(){old.lost=false;goOn();},
  training(){trainingOpen(lookAt()?.train?.name);}, // Its window lies over the island, so closing it leads back to the task.
  first(b,id){const j=otherOf(jobOf(id));if(j)deeds.show(b,j.id);},
  group(b,id){const t=lookAt();if(t){const ids=t.jobs.map(j=>j.id);window.noctqBatchView.openBatch({id:ids[0],ids,total:ids.length,done:t.jobs.filter(j=>j.result).length},b);return;}const of=news.find(n=>n.id===id)?.batch??(data.batch?.ids.includes(id)?data.batch:null);hide();read(id);if(of)window.noctqBatchView.openBatch(of,tap);else window.noctqBatchView.openVersions(id,tap);},
  // The large picture is only the ground of the details here. So it closes with them, and he is back at the task.
  info(b,id){
   const j=jobOf(id);if(!j)return;openImagePreview(j,b,chosen?around():()=>data.jobs);showDetails();
   const back=()=>{if(!detailsSheet.open&&!returnToDetails)imagePreview.close();},over=()=>{if(imagePreview.open||returnToDetails)return;detailsSheet.removeEventListener('close',back);imagePreview.removeEventListener('close',over);};
   detailsSheet.addEventListener('close',back);imagePreview.addEventListener('close',over);
  },
  redo(b,id){const j=jobOf(id);if(!j)return;hide();read(id);redo(j);},
  more(b,id){const n=news.find(x=>x.id===id),first=n&&jobOf(n.batch.id);if(!first)return;hide();read(id);void restore(first,n.batch.total-n.batch.done);},
  seen(b,id){read(id);hide();},trainSeen(){trained=null;keep(sessionStorage,TRAINED,null);hide();},
  box(b,id){const j=jobOf(id);hide();studio.toBox(j&&{...j,reference_url:studio.box('change').text.trim()&&j.reference_url?j.reference_url:''});caret();},library(){for(const n of news)if(n.kind==='done')n.seen=true;hide();studio.library(true);el('historyClose').focus({preventScroll:true});},
  line:()=>el('lineOpen').click(),train(){hide();el('trainOpen').click();},talk(){hide();el('talkOpen').click();},write(){hide();noctqPaper.show();},writeStop(){noctqPaper.halt();},backup(){hide();openSettings('backupBox');},bring(){hide();el('importDialog').showModal();},
 };
 // The same button stops a picture and a video, whichever the island tells of.
 halt.addEventListener('click',e=>{if(view.kind==='film'){e.stopImmediatePropagation();void noctqFilms.stop(view.id);}},true);
 sheet.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(b&&!b.disabled&&!(['show','group','cell','set'].includes(b.dataset.act)&&performance.now()<begins)){deeds[b.dataset.act]?.(b,b.dataset.id);if(open)paint();}});

 // ---- what is over, until it was seen ----
 // {id, job, kind: done, bad or halt, at, on: it lay on the canvas, batch, again, first, missed, back: its words are in the box again, last: the last step picture}
 const TRAINED='noctq.trained',SEEN='noctq.stages';let news=[],trained=kept(sessionStorage,TRAINED),holds=0;
 // The server forgets the step pictures of a job that did not come to its end. So the last one is copied from the page.
 function lastStep(n){
  const img=[el('canvasWaiting').querySelector('img'),el('islePic').querySelector('.i-now'),el('isleMark').querySelector('img')].find(x=>x?.complete&&x.naturalWidth&&/^\/api\/preview\//.test(x.getAttribute('src')??''));if(!img)return;
  const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;c.getContext('2d').drawImage(img,0,0);c.toBlob(b=>{if(b){n.last=URL.createObjectURL(b);paint();}},'image/jpeg');
 }
 // Whoever stopped a series and began something else since has gone on. The series is not told again then.
 function add(n){const begun=Date.parse((data.jobs.find(j=>j.id===n.batch?.ids[0])??n.job).created);Object.assign(n,{at:Date.now(),seen:false});news=[n,...news.filter(x=>x.id!==n.id&&!(x.kind==='halt'&&x.at<begun))].slice(0,12);if(n.job.status==='failed'&&!n.last)lastStep(n);if(n.kind==='halt')holds=performance.now()+800;}
 const kindOfEnd=j=>j.status==='done'?'done':isleView.halted(j)?'halt':'bad';
 // One picture. The ones of a series are told together, by series(). goesOn: this one failed, and the others are drawn all the same. That is told at once.
 function ended(job,inSeries=false,goesOn=false){
  const old=news.find(n=>n.id===job.id),back=givenBack===job.id;if(old){old.back=back;return look();}
  if(inSeries&&!goesOn||job.options?.redraw_of&&job.status==='done')return;
  add({id:job.id,job,goesOn,kind:kindOfEnd(job),on:studio.current()===job.id,back});look();
 }
 function again(job,missed){add({id:job.id,job,kind:'done',again:true,first:!!otherOf(job),missed});look();}
 function series(b){
  seenBatch(b);const of=id=>data.jobs.find(j=>j.id===id),last=of(b.ids.at(-1))??of(b.id);if(!last)return;
  // When the last one was drawn and an earlier one was not, that one says why some are missing.
  const job=b.failed&&last.status==='done'?b.ids.map(of).findLast(j=>j?.status==='failed')??last:last;
  const told=news.filter(n=>b.ids.includes(n.id)),step=told.find(n=>n.id===job.id)?.last;news=news.filter(n=>!told.includes(n)); // What was told of them meanwhile is part of it now.
  for(const n of told)if(n.last&&n.last!==step)URL.revokeObjectURL(n.last);
  add({id:job.id,job,last:step,kind:b.reason?kindOfEnd(job)==='bad'?'bad':'halt':'done',batch:b,back:givenBack===job.id,on:!b.reason&&!b.warned&&studio.current()===job.id});look();
 }
 function sift(now){
  const now2=studio?.current();
  const before=news;news=news.filter(n=>{
   n.job=data.jobs.find(j=>j.id===n.id)??n.job;n.age=(now-n.at)/1000;if(open&&n.id===view.id)return true;
   if(n.seen||n.job.archived_at||n.job.missing)return false;
   if(n.kind==='halt')return n.batch?n.batch.done<n.batch.total:n.age<4;
   if(n.kind==='bad')return !(failureRead(n.id)&&n.age>1.5); // Its reason was on the screen.
   if(n.again)return n.age<60;
   return isleView.keepResult(n,now2,data.active);
  });
  for(const n of before)if(n.last&&!news.includes(n))URL.revokeObjectURL(n.last);
  if(trained&&el('trainDialog').open){trained=null;keep(sessionStorage,TRAINED,null);}
 }

 // ---- what the page saw of the stages, for the times beside them. A reload in the middle of a picture does not lose them ----
 const stages=kept(sessionStorage,SEEN)??{};
 function watch(job){
  if(!job||!['queued','running'].includes(job.status))return;
  const now=Date.now(),key=stageKey(job.stage)||'wait',fresh=!stages[job.id],mine=stages[job.id]??={},before=JSON.stringify(mine),begun=Date.parse(job.created);
  if(job.options?.expand)mine.written=true;
  if(!mine[key]||mine[key][1]){
   for(const s of Object.values(mine))if(Array.isArray(s)&&s[1]===null)s[1]=now;
   mine[key]=[mine[key]?mine[key][0]:!fresh?now:key==='wait'||now-begun<2500?begun:null,null];
  }
  if(job.stage==='取樣中'&&job.total)mine.step=[job.step,job.total];
  if(JSON.stringify(mine)===before)return;
  for(const id of Object.keys(stages).slice(0,-12))delete stages[id];
  keep(sessionStorage,SEEN,stages);
 }

 // ---- the training ----
 // The list of the runs once after loading, and every 15 seconds while one goes on. A card that is at work without a job of this page says that one has begun.
 let run=null,far=null,runNext=0,runAsked=0,farNext=0,asking=false,hinted=false;
 const grab=async path=>{const r=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error();return r.json();};
 async function askTraining(){
  if(asking||document.hidden)return;
  const now=Date.now(),lease=hardware?.lease,busy=!!lease?.mine&&lease.state==='busy'&&['train','vision'].includes(lease.task)&&!data.active&&!data.analyzing;
  if(!busy)hinted=false;const hint=!run&&busy&&(!hinted||now-runAsked>4000);if(hint)hinted=true;
  if(now>=runNext||hint){
   asking=true;runAsked=now;
   try{
    const out=await grab('/api/training'),was=run;learnt=out;run=out.run??(out.running?{name:out.running}:null);
    if(!run&&was?.name&&out.last?.name===was.name&&!out.last.stopped&&!el('trainDialog').open){trained={...out.last,at:Date.now()};keep(sessionStorage,TRAINED,trained);}
    if(!run)far=null;else if(was?.name!==run.name||was.step!==run.step)farNext=0;
    runNext=run?Date.now()+15000:Infinity;
   }catch{runNext=Date.now()+15000;}
   finally{asking=false;paint();}
  }else if(run?.name&&now>=farNext){
   asking=true;
   try{far={...await grab('/api/training-progress'),at:Date.now()};if(!far.going||far.step!==run?.step&&now-runAsked>2000)runNext=0;}catch{/* The next look may do better. */}
   finally{asking=false;farNext=Date.now()+(open?2000:5000);paint();}
  }
 }
 async function endTraining(){
  if(!run?.name)return;
  try{const r=await fetch('/api/training/'+encodeURIComponent(run.name)+'/stop',{method:'POST',signal:AbortSignal.timeout(7000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:'{}'}),out=await r.json().catch(()=>({}));if(!r.ok)throw Error(out.error||'沒有確認。');if(run)run.stopping=true;}
  catch(e){toastError('訓練沒有停下來。'+reason(e,'請再試一次。'));}
  finally{runNext=0;trainingLook();paint();}
 }

 // ---- everything that the page knows, in the form that the pure part asks for ----
 const sizes=new Map(); // The size of a picture that only its own file tells.
 function sizeOf(url){
  if(!url)return null;if(sizes.has(url))return sizes.get(url);
  sizes.set(url,null);const img=new Image();img.onload=()=>{sizes.set(url,[img.naturalWidth,img.naturalHeight]);paint();};img.src=url;return null;
 }
 function base(j){
  if(!j.reference_url)return null;const photo=el('canvasPhoto'),is=(wh,exact)=>wh&&{w:wh[0],h:wh[1],exact};
  return is(data.jobs.find(x=>x.id===j.options?.previous)?.result?.size,true)??is(photo.getAttribute('src')===j.reference_url&&photo.complete&&photo.naturalWidth?[photo.naturalWidth,photo.naturalHeight]:null,true)
   ??is(open?sizeOf(j.reference_url):sizes.get(j.reference_url),true)??is(sizeOf(j.reference_thumb_url),false);
 }
 const WORDS={write:'補寫細節',style:'補寫畫風',form:'編排畫風',translate:'翻譯'};
 function readingNow(){
  if(!data.analyzing&&!reading&&!assisting)return null;
  const s=data.vision,helps=!reading&&s?.stage==='prompt',thumb=reading&&el('thumb'+readingSlot),started=reading?visionStart:Date.parse(s?.started??'')||0;
  return {word:translatingStyle?'整理對照':helps?WORDS[s.task]??'整理提示詞':'讀圖',stage:s?.stage??'',started,usual:reading?visionTypical:null,picture:thumb?.naturalWidth?{w:thumb.naturalWidth,h:thumb.naturalHeight,src:thumb.src}:null};
 }
 let gap=0,card={share:null,busy:false,kept:false,known:false,soon:true,warned:false},heardAt=Date.now(); // card: what showRuntime() has found out. heardAt: the last answer of the workbench.
 // What the words about a task need.
 const about=()=>({now:Date.now(),doing,presets,limits,own:ownLimits,unet:'',data,seen:r=>pictureFor(r),kind:kindName,says:saysOf,asked,sent:sentText,redo:redoLabel,base,log:id=>stages[id]??{},slow:()=>false,warns:needsLook,changed:j=>noctqChange.of(j).facts.map(f=>({words:noctqChange.tight(noctqChange.factWords(f)),short:noctqChange.tight(noctqChange.factShort(f))})),usual:negativePrompt,preview:()=>''});
 function facts(){
  const now=Date.now(),lost=pollingError&&now-heardAt>10000?pollingError===true?'gone':pollingError:'',phone=innerWidth<=820||innerHeight<500,bringing=el('importDialog').hasAttribute('data-busy')&&!el('importDialog').open;
  sift(now);
  const running=data.jobs.find(j=>j.id===data.active),until=c=>c?Math.max(0,(c.end-now)/1000):null,backup=backups?.going?.();
  return {...about(),now,data,lost,seen:r=>pictureFor(r),presets,limits,own:ownLimits,unet:PAGE.unet,kind:kindName,asked,sent:sentText,redo:redoLabel,slow:j=>isLarge(j.options?.helper??'builtin'),base,preview:j=>'/api/preview/'+j.id+'?n='+j.preview,log:id=>stages[id]??{},
   left:countdown?.id===data.active?until(countdown):null,batchLeft:data.batch?until(batchCountdown):null,pressed:stopPending,onCanvas:!!running&&!el('canvasWaiting').hidden&&!!studio?.waitsFor(running.id),
   between:!running&&!!data.line?.length&&!data.line_note&&now-gap<1500,news,training:run?{run,far:far&&{...far,age:(now-far.at)/1000}}:null,trained:trained&&{...trained,age:(now-trained.at)/1000},
   film:noctqFilms.going(),filmed:noctqFilms.ended(),reading:readingNow(),talk:talk?.going?.()??null,write:noctqPaper.going(),backup:backup||null,bring:bringing?{text:el('importDoing').textContent,part:el('importPart').textContent,share:el('importBar').hidden?0:el('importBar').value}:null,
   card,shown:open?view.id:undefined,trains:!!hardware?.lease?.mine&&hardware.lease.task==='train',phone,close:narrow.matches&&el('canvasZoom').value!=='fit'};
 }

 // ---- painting. The numbers go on by a clock of its own, twice a second, while there is something to show ----
 // page: what the open page shows. That is the work of now, or an older task that somebody chose.
 let view={},page={},heard='',due=false,begins=0; // begins: work has just begun on the open page. Its picture lies where the card was, so for a moment a press there was meant for the card.
 function paint(){
  const rested=view.rest;view=viewOf(facts());if(open&&rested&&!view.rest)begins=performance.now()+600;pill.hidden=false;isle.toggleAttribute('data-rest',!!view.rest&&!(open&&chosen));if(!open&&!moves.length)isle.dataset.form='pill';
  if(!moves.length)drawPill(view);if(open){const t=lookAt();if(chosen&&!t)return leave();page=t?pastOf(t,about()):view;isle.toggleAttribute('data-past',!!t);isle.toggleAttribute('data-bad',!!t&&page.tone==='need');if(t){const all=tasks(),i=all.indexOf(t);el('isleLater').hidden=!i;el('isleEarlier').hidden=i===all.length-1&&!known.more;}drawPage(page);}
  // Read out is only what is new: an end, a failure, a wait, a lost connection. The stages are in #runtimeState, and the seconds nowhere.
  tell(view.heard||(view.tone!=='run'?[view.big,view.told,...view.sub].filter(Boolean).join('，'):view.big==='已停止'?[view.big,...view.sub].join('，'):view.fresh?view.big:''));
 }
 const tell=text=>{if(text!==heard){heard=text;put(el('isleTell'),text);}};
 // now: what showRuntime() has found out about the card. While one look fails, the last one still counts.
 function look(now={}){
  const running=data.jobs.find(j=>j.id===data.active);if(!pollingError){card=now.card??card;heardAt=Date.now();}
  if(running){gap=Date.now();watch(running);}
  void askTraining();
  // The list and what ended with it come one after the other. Between them nothing would seem to go on, and the open page would close.
  if(!due){due=true;queueMicrotask(()=>{due=false;paint();});}
 }
 let clock=0;
 const tick=()=>{clearTimeout(clock);if(document.hidden)return;clock=setTimeout(tick,500);if(open&&data.batch)candidateNotice();void askTraining();if(!view.rest||open||news.length)paint();};
 document.addEventListener('visibilitychange',tick);addEventListener('resize',()=>{keyed();kind='';paint();});window.visualViewport?.addEventListener('resize',paint);
 for(const kind of ['focusin','focusout'])document.addEventListener(kind,()=>setTimeout(paint));
 el('trainDialog').addEventListener('close',()=>{runNext=0;void askTraining();});
 // A series that was cut short while nobody looked. seenBatch() has kept which one was told already.
 {const b=data.last_batch;if(b)welcome(b);}
 function welcome(b){let told='';try{told=localStorage.getItem('noctq.seenBatch')}catch{}if(b?.reason&&b.ended!==told)series(b);}
 tick();
 return {look,ended,again,series,welcome,keyed,shape:j=>shapeOf(j,{presets,limits,own:ownLimits},base(j)),open:show,close:hide,isOpen:()=>open};
}
island=createIsland();showRuntime();
