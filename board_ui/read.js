'use strict';
// The words of the pictures of a group on the whole screen: what the person wrote and what is drawn from it. Little else stands there,
// so that a long text can be read on a phone. It follows the work while it is open.
window.noctqRead=(()=>{
 const by=id=>document.getElementById(id),dialog=by('readDialog');
 let ids=[],at=0,timer=0;
 const put=(node,text)=>{if(node.textContent!==text)node.textContent=text;};
 function draw(){
  const j=data.jobs.find(x=>x.id===ids[at]),many=ids.length>1,said=j?asked(j).trim():'',sent=j?.prompt?.trim()??'',later=!!j?.options?.expand;
  put(by('readTitle'),many?'第 '+(at+1)+' 張，共 '+ids.length+' 張':'這張圖的字');
  const src=j?.result?j.result.thumb_url||j.result.url:'',img=by('readPicture');img.hidden=!src;if(src&&img.getAttribute('src')!==src)img.src=src;
  put(by('readAsked'),said);by('readAskedRow').hidden=!said||said===sent&&!later;
  put(by('readText'),!j?'還沒輪到這張。前面的畫好以後，才會寫它的字。':later?'輪到這張時才會寫。':sent||'這張沒有字。');
  put(by('readKind'),!j||later?'':sent===said?'照你寫的字畫':'補寫後送出的字，共 '+sent.length.toLocaleString()+' 字');by('readKind').hidden=!by('readKind').textContent;
  by('readPrev').hidden=by('readNext').hidden=!many;by('readPrev').disabled=!at;by('readNext').disabled=at>=ids.length-1;
  by('readShow').disabled=!j;by('readCopy').disabled=!sent||later;
 }
 function turn(step){const to=at+step;if(to<0||to>=ids.length)return;at=to;by('readBody').scrollTop=0;draw();}
 // list: the ids of the pictures, '' for one that is not there yet.
 function open(list,id){ids=list.length?list:[id];at=Math.max(0,ids.indexOf(id));draw();if(!dialog.open)dialog.showModal();by('readBody').scrollTop=0;clearInterval(timer);timer=setInterval(()=>{if(dialog.open)draw();else clearInterval(timer);},1000);}
 dialog.addEventListener('close',()=>clearInterval(timer));
 for(const [id,name,path] of [['readPrev','上一張','M15 5l-7 7 7 7'],['readNext','下一張','M9 5l7 7-7 7'],['readShow','看圖','M4 5h16v14H4zM4 16l5-5 4 4 2.500-2.500L20 17M15.500 9v.01'],['readCopy','複製','M9 9h11v11H9zM5 15H4V4h11v1']])setIcon(by(id),name,path);
 by('readPrev').onclick=()=>turn(-1);by('readNext').onclick=()=>turn(1);
 dialog.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'){e.preventDefault();turn(-1);}else if(e.key==='ArrowRight'){e.preventDefault();turn(1);}});
 by('readShow').onclick=()=>{const j=data.jobs.find(x=>x.id===ids[at]);if(!j)return;dialog.close();island?.close();if(ids.length>1)studio.pick(j.id);else studio.show(j);};
 by('readCopy').onclick=()=>{const j=data.jobs.find(x=>x.id===ids[at]);if(j)void copy(j.prompt,'已複製這張的字。');};
 // A sideways stroke goes to the next picture. One that moves up or down reads on, or closes the page when there is nothing above.
 let start=null;
 by('readBody').addEventListener('touchstart',e=>{start=e.touches.length===1?{x:e.touches[0].clientX,y:e.touches[0].clientY}:null;},{passive:true});
 by('readBody').addEventListener('touchend',e=>{if(!start||!e.changedTouches.length)return;const x=e.changedTouches[0].clientX-start.x,y=e.changedTouches[0].clientY-start.y;start=null;if(Math.abs(x)>60&&Math.abs(x)>2*Math.abs(y))turn(wayOf(x));},{passive:true});
 return Object.freeze({open});
})();
