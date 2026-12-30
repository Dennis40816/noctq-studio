function clearRefs(keepView=false){
 previous=pin=null;setSlot(0,null,null,null,keepView);setSlot(1);
 el('file1').value=el('file2').value='';controls();
}
function addFile(i,f){
 if(!valid(f)){err('請選每張 20 MiB 以下的 PNG、JPG 或 WebP。');return}
 if(i===1&&!slots[0]){err('先放入底圖，再加參考圖。');return}
 err();epoch++;
 const fromHome=i===0&&studio.carry();
 if(i===0){previous=pin=null;if(regionFile){clearRegion();toast('已更換底圖，並移除舊選區。');}}
 setSlot(i,f);const aside=i===0?layAside():'';controls();save();
 if(fromHome)caret();
 if(aside)ownWay('改圖時維持這張圖原本的樣子，',aside);
}
// The base picture is in the switch above the words. What else belongs to it (a second picture, a part of it, its style) unfolds behind the plus, and stays in sight once it is used.
let refsOpen=false;
const refsUsed=()=>intent==='style'||ownPhoto(slots[0])||!!slots[1]||!!regionFile||!!regionWaits||pin===true||reading||!!slots[0]&&!!tied()&&!!studio?.current()&&previous?.id!==studio.current(); // the last: work that belongs to another picture than the one on the screen
function foldRefs(){
 const plus=el('addImage'),atHome=!!studio?.home(),off=atHome||!slots[0]&&intent!=='style';
 el('refGrid').classList.toggle('folded',!refsOpen&&!refsUsed());plus.hidden=!off&&refsUsed();plus.setAttribute('aria-pressed',String(!off&&refsOpen));
 plus.title=atHome?'加一張圖':off?'加入底圖':'參考圖、局部、分析';plus.setAttribute('aria-label',plus.title);
}
el('addImage').onclick=()=>{if(studio.home()||!slots[0]&&intent!=='style')return el('pick1').click();refsOpen=!refsOpen;foldRefs();};
for(let i=0;i<2;i++){
 const n=i+1,input=el('file'+n),box=el('drop'+n);
 el('pick'+n).onclick=()=>input.click();
 input.onchange=()=>{const f=input.files?.[0];if(f)addFile(i,f);input.value=''};
 el('rm'+n).onclick=()=>{epoch++;if(i===0)return studio.toNew(true);setSlot(1);controls();save();};
 for(const ev of ['dragenter','dragover'])box.addEventListener(ev,e=>{e.preventDefault();box.classList.add('drag')});
 box.addEventListener('dragleave',e=>{if(!box.contains(e.relatedTarget))box.classList.remove('drag')});
 box.addEventListener('drop',e=>{e.preventDefault();box.classList.remove('drag');const fs=e.dataTransfer.files;
   if(i===0&&fs.length===2){if(!valid(fs[0])||!valid(fs[1])){err('請選每張 20 MiB 以下的 PNG、JPG 或 WebP。');return}addFile(0,fs[0]);addFile(1,fs[1]);}
   else if(fs.length===1)addFile(i,fs[0]);else if(fs.length)err('一次最多兩張；參考圖欄只收一張。');
 });
}
window.addEventListener('dragover',e=>{if(e.dataTransfer?.types?.includes('Files'))e.preventDefault();});
window.addEventListener('drop',e=>{if(e.dataTransfer?.types?.includes('Files'))e.preventDefault();});
