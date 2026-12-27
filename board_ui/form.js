/* The sparkle beside the text of a style. A model puts the text into the common form, see app/noctq_style_form.py. The new text goes into the
   field, and the old one stays one press away. Nothing is saved here: the window says so itself, and its own button saves. */
const noctqForm=(()=>{
 'use strict';
 // The empty field shows the form, so nobody has to read about it.
 const EMPTY='媒材。線條，上色和陰影，明暗，色調，質感，背景。\n例如：透明水彩畫。邊緣柔軟，顏料暈開，顏色淡，粗紋紙，背景留白。\n人物、衣服和地點寫在提示詞。每次想換的寫成 [髮色]。';
 const TRAINED='有 LoRA，一句就夠。例如：日系 2.5D 厚塗插畫。',SPARKLE='重新編排成公版';
 // at: which style and which LoRA the field shows. trained: what the file in use was trained with. values, refill: the filled gaps. put: writes into the field.
 function wire({dialog,source,at,used,trained,pictures,values,refill,put}){
  const button=el('formGo'),box=el('formBox'),choice=el('formChoice'),say=el('formSay'),notes=el('formNotes'),apart=el('formApart'),back=el('formBack');
  let both=null,running=null,said='',failed=false; // both: {at,on,texts:{new,old},apart,open,missing,added,lost}. on: which of the two the field holds.
  let kept={}; // A gap that only one version has keeps what was filled in.
  const line=(id,text)=>{el(id).textContent=text;el(id).hidden=!text;};
  function draw(){
   const empty=!source.value.trim(),word=running?'停止':empty?'先寫幾個字':SPARKLE;
   button.disabled=empty&&!running;button.title=word;button.setAttribute('aria-label',!running&&empty?SPARKLE+'，先寫幾個字':word);button.classList.toggle('works',!!running);
   source.placeholder=used()?TRAINED:EMPTY;
   choice.hidden=!both;for(const x of choice.querySelectorAll('input'))x.checked=both?.on===x.value;
   if(say.textContent!==said)say.textContent=said;say.hidden=!said;say.className=failed?'error':both&&!running&&said==='已重新編排。'?'visually-hidden':'quiet'; // The switch shows it, and a screen reader hears it.
   const fresh=both?.on==='new',now=source.value,gone=fresh?both.missing.filter(x=>!now.includes(x)):[],more=fresh?both.added.filter(x=>now.includes(x)):[];
   line('formMissing',[gone.length?'新版少了：'+gone.join('、')+'。按「原文」可以拿回來。':'',more.length?'原文沒有這個空格：'+more.join('、')+'。':''].filter(Boolean).join(''));
   apart.hidden=!fresh||!both.apart.length;el('formApartWords').textContent=both?.apart.length?'這些像是畫面內容，已拿出來：'+both.apart.join('、'):'';
   line('formOpen',fresh&&both.open.length?'沒提到：'+both.open.join('、')+'（可以不寫）':'');
   line('formLost',both?.lost.length?'新版沒有的字：'+both.lost.join('、'):'');
   notes.hidden=![...notes.children].some(x=>!x.hidden);box.hidden=!said&&!both;
  }
  function write(text){Object.assign(kept,Object.fromEntries(Object.entries(values()).filter(([,v])=>v)));put(text);refill(kept);draw();}
  function turn(on){if(!both||both.on===on)return;both.on=on;write(both.texts[on]);}
  // The field changed: somebody typed, or the window shows another style or another file.
  function sync(){
   if(both){if(both.at!==at())clear();else both.texts[both.on]=source.value;}
   if(!running&&!both){said='';failed=false;}
   draw();
  }
  function clear(){both=null;kept={};if(!running){said='';failed=false;}draw();}
  function end(){running?.abort();running=null;clear();}
  function tell(text,wrong=false){said=text;failed=wrong;draw();}
  async function go(){
   if(running)return running.abort();
   const text=source.value,place=at();if(!text.trim())return;
   if(occupied()||data.analyzing||sending||reading||assisting||candidates)return tell('請等目前任務結束後再編排。');
   const mine=running=new AbortController(),lease=hardware?.lease,there=lease?.mine&&lease.state==='warm'&&lease.kept==='vision';
   tell(slowHelper()&&!there?'正在載入模型，接著重新編排…':'正在重新編排…');
   try{
    const asked=fetch('/api/style-form',{method:'POST',signal:AbortSignal.any([mine.signal,patience(185000)]),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},
     body:JSON.stringify(withHelper({text,...(used()?{lora:true,trained:trained()}:{}),...(pictures()?{pictures:true}:{})}))});
    void poll();const reply=await asked,got=await reply.json();
    if(running!==mine)return;
    if(!reply.ok)throw Error(got.error||'請再試一次。');
    running=null;
    if(!dialog.open)return;
    if(source.value!==text||at()!==place)return tell('內容已變更，沒有套用。');
    if(got.same&&!got.missing.length)return tell('已經是公版的寫法。');
    // Pressed again on the new version, the old one is still what the person wrote first.
    const first=both?.on==='new'?both:null,joined=key=>[...new Set([...(first?.[key]??[]),...got[key]])];
    both={at:place,on:'old',texts:{new:got.text,old:first?.texts.old??text},apart:joined('apart'),open:got.open,missing:joined('missing'),added:got.added,lost:joined('lost')};
    said='已重新編排。';turn('new');
   }catch(e){if(running===mine||mine.signal.aborted){if(running===mine)running=null;if(!running&&dialog.open)tell(mine.signal.aborted?'已停止，原文沒有變。':'沒有編排好，原文沒有變。'+reason(e,'請再試一次。'),!mine.signal.aborted);}}
   finally{draw();void poll();}
  }
  button.addEventListener('mousedown',e=>e.preventDefault()); // The keyboard of a phone stays as it is, open or closed.
  button.onclick=()=>void go();
  choice.onchange=e=>turn(e.target.value);
  back.onclick=()=>{const words=both.apart.map(x=>x.replace(/[。.，,]+$/,'')).join('，')+'。';both.apart=[];write(source.value.trimEnd()+'\n'+words);said='已放回最後一行。';draw();};
  draw();return {sync,clear,end};
 }
 return {wire};
})();
