// How much of a conversation the model can read. Every question brings all that came before it, so a long conversation has no room some day.
// It is counted here before it is sent. Then the oldest pictures make way for their words, and the page says so. Nothing is lost silently, and the person can send all of it.
'use strict';
// BEGIN PURE
// The thought and the answer need room behind the question. The numbers are tokens, and a guess: an answer tells the true count, see talkRoom.learn().
const ANSWER_ROOM=2048,THOUGHT_ROOM=8192;
function wordTokens(text){let wide=0;for(const c of String(text??''))if(c>'\u2e7f')wide++;return Math.ceil(wide*.8+(String(text??'').length-wide)*.32);}
// Both engines count a picture in squares of 32 pixels. most: Ollama makes a larger one smaller by itself.
const pictureTokens=(w,h,most=Infinity)=>Math.min(most,Math.max(1,Math.round(w/32))*Math.max(1,Math.round(h/32))+2);
// turns, the oldest first: {words, reply, pictures: [tokens], told: tokens of the words that can stand for the pictures, keep: a diagnosis, bare, out: what stayed out the last time}.
// room: for all of them. share: how large the pictures were the last time. What stayed out stays out, or the engine would have to read everything again with every question.
// Once there is too much, a fifth of the room is made free, so that this does not happen with every question.
function fitTalk(turns,room,share=1){
 const held=i=>turns[i].keep||i===turns.length-1,left=turns.map((t,i)=>({bare:!held(i)&&!!t.bare&&t.pictures.length>0,out:!held(i)&&!!t.out}));
 const seen=all=>turns.reduce((sum,t,i)=>all||!left[i].out&&!left[i].bare?sum+t.pictures.reduce((a,n)=>a+n,0):sum,0);
 const words=all=>turns.reduce((sum,t,i)=>!all&&left[i].out?sum:sum+t.words+t.reply+(!all&&left[i].bare?t.told:0),0);
 const total=()=>words()+seen()*share,goal=room*.8,shrink=least=>{if(total()>goal&&seen())share=Math.max(least,Math.min(share,(goal-words())/seen()));};
 if(words(true)+seen(true)<=room)return {left:turns.map(()=>({bare:false,out:false})),share:1,total:words(true)+seen(true)};
 if(total()>room){
  turns.forEach((t,i)=>{if(total()>goal&&!held(i)&&!left[i].out&&t.pictures.length)left[i].bare=true;});
  shrink(.5);
  turns.forEach((t,i)=>{if(total()>goal&&!held(i))left[i].out=true;});
  shrink(.05);
 }
 return {left,share,total:total()};
}
// What stays out, in words. '' when all of it goes along.
function fitWords({pictures=0,questions=0,share=1,middle=false}){
 return [pictures&&'較早的 '+pictures+' 張圖只附文字',share<.97&&'圖縮小一些',questions&&'不附'+(middle?'中間':'最早')+'的 '+questions+' 題'].filter(Boolean).join('，');
}
// The questions of a conversation, the oldest first, and the last one is the one that is asked now. Each comes with those before it that somebody cut in on
// before a word of an answer had come: they go along with it, as one question. What has no answer for another reason stays out.
function asksOf(turns){
 const out=[];let open=[];
 turns.forEach((t,i)=>{const last=i===turns.length-1;if(!last&&!t.answer&&!t.on)return;open.push(t);if(last||t.answer){out.push(open);open=[];}});
 return out;
}
// The words that stand for pictures which have no room any more.
const toldOf=(count,told=[])=>'（這一題附過 '+count+' 張圖，現在放不下，所以沒有附上。'+Array.from({length:count},(_,i)=>told?.[i]?'第 '+(i+1)+' 張的提示詞：'+told[i]:'').filter(Boolean).join('\n')+'）';
// How large a picture gets that may take so many tokens. bar: with the number above it, as the server makes it, see shot() in noctq_talk.py.
function sizeAt(w,h,area,bar=false){const scale=Math.min(1,Math.sqrt(area*1024/(w*h*(bar?17/16:1))));return [Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale))];}
// END PURE

const talkRoom=(()=>{
 const KEY='noctq.talkRoom',known=JSON.parse(PAGE.contexts||'{}'),sizes=new WeakMap();
 const kept=()=>{try{return JSON.parse(localStorage.getItem(KEY))??{};}catch{return {};}};
 // 32768 is what the workbench asks for as long as nobody has named another number. ratio: how much more the model counts than we do.
 const of=id=>{const own=kept()[tagOf(id)];return {context:known[id]??own?.context??32768,ratio:own?.ratio??1};};
 function learn(id,{read,context},guess){
  if(!(context>0))return;const own=of(id);
  try{localStorage.setItem(KEY,JSON.stringify({...kept(),[tagOf(id)]:{context,ratio:guess>2000&&read>0?Math.min(2,Math.max(.5,read/guess)):own.ratio}}));}catch{} // A short question says little about the ratio.
 }
 const thinks=(id,level)=>!!level||!!levelsOf(id)?.length&&levelsOf(id)[0]!=='off';
 // How much a question may bring along, in our own count.
 const free=(id,level)=>{const {context,ratio}=of(id);return Math.max(context*.4,context-ANSWER_ROOM-(thinks(id,level)?THOUGHT_ROOM:0))/ratio;};
 const most=id=>Object.hasOwn(known,id)?Infinity:2116;
 async function blobTokens(blob,id){
  return pictureTokens(...await sizeOf(blob),most(id));
 }
 // A picture that is only on the workbench tells its size itself, {name,w,h}.
 async function sizeOf(blob){
  if(!(blob instanceof Blob))return [blob.w||1536,blob.h||1024];
  if(!sizes.has(blob))sizes.set(blob,createImageBitmap(blob).then(b=>{const size=[b.width,b.height];b.close();return size;},()=>[1536,1024]));
  return sizes.get(blob);
 }
 // The workbench brings a picture that it has. So a phone does not send all of them again with every question.
 function named(blob){const {pictures}=noctqShared,name=blob instanceof Blob?pictures.now(blob):blob.name;return name&&(pictures.here(name)||!(blob instanceof Blob))?name:'';}
 // A picture of the history that the server makes, see diagnose.js.
 const shotTokens=({area,size},id)=>Math.min(area,size?pictureTokens(size[0],size[1]*17/16,most(id)):area);
 const sum=(all,of)=>all.reduce((n,t)=>n+of(t),0),held=(all,ids)=>all.some(t=>ids?.includes(t.id));
 const measured=(rows,id,was)=>Promise.all(rows.map(async all=>({
  words:(await Promise.all(all.map(noctqRecord.wordsOf))).reduce((n,t)=>n+wordTokens(t)+20,0),reply:wordTokens(all.at(-1).answer),told:sum(all,t=>t.pictures.length?wordTokens(toldOf(t.pictures.length,t.told)):0),keep:all.some(t=>t.cast),bare:held(all,was?.bare),out:held(all,was?.out),
  pictures:(await Promise.all(all.map(t=>t.shots?t.shots.map(s=>shotTokens(s,id)):Promise.all(t.pictures.map(b=>blobTokens(b,id)))))).flat()})));
 // What a question takes along. turns ends with it. tight: the model has said that it was too much.
 async function plan(turns,id,level,{whole=false,tight=false}={}){
  const rows=asksOf(turns),was=rows.flat().slice(0,-1).findLast(t=>t.fit)?.fit,all=await measured(rows,id,was),room=free(id,level)-800; // The words of the workbench, RULES in noctq_talk.py. ui-logic.test.cjs checks that they fit.
  const {left,share,total}=fitTalk(all,whole?Infinity:room*(tight?.75:1),was?.share),ids=what=>rows.filter((_,i)=>left[i][what]).flat().map(t=>t.id);
  const fit={bare:ids('bare'),out:ids('out'),share,pictures:sum(rows.filter((_,i)=>left[i].bare&&!left[i].out).flat(),t=>t.pictures.length),questions:ids('out').length,middle:rows[0].some(t=>t.cast)};
  return {rows,left,share,total,used:total/room,fit:fitWords(fit)?fit:null};
 }
 // The messages for the server. smaller(blob, area) makes a picture smaller.
 async function compose(turns,turn,{tight=false,smaller}){
  const {rows,left,share,total,fit}=await plan(turns.slice(0,turns.indexOf(turn)+1),turn.model,turn.think,{whole:turn.whole,tight}),messages=[];
  for(const [i,all] of rows.entries()){
   const {bare,out}=left[i],end=all.at(-1);if(out)continue;
   const images=(await Promise.all(all.map(t=>t.shots?t.shots.map(({id,of,tag,area})=>({id,of,tag,area:Math.max(16,Math.round(area*share))})):bare?[]:Promise.all(t.pictures.map(async b=>{
    const id=named(b),area=share<.97?await blobTokens(b,turn.model)*share:0;
    return id?{id,of:'shared',tag:'',area:area?Math.max(16,Math.round(area*17/16)):1e6}:bytes(area?await smaller(b,area):b);
   }))))).flat();
   const words=await Promise.all(all.map(noctqRecord.wordsOf)); // A diagnosis brings how its pictures came about, which is not kept with it.
   messages.push({role:'user',content:all.flatMap((t,n)=>[words[n],bare&&t.pictures.length?toldOf(t.pictures.length,t.told):'']).filter(Boolean).join('\n\n'),...(images.length?{images}:{})});
   if(end!==turn)messages.push({role:'assistant',content:end.answer});
  }
  return {messages,fit,total};
 }
 return {of,free,learn,plan,compose,shotTokens,sizeOf};
})();
