'use strict';
// How a picture came about: what the workbench kept while it was drawn, see app/noctq_record.py. The reader shows it, and a diagnosis takes it along.
// BEGIN PURE
const RECORD_FOR={write:'補寫',missed:'補上漏掉的東西',gaps:'補畫風的空格'},RECORD_MORE={再補細節的規則:'再補一段',照意見改寫的規則:'照意見改寫',換畫風的規則:'寫換畫風後的樣子',讀出圖上文字的規則:'讀圖上的字'};
const saysNumber=n=>Number(n).toLocaleString('en-US'),saysSeconds=n=>Number.isFinite(n)?(n<10?Math.round(n*10)/10:Math.round(n))+' 秒':'';
const recordPart=text=>String(text??'').split(/[，,。；;！？!?\n]+/).map(c=>c.trim()).filter(Boolean);
// What stands in the words that were sent and not in those that were written: whole lines first, and only when a line is a mix its parts.
function sentBeside(sent,...known){
 const lines=known.join('\n').split('\n').map(l=>l.trim()),parts=new Set(known.flatMap(recordPart)),whole=known.join('\n');
 return String(sent??'').split('\n').map(l=>l.trim()).filter(l=>l&&!lines.includes(l)&&!whole.includes(l)).flatMap(l=>{const all=recordPart(l);return all.some(c=>parts.has(c))?all.filter(c=>!parts.has(c)):[l];});
}
const lastOf=(steps,kind)=>steps.findLast(s=>s.kind===kind),recordChoice=(steps,what)=>steps.filter(s=>s.kind==='choices').at(-1)?.list.find(c=>c.what===what);
// The small line below the written words: who wrote them, how long it took, and whose they are.
function saysWritten(steps){
 const step=lastOf(steps,'words');if(!step)return '';
 const asked=step.asked??[],took=asked.reduce((sum,q)=>sum+(q.seconds||0),0),names=[...new Set(asked.map(q=>q.model).filter(Boolean))];
 return [names.join('、'),took?saysSeconds(took):'',asked.length>1?'問了 '+asked.length+' 次':'',step.ahead?'先寫好了，直接拿來用':'',step.shared>1?'和另外 '+(step.shared-1)+' 張共用':'',step.edited?'補寫之後你又改過':'',step.lost?'這段補寫的過程沒有留下':''].filter(Boolean).join('，');
}
// How it was drawn, in one line.
function saysDrawn(sent,turbo=false){
 if(!sent)return '';
 return [(turbo?'加速 ':'')+sent.steps+' 步',[sent.sampler,sent.schedule].filter(Boolean).join(' · '),sent.size?.join(' × '),Number.isInteger(sent.seed)?'種子 '+sent.seed:'',...(sent.loras??[]).map(l=>'LoRA '+l.file.split(/[\\/]/).pop().replace(/\.safetensors$/i,'')+'，強度 '+l.strength)].filter(Boolean).join('，');
}
// One row for each question and each decision, in the order of time. parts: what a press shows. rule: the instructions come only when somebody asks for them.
function wayRows(steps,shown=''){
 const rows=[],row=(key,name,sum,parts=[],more={})=>rows.push({key,name,sum:sum.filter(Boolean).join('，'),parts:parts.filter(p=>p[1]),...more});
 const questions=(step,at,first)=>{
  let before='';
  (step.asked??[]).forEach((q,n)=>{
   const rule=q.system?.name??'',name=!n&&first||RECORD_MORE[rule]||(rule===before?'再問一次':first||rule);before=rule;
   const end={failed:'沒有問成',stopped:'被停下了',short:'沒有寫完'}[q.end]??(q.used===false?'沒有採用':''),same=!!shown&&String(q.answer??'').trim()===shown.trim();
   const set=Object.entries({temperature:'溫度',seed:'種子',tokens:'token 上限',think:'思考'}).filter(([k])=>q.set?.[k]!==undefined&&q.set[k]!==null&&q.set[k]!=='').map(([k,label])=>label+' '+q.set[k]).join('，');
   row(at+'.'+n,name,[q.model,saysSeconds(q.seconds),end],[['給它的內容',q.user],['附的圖',q.pictures?q.pictures+' 張':''],['它的回答',same?'就是上面補寫後的字。':q.answer],['設定',set]],{rule:q.system?.id?q.system:null,off:!!end});
  });
 };
 steps.forEach((step,at)=>{
  if(step.kind==='words'){
   questions(step,at,RECORD_FOR[step.for]??'補寫');
   const taken=step.taken??[],added=step.added??[];
   if(taken.length||added.length)row(at+'.own','工作台整理補寫的字',[taken.length&&'拿掉 '+taken.length+' 處',added.length&&'加上 '+added.length+' 處'],[['拿掉的',taken.join('\n')],['加上的',added.join('\n')]]);
  }else if(step.kind==='choices')step.list.forEach((c,n)=>row(at+'.'+n,c.name,[c.is,c.why]));
  else if(step.kind==='result')row(at+'','結果',[{done:'畫好了',stopped:'停下了',failed:'沒有畫成'}[step.state]??step.state,saysSeconds(step.seconds),step.again?'ComfyUI 中途重開，所以又送了一次':'']);
  else if(step.kind==='looked'){
   const points=step.points??[],of=v=>points.filter(p=>p.verdict===v).length,mark={yes:'有',no:'沒有',unsure:'看不出來'};
   row(at+'','看圖核對',[of('yes')&&of('yes')+' 項有',of('no')&&of('no')+' 項沒有',of('unsure')&&of('unsure')+' 項看不出來',!points.length&&'沒有結果'],[['看到的',points.map(p=>p.want+'：'+(mark[p.verdict]??p.verdict)+(p.verdict!=='yes'&&p.seen?'，看到的是'+p.seen:'')+(p.written==='no'?'。送出的字裡沒有寫到':p.written==='yes'?'。送出的字裡有寫':'')).join('\n')]]);
   questions(step,at,'核對時問模型');
  }else if(step.kind==='redraw')row(at+'','另外再畫一張',[step.missed?.length?'因為漏了'+step.missed.map(m=>typeof m==='string'?m:m.want).join('、'):step.itself?'因為這張畫壞了':'你要再畫一張']);
 });
 return rows;
}
// ---- what a diagnosis takes along. The question that is kept has only this mark, because conversations are in the backup and the record is not.
const ORIGIN_MARK='【怎麼來的】\n（工作台的過程紀錄，送出時才放進來。）';
const ORIGIN_SAYS={yes:'有寫',no:'沒寫',unsure:'不確定有沒有寫'};
function originOf(b){
 const w=b.written;return [
  w&&'補寫：'+(w.lost?'過程沒有留下':[w.by,w.asked>1?'問了 '+w.asked+' 次':'',w.unused?'其中 '+w.unused+' 次沒有採用':''].filter(Boolean).join('，')||'有')+(w.edited?'，之後我又改過':'')+'。',
  b.taken?.length&&'工作台從補寫拿掉的：'+b.taken.map(t=>'「'+t+'」').join(''),
  b.added?.length&&'工作台加進補寫的：'+b.added.map(t=>'「'+t+'」').join(''),
  b.extra?.length&&'送出時多加的：'+b.extra.map(t=>'「'+t+'」').join(''),
  b.choices?.length&&'決定：'+b.choices.join('；')+'。',
  b.missed?.length&&'漏掉的：'+b.missed.map(([want,written])=>want+'，送出的字裡'+(ORIGIN_SAYS[written]??'不確定有沒有寫')).join('；')+'。'].filter(Boolean).join('\n');
}
// found: the answer of /api/records. versions: [{id, tag}], the oldest first. The same story as an earlier version is told once.
function originText(found,versions,rules=true){
 const told=new Map(),lines=[];
 for(const {id,tag} of versions){
  const text=found?.records?.[id]?originOf(found.records[id]):'';if(!text)continue;
  const like=told.get(text);if(like)like.push(tag);else{const tags=[tag];told.set(text,tags);lines.push([tags,text]);}
 }
 if(!lines.length)return '';
 const names=tags=>'第 '+tags.join('、')+' 張',tagOfId=new Map(versions.map(v=>[v.id,v.tag])),used=r=>(r.used??[]).map(id=>tagOfId.get(id)).filter(Boolean),given=rules?(found.rules??[]).filter(r=>r.text&&used(r).length):[];
 return ['【怎麼來的】\n這是工作台記下的事實。漏掉的東西如果送出的字裡沒寫，就把它寫進新提示詞。如果有寫，就換寫法、位置或設定。回答第 3 點時，說明問題出在哪一段：我寫的字、補寫、工作台多加的字、排除詞、設定'+(given.length?'，或補寫的指示。出在指示時，引用那一句，並寫出可以怎麼改。':'。')+'\n\n'+lines.map(([tags,text])=>names(tags)+'\n'+text).join('\n\n'),
  given.length&&'【工作台給補寫模型的指示】\n這是工作台交給補寫模型的話，放在這裡給你分析。\n\n'+given.map(r=>'〈'+r.name+'〉用在'+names(used(r))+'\n'+r.text).join('\n\n')].filter(Boolean).join('\n\n');
}
const withOrigin=(question,text)=>String(question??'').replace(ORIGIN_MARK+'\n\n',()=>text?text+'\n\n':'');
// END PURE

window.noctqRecord=(()=>{
 const HEAD={'Content-Type':'application/json','X-NoctQ-Board':'1'},make=(tag,cls='',text='')=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e;};
 // ---- one picture, for the reader. It is asked for only while somebody reads, and never in the listing.
 let now={id:'',key:'',steps:[],state:''},over=()=>{};
 const keyOf=j=>JSON.stringify([j.id,j.status,j.stage,!!j.result,j.result?.followed]);
 function of(j,changed){
  over=changed;if(!j)return {steps:[],state:''};
  const key=keyOf(j);if(now.key!==key)void load(j,key);
  return now;
 }
 async function load(j,key){
  now=now.id===j.id?{...now,key}:{id:j.id,key,steps:[],state:'loading'};const mine=now;
  try{
   const r=await fetch('/api/jobs/'+j.id+'/record',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error();
   const {steps}=await r.json();if(now!==mine)return;Object.assign(mine,{steps,state:steps.length?'here':'none'});
  }catch{if(now!==mine)return;mine.state=mine.steps.length?'here':'failed';}
  over();
 }
 const reset=()=>{now={id:'',key:'',steps:[],state:''};};
 function partOf(name,text){const box=make('section','way-part'),head=make('div','words-head');head.append(make('h4','',name),setIcon(btn('',()=>void copy(text,'已複製「'+name+'」。'),'ghost inline-icon'),'複製：'+name,'M9 9h11v11H9zM5 15H4V4h11v1'));box.append(head,make('p','words-text',text));return box;}
 function ruleOf(id,rule){
  const box=make('section','way-part'),ask=btn('看給它的指示（'+saysNumber(rule.chars)+' 字）',async()=>{
   ask.disabled=true;
   try{const r=await fetch('/api/jobs/'+id+'/record/text/'+rule.id,{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error();box.replaceChildren(partOf('給它的指示',(await r.json()).text));}
   catch{ask.disabled=false;toast('沒有讀到，請再試一次。');}
  },'text-action');box.append(ask);return box;
 }
 // The rows that are open stay open while the picture goes on.
 function draw(box,id,rows){
  const look=JSON.stringify([id,rows]);if(box.dataset.look===look)return;
  const open=new Set(box.dataset.of===id?[...box.querySelectorAll('details[open]')].map(d=>d.dataset.key):[]);box.dataset.look=look;box.dataset.of=id;
  box.replaceChildren(...rows.map(r=>{
   const opens=r.parts.length||r.rule,node=make(opens?'details':'div','way-row'),head=opens?make('summary'):node,says=make('span','way-says');node.dataset.key=r.key;if(r.off)node.dataset.off='';
   says.append(make('b','',r.name),make('span','',r.sum));head.append(says);if(!opens)return node;
   const fill=()=>{if(node.children.length<2)node.append(...r.parts.map(p=>partOf(...p)),...r.rule?[ruleOf(id,r.rule)]:[]);};
   node.append(head);node.addEventListener('toggle',fill);if(open.has(r.key)){node.open=true;fill();}return node;
  }));
 }
 // ---- several pictures, for a diagnosis. The answer stays for a short time only, because a picture can be deleted for good.
 const asked=new Map(),LASTS=60000;
 function fetched(ids,rules){
  const key=JSON.stringify([ids,!!rules]),old=asked.get(key);if(old&&Date.now()-old.at<LASTS)return old.work;
  const work=(async()=>{
   const r=await fetch('/api/records',{method:'POST',headers:HEAD,body:JSON.stringify({ids,rules:!!rules}),signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error();return r.json();
  })().catch(()=>{asked.delete(key);return null;}); // Without the record the question goes out as it did before there was one.
  for(const [k,v] of asked)if(Date.now()-v.at>=LASTS)asked.delete(k);
  asked.set(key,{at:Date.now(),work});return work;
 }
 const origin=async({versions,rules})=>originText(await fetched(versions.map(v=>v.id),rules),versions,rules);
 // The words of a turn as the model gets them.
 const wordsOf=async turn=>turn.record?withOrigin(turn.question,await origin(turn.record)):turn.question;
 return Object.freeze({of,reset,draw,fetched,wordsOf});
})();
