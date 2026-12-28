/* The sparkle beside the text of a style. A model puts the text into the common form, see app/noctq_style_form.py. The new text goes into the
   field, and the old one stays one press away. Nothing is saved here: the window says so itself, and its own button saves. */
const noctqForm=(()=>{
 'use strict';
 // The empty field shows the form, so nobody has to read about it.
 const EMPTY='媒材。線條，上色和陰影，明暗，色調，質感，背景。\n例如：透明水彩畫。邊緣柔軟，顏料暈開，顏色淡，粗紋紙，背景留白。\n人物、衣服和地點寫在提示詞。每次想換的寫成 [髮色]。';
 const TRAINED='有 LoRA，一句就夠。例如：日系 2.5D 厚塗插畫。',SPARKLE='重新編排成公版',DONE='已重新編排。',LIST='、';
 const TWICE=500,FREE=10000; // ms. The second half of a double press does not stop it, and so long the card may still be busy with what was stopped.
 // whose: which text the field shows, because a LoRA may have one of its own. used: the LoRA in use. trained: what that file was trained with. values, refill: the filled gaps. put: writes into the field.
 function wire({dialog,source,whose,used,trained,pictures,values,refill,put}){
  const button=el('formGo'),box=el('formBox'),choice=el('formChoice'),say=el('formSay'),notes=el('formNotes'),middle=choice.lastElementChild;
  // The versions of each text: {on, given, texts:{new, old, 1, 2, …}, apart, open, missing, added, lost, fresh}. on: which of them the field holds. given: what the model wrote.
  // 1, 2, …: a new version that somebody changed by hand before it was written again. A higher number is newer.
  let pairs=new Map(),running=null,stopped=-FREE,said='',failed=false;
  let kept={}; // A gap that only one version has keeps what was filled in.
  const both=()=>pairs.get(whose()),bare=x=>x.replace(/[。.，,、\s]+$/,''),line=(id,text)=>{el(id).textContent=text;el(id).hidden=!text;};
  const earlier=now=>Object.keys(now?.texts??{}).filter(Number).sort((a,b)=>b-a);
  function versions(now){
   const want=earlier(now),there=[...choice.querySelectorAll('.earlier')];
   if(there.map(x=>x.dataset.on).join()!==want.join()){
    for(const x of there)x.remove();
    want.forEach((on,n)=>{const label=middle.cloneNode(true);label.className='earlier';label.dataset.on=label.querySelector('input').value=on;label.querySelector('span').textContent=n?'前 '+(n+1)+' 版':'上一版';middle.before(label);});
   }
   choice.hidden=!now;for(const x of choice.querySelectorAll('input'))x.checked=now?.on===x.value;
  }
  // What stands in the field again needs no word.
  const absent=(now,key)=>now?.on==='new'?now[key].filter(x=>!source.value.includes(bare(x))):[],present=(now,key)=>now?.on==='new'?now[key].filter(x=>source.value.includes(x)):[];
  function draw(){
   const now=both(),empty=!source.value.trim(),word=running?'停止':empty?'先寫幾個字':SPARKLE;
   button.disabled=empty&&!running;button.title=word;button.setAttribute('aria-label',!running&&empty?SPARKLE+'，先寫幾個字':word);button.classList.toggle('works',!!running);
   source.placeholder=used()?TRAINED:EMPTY;versions(now);
   const gone=absent(now,'missing'),more=present(now,'added'),apart=absent(now,'apart'),lost=absent(now,'lost'),fresh=present(now,'fresh');
   line('formMissing',[gone.length?'新版少了：'+gone.join(LIST)+'。按「'+(earlier(now).length&&gone.some(x=>!now.texts.old.includes(x))?'上一版':'原文')+'」可以拿回來。':'',more.length?'原文沒有這個空格：'+more.join(LIST)+'。':''].filter(Boolean).join(''));
   el('formApart').hidden=!apart.length;el('formApartWords').textContent=apart.length?'這些像是畫面內容，已拿出來：'+apart.join(LIST):'';
   el('formLost').hidden=!lost.length;el('formLostWords').textContent=lost.length?'新版沒有的字：'+lost.join(LIST):'';
   line('formFresh',fresh.length?'原文沒有的字：'+fresh.join(LIST):'');
   line('formOpen',now?.on==='new'&&now.open.length?'沒提到：'+now.open.join(LIST)+'（可以不寫）':'');
   notes.hidden=![...notes.children].some(x=>!x.hidden);
   const below=!!(apart.length||lost.length||fresh.length),words=said===DONE&&now&&!running&&below?'有些字不同，列在下面':said;
   if(say.textContent!==words)say.textContent=words;say.hidden=!words;say.className=failed?'error':words===DONE&&now&&!running?'visually-hidden':'quiet'; // The switch shows it, and a screen reader hears it.
   box.hidden=!said&&!now;
  }
  function write(text){for(const [key,value] of Object.entries(values()))if(value)kept[key]=value;else delete kept[key];put(text);refill(kept);draw();} // An emptied field stays empty.
  function turn(on){const now=both();if(!now||now.on===on)return;now.on=on;write(now.texts[on]);}
  // The field changed: somebody typed, or the window shows another file.
  function sync(){
   const now=both();if(now)now.texts[now.on]=source.value;
   if(!running){said=now?DONE:'';failed=false;}
   if(running&&running.whose!==whose())halt('');else if(running&&running.used!==used())halt('LoRA 換了，已停止。');
   draw();
  }
  function clear(){pairs=new Map();kept={};if(!running){said='';failed=false;}draw();}
  function halt(words){const was=running;running=null;stopped=performance.now();said=words;failed=false;was.stop.abort();}
  function end(){if(running)halt('');clear();}
  // The window closes and opens again: every version is still there.
  const keep=()=>pairs.size?{pairs,kept}:null;
  function bring(was){if(!was)return;({pairs,kept}=was);sync();}
  function tell(text,wrong=false){said=text;failed=wrong;draw();}
  const busy=()=>occupied()||data.analyzing||sending||reading||assisting||candidates,ending=()=>performance.now()-stopped<FREE;
  async function go(){
   if(running){if(performance.now()-running.begun>TWICE){halt('已停止，原文沒有變。');draw();}return;}
   const text=source.value;if(!text.trim())return;
   if(busy()&&!ending())return tell('請等目前任務結束後再編排。');
   const mine=running={stop:new AbortController(),begun:performance.now(),whose:whose(),used:used()},lease=hardware?.lease,there=lease?.mine&&lease.state==='warm'&&lease.kept==='vision';
   const told=telling(text=>{if(running===mine)tell(text);},slowHelper()&&!there?'正在載入模型，接著重新編排…':'正在重新編排…');
   try{
    let reply;
    for(;;){ // What was stopped a moment ago still gives the card back.
     if(ending()){await poll();if(running!==mine)return;}
     if(!busy()||!ending()){
      const asked=fetch('/api/style-form',{method:'POST',signal:AbortSignal.any([mine.stop.signal,patience(185000)]),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},
       body:JSON.stringify(withHelper({text,...(used()?{lora:true,trained:trained()}:{}),...(pictures()?{pictures:true}:{})}))});
      void poll();reply=await asked;if(reply.status!==409||!ending())break;
     }
     await new Promise(done=>setTimeout(done,200));if(running!==mine)return;
    }
    const got=await reply.json();
    if(running!==mine)return;
    if(!reply.ok)throw Error(got.error||'請再試一次。');
    running=null;
    if(source.value!==text)return tell('內容已變更，沒有套用。');
    if(got.same&&!got.missing.length)return tell('已經是公版的寫法。');
    // Written again from a new version, the old one is still what the person wrote first.
    const was=both(),first=was&&was.on!=='old'?was:null,joined=key=>[...new Set([...(first?.[key]??[]),...got[key]])],texts={...was?.texts,new:got.text,old:was?.texts.old??text};
    if(was&&was.texts.new!==was.given)texts[Number(earlier(was)[0]??0)+1]=was.texts.new;
    pairs.set(whose(),{on:'',given:got.text,texts,apart:joined('apart'),open:got.open,missing:joined('missing'),added:joined('added'),lost:joined('lost'),fresh:joined('fresh')});
    said=DONE;failed=false;turn('new');
   }catch(e){if(running===mine){running=null;tell('沒有編排好，原文沒有變。'+reason(e,'請再試一次。'),true);}}
   finally{told();draw();void poll();}
  }
  function back(key){
   const words=absent(both(),key).map(bare).join('，')+'。';write(source.value.trimEnd()+'\n'+words);
   const long=source.value.length>source.maxLength;tell('已放回最後一行。'+(long?'現在 '+source.value.length.toLocaleString()+' 字，超過 '+source.maxLength.toLocaleString()+' 字就不能套用，請縮短。':''),long);
  }
  button.addEventListener('mousedown',e=>e.preventDefault()); // The keyboard of a phone stays as it is, open or closed.
  button.onclick=()=>void go();
  choice.onchange=e=>turn(e.target.value);
  el('formBack').onclick=()=>back('apart');el('formLostBack').onclick=()=>back('lost');
  draw();return {sync,clear,end,keep,bring,forget(){kept={};}};
 }
 return {wire};
})();
