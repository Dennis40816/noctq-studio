'use strict';
/* What the phone and the computer share: sentences that were not sent yet, conversations, and the pictures of both. The other half is app/noctq_shared.py.
   Every tab keeps its own in this browser first, and the workbench gets a copy. Without the workbench, or with an older one, the page goes on as it did before.
   A box that somebody types in is never touched. One that nobody types in follows.
   This file is read before board.js, which uses it from its first line on. What it needs from there, it uses later. */
// BEGIN PURE
// null and a field that is not there are the same: the workbench brings back the one, and a page may leave out the other.
function sameValue(a,b){
 a??=null;b??=null;if(a===b)return true;
 if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
 return [...new Set([...Object.keys(a),...Object.keys(b)])].every(k=>sameValue(a[k],b[k]));
}
// What the person changed since the box was looked at last (seen) goes into what is stored (there). Everything else stays as it came, also what this page does not know or could not show.
function mergedBody(there,seen,now){
 if(!there||!seen)return {...there,...now,settings:{...there?.settings,...now.settings}};
 const into=(old,was={},is={})=>{
  const out={...old};
  for(const k of new Set([...Object.keys(was),...Object.keys(is)]))if(k!=='settings'&&!sameValue(was[k],is[k])){if(is[k]===undefined)delete out[k];else out[k]=is[k];}
  return out;
 };
 return {...into(there,seen,now),settings:into(there.settings,seen.settings,now.settings)};
}
// Where the cursor stands after the words around it were changed: still between the same letters, or still at the end.
function caretAfter(old,now,at){
 if(at===old.length)return now.length;
 let front=0,back=0;const least=Math.min(old.length,now.length);
 while(front<least&&old[front]===now[front])front++;
 while(back<least-front&&old[old.length-1-back]===now[now.length-1-back])back++;
 return at<=front?at:at>=old.length-back?now.length-(old.length-at):Math.min(now.length-back,at);
}
// Where a sentence of this list differs from the others that begin like it. Somebody goes on writing at its end, and there it would be cut off. So it begins shortly before the first other letter.
function tellApart(text,others,room=40){
 let same=0;for(const x of others)if(x!==text){let i=0;while(i<text.length&&text[i]===x[i])i++;same=Math.max(same,i);}
 let from=same-(same===text.length?room:12);if(same<=room||from<=0)return text;
 if(/[\udc00-\udfff]/.test(text[from]))from--;return '…'+text.slice(from);
}
// One box and the sentence in it, as the workbench knows it. held: {id, key, was, n, body, dirty, again, aside, heard}. was: the state that the words were made from. n: the number of the newest change.
// dirty: the workbench does not have them yet. again: it seems to have lost them, or has an older copy. sending: the job that will end them, {id, n, words}.
// aside: the row for these words when somebody else has written too. It is a new name for every sentence, and stays the same until the workbench has answered. heard: the newest number of each writer that these words go back to.
const newBox=writer=>({writer,held:null,sending:null});
const asideOf=b=>b.held.id+'.'+b.writer+'.'+b.held.n;
function boxWrite(b,key,body,n,id){
 if(!b.held&&!body)return;
 b.held={was:0,...(b.held??{id}),key,body:body??null,n,dirty:true,again:false};b.held.aside??=asideOf(b);
}
const tailOf=h=>({...(h.aside?{aside:h.aside}:{}),...(h.heard?{seen:h.heard}:{})});
function boxRow(b){
 const h=b.held;if(!h||!h.dirty&&!h.again)return null;h.aside??=asideOf(b);
 return {id:h.id,kind:'draft',key:h.key,n:h.n,was:h.was,...(h.body?{body:h.body}:{how:'cleared'}),...(h.again?{again:true}:{}),...tailOf(h)};
}
// The workbench has answered a write. Returns {both, now}. both: somebody else wrote as well, and both sentences stay. now: something else stands there, which the box has to show.
function boxTold(b,answer){
 const h=b.held,now=answer.now;if(!h||h.id!==answer.id)return null;
 const beside=answer.at!==answer.id,both=beside&&!!h.body;
 if(!now||now.last===b.writer){h.id=answer.at;if(beside)if(h.n===answer.n)delete h.aside;else h.aside=asideOf(b);} // The name stays as long as the row does, so a request that comes late finds the same place.
 if(!now){h.was=answer.rev;h.heard={...(beside?{}:h.heard),[b.writer]:answer.n};}
 if(h.n!==answer.n)return {both}; // Somebody has typed on, and that goes next.
 h.dirty=h.again=false;if(!now&&!h.body)b.held=null;
 return {both,now};
}
// What others wrote. Returns the row that this box should show now, or null. moved: the workbench has another table, whose numbers are new. known: this page has asked before, so what comes now is news.
function boxNews(b,out,{fresh=false,known=false,moved=false,n=()=>1}){
 const h=b.held,row=h&&out.drafts.find(r=>r.id===h.id);
 if(h&&moved){h.was=0;if(!h.dirty&&h.body){if(b.sending)b.sending.lost=true;else{h.again=true;h.n=n();}return null;}} // It may be an older copy, so what it says is no news. It hears what was here, and says what became of it.
 if(h&&!h.dirty&&out.since===0&&!row){if(b.sending)b.sending.lost=true;else{h.again=true;h.n||=n();}return null;} // It is over, or it was lost. The answer to the next write says which.
 if(h)return !h.dirty&&row&&row.rev>h.was?row:null;
 return fresh||known?out.drafts.findLast(r=>r.body)??null:null;
}
// The box shows this row from now on.
function boxTake(b,row){b.held=row.body?{id:row.id,key:row.key,was:row.rev,n:b.held?.id===row.id?b.held.n:0,body:row.body,dirty:false,again:false,heard:row.heard}:null;}
// The button was pressed. The job ends the sentence itself, see insert() in noctq_board.py. Its number is higher than the one of the words.
function boxSend(b,n){b.sending={id:b.held.id,n,words:b.held.n};return {id:b.held.id,n,was:b.held.was,...tailOf(b.held)};}
// ok: the job is stored. newer: somebody has typed on since then, so the box keeps its words.
function boxSent(b,ok,newer=false){
 const s=b.sending,h=b.held;b.sending=null;if(!s||!h||h.id!==s.id)return;
 if(ok&&!newer&&h.n===s.words)b.held=null;else if(!ok&&s.lost&&!h.dirty){h.again=true;}
}
// How somebody calls the device that wrote. mine: the kind of the one that is looked at.
const deviceName=(device,mine)=>device===mine?'另一台':{phone:'手機',computer:'電腦'}[device]??'另一台';
// The ending that belongs to the first bytes, as in ending() of noctq_shared.py. The name that a phone gives a photo is often wrong.
function endingOf(b){
 const is=(at,...all)=>all.every((v,i)=>b[at+i]===v);
 return is(0,0x89,0x50,0x4e,0x47)?'.png':is(0,0xff,0xd8,0xff)?'.jpg':is(0,0x52,0x49,0x46,0x46)&&is(8,0x57,0x45,0x42,0x50)?'.webp':'';
}
// END PURE

const noctqShared=(()=>{
 const HEADER='X-NoctQ-Shared',HEAD={'Content-Type':'application/json','X-NoctQ-Board':'1'},RECORD='noctq.draft.',LOCK='noctq.writer.',STORED='shared:',SOON=600,LONGEST=2000,EMPTY=3000,TOUCHED=3000,HALF=4000; // HALF: a word that an input method is still putting together.
 const read=(from,key)=>{try{return JSON.parse(from.getItem(key))}catch{return null}},write=(to,key,value)=>{try{to.setItem(key,JSON.stringify(value));return true;}catch{return false;}};
 const device=()=>matchMedia('(hover:none) and (pointer:coarse)').matches?'phone':'computer',by=row=>deviceName(row?.device,device());
 const boxes=[],parts=[]; // parts: what else has rows for the workbench, see talk.js.
 let writer='',store='',rev=0,heard='',on=false,first=true,busy=null,timer=0,last=0,left=[],lacks=new Set(),failed=0,pause=0,offline=0,full='',unstored=false,state=null,booted=false,hurry=false;
 const next=()=>last=Math.max(Date.now(),last+1),behind=()=>heard!==store+'-'+rev;

 // ---------- pictures ----------
 // A picture is called by the SHA-256 of its bytes, with the ending that these bytes say. named: the ones that have their name already. files: their bytes, as long as the page is there.
 const pictures=(()=>{
  const named=new WeakMap(),files=new Map(),saved=new Set(),waits=new Map(),holders=[];
  const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
  function name(blob){ // A promise, and the name itself once it is known.
   if(!named.has(blob))named.set(blob,(async()=>{
    const bytes=await blob.arrayBuffer(),is=hex(await crypto.subtle.digest('SHA-256',bytes))+endingOf(new Uint8Array(bytes,0,Math.min(12,bytes.byteLength)));
    know(blob,is);return is;
   })());
   return named.get(blob);
  }
  function know(blob,is){named.set(blob,is);files.set(is,blob);}
  // The name when it is known, else undefined. Then every box looks once more when it is.
  function now(blob){const is=name(blob);if(is===null||typeof is==='string')return is;void is.then(touched,()=>{named.set(blob,null);touched();});return undefined;} // null: the file cannot be read any more.
  // In this browser it outlives a reload, also without a connection.
  function keep(is){const blob=files.get(is);if(!blob||saved.has(is))return;saved.add(is);void lookPictures.put(STORED+is,[blob]).catch(()=>saved.delete(is));}
  async function have(is){
   if(files.has(is))return files.get(is);
   const kept=(await lookPictures.read(STORED+is).catch(()=>[]))[0];if(kept){saved.add(is);know(kept,is);return kept;}
   for(const find of holders){const blob=await find(is).catch(()=>null);if(blob){know(blob,is);return blob;}}
   return null;
  }
  async function fetched(is){
   if(!on||lacks.has(is))return null;
   try{const r=await fetch('/api/shared/picture/'+is);if(!r.ok)return null;const blob=await r.blob();know(blob,is);return blob;}catch{return null;}
  }
  // The bytes, as soon as they can be had. A photo that is still on the other device comes later.
  function bring(is){
   let wait=waits.get(is);
   if(!wait){wait={};wait.done=new Promise(ok=>{wait.ok=ok;});waits.set(is,wait);void look(is,wait);}
   return wait.done;
  }
  async function look(is,wait){if(wait.busy)return;wait.busy=true;const blob=await have(is)??await fetched(is);wait.busy=false;if(blob&&waits.get(is)===wait){waits.delete(is);wait.ok(blob);}}
  const again=()=>{for(const [is,wait] of waits)if(!lacks.has(is))void look(is,wait);};
  // Every picture that something open names and the workbench does not have. Whoever has it sends it. Beside the words, so a slow photo never holds them back.
  let sending=false;const tried=new Map();
  async function send(){
   if(sending||!on)return;sending=true;
   try{
    for(const is of [...lacks]){
     if(tried.get(is)>Date.now())continue;tried.set(is,Date.now()+4000);
     const blob=await have(is);if(!blob||!lacks.has(is))continue;
     await alone('noctq.shared.picture.'+is,async()=>{
      const r=await fetch('/api/shared/picture',{method:'POST',headers:{'X-NoctQ-Board':'1'},body:blob}),out=await r.json().catch(()=>({}));
      if(r.ok){lacks.delete(is);tried.delete(is);if(full){full='';tell();}}else if(out.full){full=out.error;tried.set(is,Date.now()+60000);tell();}
     });
    }
   }catch{/* The next look that is answered tries again. */}finally{sending=false;tell();}
  }
  // At the start: what no draft names any more goes away here. What the workbench still waits for stays.
  async function tidy(){
   const all=await lookPictures.keys().catch(()=>[]),records=Object.keys(localStorage).filter(k=>k.startsWith(RECORD)).map(k=>localStorage.getItem(k)).join();
   for(const key of all)if(typeof key==='string'&&key.startsWith(STORED)){const is=key.slice(STORED.length);if(!lacks.has(is)&&!records.includes(is)&&!saved.has(is))await lookPictures.put(key,[]).catch(()=>{});}
  }
  const settled=blobs=>Promise.all(blobs.filter(Boolean).map(name)).catch(()=>{});
  return {name,now,know,keep,bring,again,send,tidy,holders,settled,stored:is=>saved.has(is)||on&&!lacks.has(is)&&!first,here:is=>on&&!first&&!lacks.has(is)};
 })();
 const alone=(name,job)=>navigator.locks?navigator.locks.request(name,{ifAvailable:true},lock=>lock&&job()):job();

 // ---------- one box ----------
 // what: {name, mine(key), read(), put(row, before, asked), clear(row), calm(), line}. read() gives {key, body}, null when nothing in the box is a sentence, or undefined while a picture has no name yet.
 // Two boxes may have the same line, and one of them is seen: shown(). enter() goes to the page of the other one, and entered() shows what was put there.
 // before: what stood in the box, {key, body}, or null when it was empty. asked: he took this sentence himself. add(body, now): the first words that go out may take more along. over(): he emptied the box.
 function addBox(what){
  const b=newBox(''),others=new Map(); // Every open sentence of this kind, by its id.
  let seen=null,looking=true,quiet=false,ready=false,changed=0,since=0,emptied=0,offer=null,waited=0,mirror=false,anew=false,told=new Set();
  const own={what,b,others};
  // Whatever may have changed something calls this. It looks at the box itself, so a call too many does no harm.
  // looking: nobody has touched the page since the box followed. What the page changes by itself then is not sent, or two pages would write for one person.
  function note(){
   if(!ready||quiet||b.sending)return;
   const now=what.read();if(now===undefined)return;
   if(looking||mirror){seen=now;return;}
   if(sameValue(now,seen))return;
   const h=b.held,was=seen;seen=now;if(!now&&!h?.body)return;
   const body=now&&mergedBody(h?.body,h?.body&&!anew?was?.body:null,now.body),key=(now??h).key;if(body)what.add?.(body,now.body);else what.over?.();
   anew=false;write_(key,body);
  }
  // The page shows the other box now, or this one again. Nobody wrote anything by that. anew: what is chosen for every picture may be another one since then, and goes along with the next word.
  own.turned=()=>{const now=what.read();if(now===undefined)return;seen=now;anew=!!what.shown?.();};
  own.moved=(held,was)=>{b.held=held;seen=was;anew=!!held;offer=null;if(held){others.delete(held.id);ready&&persist();}};own.seen=()=>seen;
  function write_(key,body){
   boxWrite(b,key,body,next(),crypto.randomUUID());offer=null;changed=Date.now();if(!body)others.delete(b.held?.id);since||=changed;emptied=body?0:changed;
   if(body)for(const is of namesIn(body))pictures.keep(is);
   persist();plan(own.due());
  }
  // How long the words may wait: a moment after the last letter, and not much longer while he goes on. A slow answer changes nothing about that.
  own.due=()=>{
   const h=b.held,at=Date.now();if(!ready||b.sending||!h||!h.dirty&&!h.again)return Infinity;
   return Math.max(0,h.again?0:!h.body?emptied&&emptied+EMPTY-at:(what.composing?.()?changed+HALF:Math.min(changed+SOON,(since||changed)+LONGEST))-at);
  };
  own.goes=()=>{since=0;};
  own.note=note;
  let handled=0; // When somebody last did something in this box.
  own.touch=node=>{if(what.within(node))handled=Date.now();if(looking){note();looking=mirror=false;}}; // A hand: from now on a change is meant.
  // now: also what may still be typed on.
  own.rows=now=>{
   if(!ready||b.sending||!b.held||!now&&own.due()>0)return [];
   const row=boxRow(b);return row?[row]:[];
  };
  own.answered=(answer,all)=>{
   const h=b.held,out=boxTold(b,answer);if(!out)return false;
   if(out.both){
    const end=all.drafts.find(r=>r.id===answer.id&&r.how);
    if(end)toast('這句'+(end.how==='sent'?'已經從'+by(end)+'送出了':'在'+by(end)+'上清掉了')+'。你在這裡改過的字還留著。');else apart(b.held.id);
   }
   if(out.now){if(sameValue(out.now.body,h.body)&&out.now.key===h.key)boxTake(b,out.now);else offer=out.now;}
   return true;
  };
  own.news=(out,about)=>{
   const mine=out.drafts.filter(r=>r.id===b.held?.id||what.mine(r.key)&&!boxes.some(x=>x!==own&&x.b.held?.id===r.id));
   // It may be an older copy of the history. What this page knows of the other sentences goes there too, and nothing happens when it is there already.
   if(about.moved)for(const r of others.values())if(r.id!==b.held?.id&&!left.some(x=>x.id===r.id)&&!mine.some(x=>x.id===r.id&&sameValue(x.body,r.body)))left.push({...boxRow({writer,held:{...r,was:0,n:next(),again:true}}),writer,device:device(),store:''});
   if(out.since===0)others.clear();for(const r of out.drafts)if(!what.mine(r.key))others.delete(r.id); // It goes on as a sentence of another kind.
   for(const r of mine){
    if(r.body)others.set(r.id,r);else others.delete(r.id);if(!r.body||r.last!==writer)what.gone?.(r.id);
    if(r.body&&b.held&&r.id.startsWith(b.held.id+'.'))apart(b.held.id);
   }
   const free=!b.held&&isEmpty(),row=boxNews(b,{...out,drafts:b.held?mine:mine.filter(r=>(what.fits?.(r)??true)&&!left.some(x=>x.id===r.id))},{...about,n:next});
   if(row&&(b.held||free))offer=row;
   if(mirror&&!b.held){if(about.fresh&&!row){mirror=false;put(null);}else if(row)offer=row;}
   settle();
  };
  const isEmpty=()=>mirror||(what.read()??null)===null;
  // Shows what others wrote, as soon as nobody is busy here. force: he asked for it.
  function settle(force=false){
   if(!offer||b.sending)return;
   const h=b.held;if(h?h.id!==offer.id||h.dirty||offer.rev<=h.was:!offer.body||!isEmpty()){offer=null;waited=0;tell();return;}
   if(!force&&!mirror&&(!what.calm()||Date.now()-handled<TOUCHED)){waited||=Date.now();setTimeout(settle,400);tell();return;}
   const row=offer;offer=null;waited=0;
   const other=row.body&&!what.mine(row.key)&&boxes.find(x=>x!==own&&x.what.mine(row.key));
   if(other){b.held=null;put(null);other.offered(row);}else put(row);
  }
  own.offered=row=>{others.set(row.id,row);if(ready&&!b.held&&isEmpty())offer=row;settle();tell();};
  own.settle=settle;
  // The box looks at something else now. A sentence that waits for just this comes into it, when it is empty.
  own.fit=()=>{if(!ready||b.held||offer||!isEmpty())return;offer=own.list().find(what.fits)??null;settle(true);};
  function put(row,asked=false,before=b.held?{key:b.held.key,body:b.held.body}:mirror?{}:null){
   if(row)boxTake(b,row);
   mirror=false;looking=true;quiet=true;
   try{if(row?.body)what.put(row,before,asked);else what.clear(row);}finally{quiet=false;}
   seen=what.read()??null;for(const is of namesIn(row?.body))pictures.bring(is).then(()=>pictures.keep(is));
   persist();tell();
   if(row&&!row.body&&before?.body)over(row,before);
  }
  function over(row,before){
   if(row.how==='sent'&&row.last===writer){what.sent?.(row);toast('剛才那句已經送出了。');return;}
   if(row.how==='sent')toast(called(before.body)+'已經從'+by(row)+'送出了。');else toast(called(before.body)+'在'+by(row)+'上清掉了。',()=>own.bring(before));
  }
  // Two devices wrote at the same time. It is said once, and the line in the box goes on saying that there is another one.
  function apart(id){
   if(told.has(id))return;told.add(id);
   setTimeout(()=>{
    const all=own.list();if(!all.length)return;
    showNotice((by(all[0])==='另一台'?'兩台':'手機和電腦')+'寫的不一樣，兩句都留著。','看另一句',()=>{const [one,...more]=own.list();if(more.length)openList(own);else if(one)own.swap(one);});
   });
  }
  // Puts a sentence into the box as if he had written it. It is a new one.
  own.bring=({key,body})=>named(()=>{const far=enter(),before=own.aside();put({id:crypto.randomUUID(),key,rev:0,body},true,before);b.held=null;looking=false;write_(key,body);if(far)what.entered();void sync(true);});
  const enter=()=>{const far=what.shown&&!what.shown();if(far)what.enter();return far;};
  // A picture that was just added has no name for a moment. What stands in the box cannot be put away before.
  const named=job=>{if(what.read()===undefined)setTimeout(named,50,job);else job();};
  // The box makes room. What stands in it stays open, on the workbench and in the list.
  own.aside=()=>{
   b.sending=null; // A job that is on its way ends the words that it took. What was written since then has a higher number, so it stays open.
   note();const h=b.held;b.held=null;if(!h?.body)return null;
   if(h.dirty||h.again)left.push({...boxRow({writer,held:h}),writer,device:device(),store});
   others.set(h.id,{id:h.id,key:h.key,rev:h.was,body:h.body,device:device(),changed:new Date().toISOString(),last:writer,heard:h.heard,aside:h.aside});return h;
  };
  own.swap=row=>named(()=>{
   what.gone?.(row.id);const far=enter(),before=own.aside(),id=before?.id,x=ownOf(row.id),now={...(others.get(row.id)??row),...(x?{body:x.body}:{})};put(now,true,before);const back=id&&others.get(id);
   // It is his own, and still on its way: it goes on where it was.
   goesOn(x);if(far)what.entered();
   toast(back?'已換成另一句。':'已放進輸入框。',back&&(()=>own.swap(back)));void sync();
  });
  const ownOf=id=>left.find(x=>x.id===id&&x.writer===writer&&x.body);
  function goesOn(x){if(!x)return;left=left.filter(y=>y!==x);others.delete(x.id);Object.assign(b.held,{was:x.was,n:x.n,dirty:!x.again,again:!!x.again,aside:x.aside,heard:x.seen});persist();}
  // The page has put it into the box again by itself. When it is over by now, its words begin a new one.
  own.resume=id=>{const x=ownOf(id),row=others.get(id);b.held=null;seen=null;looking=false;if(row){boxTake(b,{...row,...(x?{body:x.body}:{})});seen={key:b.held.key,body:b.held.body};goesOn(x);persist();}note();tell();};
  // Returns what brings it back.
  own.drop=row=>{
   const end=body=>{const n=next();left=left.filter(x=>x.id!==row.id);left.push({id:row.id,kind:'draft',key:row.key,n,was:row.rev,writer,device:device(),store,aside:row.aside??row.id+'.'+writer+'.'+n,...(row.heard?{seen:row.heard}:{}),...(body?{body}:{how:'cleared'})});persist();void sync(true);tell();};
   what.gone?.(row.id);others.delete(row.id);end();return ()=>{others.set(row.id,row);end(row.body);};
  };
  // Another sentence is waiting, apart from the one in the box.
  own.list=()=>[...others.values()].filter(r=>!boxes.some(x=>x.b.held?.id===r.id)&&r.id!==offer?.id&&!left.some(x=>x.id===r.id&&!x.body)).sort((a,b)=>a.changed<b.changed?1:-1);
  // The button was pressed. Returns the field for the job, or null when there is nothing to end.
  own.leave=()=>{note();const now=what.read();if(ready&&now&&!b.held?.body)write_(now.key,now.body);if(!ready||!b.held?.body)return null;const end=boxSend(b,next());persist();return {...end,writer,device:device(),...(store?{store}:{})};};
  // Its answer is here. Call it when the box looks as it shall from now on.
  own.left=(ok,newer=false)=>{
   const {words,id}=b.sending??{};boxSent(b,ok,newer);if(id&&!b.held)others.delete(id); // The news of its end may come a moment later.
   if(ok&&!newer)seen=what.read()??null;else note();
   if(ok&&newer&&b.held?.body&&b.held.n===words)write_(b.held.key,b.held.body); // The job has ended the row. What stands in the box opens it again.
   persist();settle();tell();void sync();
  };
  // A question ends its words in the request that brings the question.
  own.asked=()=>{note();const h=b.held;b.held=null;seen=null;others.delete(h?.id);if(h?.body)left.push({id:h.id,kind:'draft',key:h.key,n:next(),was:h.was,how:'sent',...tailOf(h),writer,device:device(),store});persist();};
  // same: the box shows what this record had. alive: it shows what another tab has.
  own.boot=(held,{same,alive})=>{
   b.writer=writer;b.held=held??null;mirror=alive;ready=true;quiet=true;
   try{if(!same&&!alive){if(held?.body)what.put(held,{});else what.clear(null);}else if(held?.body)what.restore(held);}finally{quiet=false;}
   // A picture may have no name yet. What he does until then is compared with the draft as it was.
   seen=held?.body?{key:held.key,body:held.body}:null;if(what.read()===undefined)named(compare);else compare();
   function compare(){seen=what.read()??null;if(!same||sameValue(what.words(b.held?.body),what.words(seen?.body)))return;looking=false;const {held}=b;seen=held?.body?{key:held.key,body:{...seen?.body,...what.words(held.body)}}:null;note();looking=true;} // The older version wrote last, or the page went before it could tell.
  };
  own.mirrors=()=>mirror;
  own.isOffer=id=>offer?.id===id;
  own.unsent=()=>!!b.held&&(b.held.dirty||b.held.again);
  own.waits=()=>offer&&waited&&Date.now()-waited>TOUCHED?offer:null;own.held=()=>b.held;own.ready=()=>ready;
  boxes.push(own);return own;
 }
 // How a message calls a sentence. Another one may stand in the box by then.
 const called=body=>{const words=body?.prompt?.trim();return words?'「'+shorten(words,16)+'」':'這句';};
 const namesIn=body=>[...new Set(body?JSON.stringify(body).match(/[0-9a-f]{64}\.(?:png|jpg|webp)/g)??[]:[])];

 // ---------- what this tab keeps ----------
 // One record for every tab, under the name with which it writes. A tab that is loaded again goes on under its name, so words that are still on their way cannot become a second sentence.
 function persist(){
  if(!booted)return;
  const held=Object.fromEntries(boxes.map(({what,b})=>[what.name,b.held]));
  unstored=!write(localStorage,RECORD+writer,{changed:Date.now(),store,last,boxes:held,left,state,...(boxes.some(box=>box.mirrors())?{mirror:true}:{})});
 }
 // What board.js stores for itself, and for the version before. The older one drops the name, so this page sees that it wrote last.
 function keep(now){state=now;persist();return {...now,writer:writer||saved?.writer};}
 let saved=null;
 const mine=read(sessionStorage,'noctq.writer');
 // What the page begins with: what this tab had, else what was written last in this browser.
 function begin(kept){saved=kept;const own=mine&&kept.writer&&read(localStorage,RECORD+mine)?.state;older=!own&&!kept.writer;return state=own||kept;}
 let older=false; // The version before wrote last. It kept no pictures.
 // A tab holds a lock with its name for as long as it is there. Right after a reload the page before may still have it.
 const take=(name,ms=0)=>new Promise(ok=>{
  if(!navigator.locks)return ok(true);
  const hold=lock=>{if(!lock)return ok(false);ok(true);return new Promise(()=>{});};
  navigator.locks.request(LOCK+name,ms?{signal:AbortSignal.timeout(ms)}:{ifAvailable:true},hold).catch(()=>ok(false));
 });
 async function boot(){
  const records=()=>Object.keys(localStorage).filter(k=>k.startsWith(RECORD)).map(k=>({name:k.slice(RECORD.length),...read(localStorage,k)})).sort((a,b)=>(b.changed??0)-(a.changed??0));
  let own=null;try{
   if(mine&&(await take(mine)||await take(mine,1500)))own=records().find(r=>r.name===mine)??{name:mine};
   else for(const r of records())if(await take(r.name)){own=r;break;}
  }catch{}
  const alive=!!saved?.writer&&(own?!!own.mirror:!!read(localStorage,RECORD+saved.writer)),same=!alive&&(!own||own.name===mine||own.name===saved?.writer||!saved?.writer); // alive: another tab has the words that this page shows.
  writer=own?.name??crypto.randomUUID();if(!own)await take(writer);write(sessionStorage,'noctq.writer',writer);
  store=own?.store??'';left=own?.left??[];last=own?.last??0;
  // What was closed before the workbench had it goes there as it is, under its old name. spare: the workbench had it. It only goes there again when the workbench is another one by now, see take_().
  for(const r of records())if(r.name!==writer&&await take(r.name)){
   for(const held of Object.values(r.boxes??{}))if(held?.dirty||held?.body)left.push({...boxRow({writer:r.name,held:{...held,again:!held.dirty}}),writer:r.name,device:device(),store:r.store,...(held.dirty?{}:{spare:true})});
   left.push(...r.left??[]);try{localStorage.removeItem(RECORD+r.name);}catch{}
  }
  booted=true;for(const box of boxes)box.boot(own?.boxes?.[box.what.name],box.what.stored?{same,alive}:{same:!own||own.name===mine,alive:false});
  persist();void sync();
 }
 let loaded=null;const ready=new Promise(ok=>{loaded=ok;});
 document.addEventListener('DOMContentLoaded',()=>void boot().catch(e=>console.error(e)).then(loaded),{once:true}); // After every file of the page.

 // ---------- to the workbench and back ----------
 const look=()=>{for(const box of boxes)box.note();};
 // Soon: whoever calls this is still changing something.
 let due=false;function touched(){if(due)return;due=true;queueMicrotask(()=>{due=false;look();});}
 let planned=0; // The first of several plans counts. After it, sync() looks when the next one is due.
 function plan(ms){
  const at=Date.now()+Math.max(0,ms);if(ms===Infinity||timer&&planned<=at)return;
  clearTimeout(timer);planned=at;timer=setTimeout(()=>{timer=0;if(pollingError)offline||=Date.now();else void sync();},at-Date.now());
 }
 // now: whatever is there goes at once.
 const collect=now=>[...left.filter(x=>!x.spare).map(({store:from,spare,...row})=>from&&from!==store?{...row,was:0}:row),...boxes.flatMap(box=>box.rows(now)),...parts.flatMap(part=>part.rows())];
 async function ask(rows,extra){
  const r=await (rows.length?fetch('/api/shared',{method:'POST',headers:HEAD,signal:AbortSignal.timeout(30000),body:JSON.stringify({...(store?{store}:{}),since:rev,writer,device:device(),rows}),...extra}):fetch('/api/shared?'+new URLSearchParams({since:rev,...(store?{store}:{})}),{cache:'no-store',signal:AbortSignal.timeout(15000)}));
  const out=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(Error(out.error||''),{status:r.status,full:out.full});return out;
 }
 // One request at a time. It goes on until everything is there and everything is known.
 function sync(now=false){
  hurry||=now;if(busy)return busy;if(!on)return Promise.resolve();
  busy=(async()=>{
   await ready;let rows=[];
   try{
    for(let n=0;n<200;n++){
     rows=collect(hurry);hurry=false;if(!rows.length&&!behind()&&!first)break;
     if(rows.length){for(const box of boxes)box.goes();persist();}
     take_(await ask(rows),rows);offline=0;pause=0;full='';
    }
   }catch(e){
    if(e.status===404){on=false;return;}
    if(e.status===400){for(const row of rows)refuse(row);console.warn('/api/shared: '+e.message);} // To send the same again does not help.
    else if(e.full){full=e.message;failed=Date.now()+60000;}else{offline||=Date.now();pause=Math.min(8000,(pause||400)*2);failed=Date.now()+pause;}
   }
  })().finally(()=>{busy=null;tell();if(on)plan(Math.max(failed-Date.now(),hurry?0:Math.min(...boxes.map(box=>box.due()))));});
  return busy;
 }
 // A row of the list left says who wrote it. The number of a box says nothing about it, so its answer never touches a box.
 const over=row=>{if(row.writer)left=left.filter(x=>x.id!==row.id||x.n!==row.n||x.writer!==row.writer);};
 function refuse(row){over(row);if(!row.writer)for(const {b} of boxes)if(b.held?.id===row.id&&b.held.n===row.n)b.held.dirty=b.held.again=false;for(const part of parts)part.refused?.(row);}
 function take_(out,rows){
  const moved=!!store&&out.store!==store,about={moved,known:!moved&&!first,fresh:first};
  for(const [i,row] of (out.rows??[]).entries()){
   over(rows[i]);if(rows[i].kind==='turn')for(const part of parts)part.answered(row,rows[i],out);else if(!rows[i].writer)for(const box of boxes)if(box.answered(row,out))break;
  }
  if(!moved&&out.rev<rev){persist();return;} // An answer that was overtaken.
  if(moved)for(const x of left)x.was=0;
  left=left.filter(x=>!x.spare||x.store!==out.store);for(const x of left)delete x.spare;
  store=out.store;rev=out.rev;heard=store+'-'+rev;lacks=new Set(out.lacks);first=false;
  for(const box of boxes)box.news(out,about);for(const part of parts)part.news(out,about);
  persist();if(about.fresh)void pictures.tidy();pictures.again();void pictures.send();tell();
 }
 // The header of a look at the jobs. The newest state that this page has heard of, so that a held look ends once for each piece of news, and not all the time while the page cannot catch up.
 const asks=()=>({[HEADER]:heard||'0'});
 // Every look that was answered comes here. Returns true when there is news.
 function answered(r){
  const now=r.headers.get(HEADER);if(!now)return false; // An older workbench. The page works as it did before.
  const news=now!==heard;on=true;heard=now;
  if(Date.now()>=failed&&(first||behind()||collect(false).length))void sync();
  if(lacks.size)void pictures.send();pictures.again();return news;
 }
 // Something was changed there by a request of its own. The page has the news when this ends, also when another look was on its way already.
 async function after(r){for(let n=0;n<2&&Number(r.headers.get(HEADER)?.split('-').at(-1))>rev;n++){answered(r);await sync();}}
 // For a tab in the background, which does not look by itself.
 async function again(){if(busy)await busy;heard='';await sync();}
 // The screen goes dark, or the tab goes away: the last words leave at once. Larger ones than the browser takes with it go the next time.
 function flush(){
  if(!booted)return;look();persist();if(!on)return;
  if(!document.hidden)return void sync(true);
  const rows=collect(true);if(!rows.length)return;
  if(JSON.stringify(rows).length<60000)void ask(rows,{keepalive:true}).then(out=>take_(out,rows),()=>{});
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();});addEventListener('pagehide',()=>{if(booted)look();persist();});
 for(const type of ['pointerdown','keydown','beforeinput','paste','drop','change'])document.addEventListener(type,e=>{if(e.isTrusted)for(const box of boxes)box.touch(e.target);},true);

 // ---------- what the page says about it ----------
 // The boxes that have the same line. Their sentences are in one list.
 const beside=box=>boxes.filter(x=>x.what.line===box.what.line),listOf=box=>beside(box).flatMap(x=>x.list()).sort((a,b)=>a.changed<b.changed?1:-1);
 // The words of one box go on in another one, as the same sentence.
 function move(from,to){if(!from.b.held||to.b.held||from.b.sending||to.b.sending)return;const {held}=from.b,seen=from.seen();from.moved(null,null);to.moved(held,seen);}
 // One line in each box. As long as everything is stored and there is nothing else, it says nothing.
 function wordsFor(box){
  const lost=box.what.lost?.()??null;if(!on)return lost??[''];const late=beside(box).some(x=>x.unsent());
  if(late&&unstored&&(offline||full))return ['這句還沒存下來，先不要關掉這一頁。'];
  if(full&&(late||lacks.size&&namesIn(box.held()?.body).some(is=>lacks.has(is))))return ['電腦的磁碟滿了，這句還沒存過去。字還在這個瀏覽器裡。'];
  if(late&&(offline&&Date.now()-offline>5000||pollingError&&beside(box).some(x=>x.unsent()&&Date.now()-(x.held().n||0)>5000)))return ['還沒存到電腦，連上後會自己存。'];
  const offer=box.waits();if(offer)return [by(offer)+(offer.body?'剛改過這句。':offer.how==='sent'?'已經送出這句。':'清掉了這句。'),'看新的',()=>box.settle(true)];
  if(lost)return lost;
  const more=listOf(box).filter(r=>!box.what.says?.(r.id)).length;return more?['還有 '+more+' 句沒送出','看',()=>openList(box)]:[''];
 }
 function tell(){
  for(const box of boxes){
   if(box.what.shown&&!box.what.shown())continue;const line=el(box.what.line),[text,label='',act=null]=box.ready()?wordsFor(box):[''],[say,b]=line.children;
   if(say.textContent!==text)say.textContent=text;if(b.textContent!==label)b.textContent=label;b.hidden=!act;b.onclick=act;line.hidden=!text;
  }
  if(listed)drawList();
 }
 setInterval(()=>{if(booted&&!document.hidden)tell();},1000);
 // Every sentence that waits, apart from the one in the box.
 let listed=null;const dropped=new Map(); // dropped: what was cleared here, {row, back}. It keeps its place, with the way back, until the list is closed.
 function openList(box){listed=box;drawn='';dropped.clear();el('draftsDialog').showModal();drawList();}
 let drawn='';
 function drawList(){
  const open=listOf(listed),of=row=>beside(listed).find(x=>x.what.mine(row.key))??listed,dialog=el('draftsDialog');for(const r of open)dropped.delete(r.id);
  const list=[...open,...[...dropped.values()].map(x=>x.row)].sort((a,b)=>a.changed<b.changed?1:-1),held=listed.held()?.body,key=JSON.stringify([list.map(r=>[r.id,r.rev,dropped.has(r.id)]),held?.prompt]);if(key===drawn)return;drawn=key;
  if(!list.length){dialog.close();return;}
  const titles=list.map(row=>listed.what.title(row));el('draftsNote').textContent=held&&list.every(row=>of(row)===listed)?'選一句，它會和輸入框裡的交換。':'選一句放進輸入框。';
  el('draftsList').replaceChildren(...list.map((row,i)=>{
   const li=document.createElement('li'),use=document.createElement('button'),words=document.createElement('b'),sub=document.createElement('small'),picture=listed.what.picture?.(row);
   use.type='button';use.className='draft-use';words.textContent=shorten(tellApart(titles[i],held?[...titles,listed.what.title({body:held})]:titles),160);
   const at=new Date(row.changed),today=at.toDateString()===new Date().toDateString();
   sub.textContent=({phone:'手機',computer:'電腦'}[row.device]??'另一台')+' · '+at.toLocaleString('zh-TW',{...(today?{}:{month:'numeric',day:'numeric'}),hour:'2-digit',minute:'2-digit',hour12:false});
   if(picture){const img=document.createElement('img');img.alt='';img.src=picture;img.onerror=()=>img.remove();use.append(img);}
   const text=document.createElement('span');text.append(words,sub);use.append(text);use.onclick=()=>{const box=of(row);dropped.clear();dialog.close();box.swap(row);};
   if(dropped.has(row.id)){li.className='dropped';use.disabled=true;sub.textContent='已清掉';li.append(use,btn('復原',()=>{const {back}=dropped.get(row.id);dropped.delete(row.id);back();},'text-action'));return li;}
   const drop=btn('×',()=>{const x={row};dropped.set(row.id,x);x.back=of(row).drop(row);},'icon');drop.title='清掉這句';drop.setAttribute('aria-label','清掉這句：'+shorten(words.textContent,40));
   li.append(use,drop);return li;
  }));
 }
 ready.then(()=>el('draftsDialog').addEventListener('close',()=>{
  const all=[...dropped.values()];listed=null;dropped.clear();if(el('draftsDialog').contains(el('toast')))document.body.append(el('toast'));
  if(all.length)toast(all.length>1?'已清掉 '+all.length+' 句。':'已清掉'+called(all[0].row.body)+'。',()=>{for(const x of all)x.back();});
 }));

 return {pictures,addBox,move,parts,begin,keep,touched,sync,flush,asks,answered,after,again,plan,next,by,openList,tell,older:()=>older,on:()=>on&&!first,ready,store:()=>store,writer:()=>writer};
})();
