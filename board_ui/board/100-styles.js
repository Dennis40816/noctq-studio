// BEGIN NOCTQ STYLE TEMPLATES
const styleTemplates=(()=>{
  'use strict';
  const pattern=()=>/\[([\p{Script=Han}A-Za-z_][\p{Script=Han}A-Za-z0-9_ ]{0,63})\]/gu;
  function textCheck(text){if(typeof text!=='string') throw new TypeError('範本內容必須是文字。');}
  function fields(text){
    textCheck(text);
    const seen=new Set(), result=[];
    for(const m of text.matchAll(pattern())){const name=m[1].trim();if(!seen.has(name)){seen.add(name);result.push(name);}}
    return result;
  }
  function render(text,values){
    textCheck(text);
    if(values===undefined||values===null) values={};
    if(typeof values!=='object'||Array.isArray(values)) throw new TypeError('欄位值格式錯誤。');
    const missing=fields(text).filter(k=>!Object.prototype.hasOwnProperty.call(values,k)||typeof values[k]!=='string'||!values[k].trim());
    if(missing.length) throw new Error('請填寫欄位：'+missing.join('、'));
    const output=text.replace(pattern(),(_match,name)=>values[name.trim()]);
    if(output.length>limits.prompt) throw new Error('套用後的文字不可超過 4000 字。');
    return output;
  }
  // A look as this page works with it, from its folder, from a file, or from what this browser kept before.
  function clean(item){
    if(typeof item?.name!=='string'||!item.name.trim()||typeof item.text!=='string'||!item.text.trim()) throw new Error('範本名稱與內容都必須填寫。');
    const loras=files(item);
    return {name:item.name.trim(),text:item.text,...(item.soft===true?{soft:true}:{}),...(loras.length?{loras,...(loras.some(x=>x.file===item.lora)?{lora:item.lora}:{})}:{})};
  }
  // The LoRA files of a look: {file,strength}, maybe the place it came from, and maybe words of its own together with their soft colouring.
  // A look from before there could be several holds the one itself.
  function files(item){
    const rows=Array.isArray(item.loras)?item.loras:typeof item.lora==='string'&&item.lora?[{file:item.lora,strength:item.strength,source:item.source}]:[],seen=new Set();
    return rows.flatMap(x=>{
      if(typeof x?.file!=='string'||!x.file||seen.has(x.file)) return [];
      seen.add(x.file);
      const strength=Number(x.strength??1),own=typeof x.text==='string'&&x.text.trim()&&x.text!==item.text;
      return [{file:x.file,strength:Number.isFinite(strength)?strength:1,...(own?{text:x.text,...(x.soft===true?{soft:true}:{})}:{}),...(typeof x.source==='string'&&x.source?{source:x.source}:{})}];
    });
  }
  // A look with one of its files, or with none for '': {text} and its ways. Without a file that is known it is the one in use.
  function drawn(item,file){
    const rows=item.loras??(item.lora?[{file:item.lora,strength:item.strength}]:[]),find=f=>rows.find(x=>x.file===f);
    const row=file===''?undefined:find(file)??find(item.lora),own=row?.text?row:item;
    return {text:own.text,...ways({soft:own.soft,lora:row?.file,strength:row?.strength})};
  }
  // What a look says besides its name and its words: soft colouring, and the LoRA file with its strength.
  function ways(item){
    const lora=typeof item?.lora==='string'&&item.lora,strength=Number(item?.strength??1);
    return {...(item?.soft===true?{soft:true}:{}),...(lora?{lora,strength:Number.isFinite(strength)?strength:1}:{})};
  }
  return Object.freeze({fields,render,clean,ways,drawn});
})();
// END NOCTQ STYLE TEMPLATES

// ---------- art style ----------
const lookWays=styleTemplates.ways,sameWays=(a,b)=>JSON.stringify(lookWays(a))===JSON.stringify(lookWays(b));
// The pictures of a look for one time stay in this browser. They are too large for the local storage.
const lookPictures=(()=>{
 let opened=null;
 const open=()=>opened??=new Promise((ok,bad)=>{
  const r=indexedDB.open('noctq.looks',1);
  r.onupgradeneeded=()=>r.result.createObjectStore('pictures');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);
 }).catch(e=>{opened=null;throw e;});
 const work=async(mode,job)=>{
  const t=(await open()).transaction('pictures',mode),request=job(t.objectStore('pictures'));
  return new Promise((ok,bad)=>{t.oncomplete=()=>ok(request.result);t.onabort=t.onerror=()=>bad(t.error);});
 };
 return {keys:()=>work('readonly',s=>s.getAllKeys()),read:async key=>await work('readonly',s=>s.get(key))??[],put:(key,files)=>work('readwrite',s=>files.length?s.put(files,key):s.delete(key))};
})();
// A picture is a file of this browser, or the address of one that is in the folder of a look.
const pictureURL=x=>typeof x==='string'?x:x?URL.createObjectURL(x):'';
async function pictureFile(x){
 if(typeof x!=='string')return x;
 const r=await fetch(x);if(!r.ok)throw Error('讀不到畫風的圖片。請打開「畫風」選單，再試一次。');
 return r.blob();
}
const LOOK_PICTURES=2; // the image model gets them as pic1 and pic2
// What stands for a look in the list: the preview that the person chose, else the first of its style pictures.
let onceFile,onceURL='';
function onceCover(){
 const file=art.once?.pictures?.[0];
 if(file!==onceFile){URL.revokeObjectURL(onceURL);onceFile=file;onceURL=pictureURL(file);}
 return onceURL||undefined;
}
const lookCover=key=>{const x=artEntry(key);return key==='once'?onceCover():x?.cover??x?.pictures?.[0]??(x===GAME_LOOK?'/static/style-game-3d.jpg':undefined);};
// A small JPEG of a loaded image or a bitmap, enough for a card.
function smallPicture(source){
 const w=source.naturalWidth??source.width,h=source.naturalHeight??source.height,k=Math.min(1,360/Math.min(w,h)),cv=document.createElement('canvas');
 cv.width=Math.round(w*k);cv.height=Math.round(h*k);cv.getContext('2d').drawImage(source,0,0,cv.width,cv.height);
 return new Promise((ok,bad)=>cv.toBlob(b=>b?ok(b):bad(Error('無法讀取這張圖。')),'image/jpeg',.86));
}
// A look of one's own that has no picture yet takes its first result as the preview.
async function firstCover(name,img){
 if(!ownNamed(name)||lookCover('m:'+name))return;
 try{
  const cover=await bytes(await smallPicture(img));
  await inTurn(async()=>{if(ownNamed(name)&&!lookCover('m:'+name))await keepLook('/save',{name,version:ownNamed(name).version,cover});});
 }catch{/* The next picture that is made with it is another chance. */}
}
