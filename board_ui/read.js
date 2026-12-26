'use strict';
// The words of the pictures of a group on the whole screen: what the person wrote and what is drawn from it, below the picture itself.
// Also for a picture that still waits. Little else stands there, so that a long text can be read on a phone. It follows the work while it is open.
window.noctqRead=(()=>{
 const by=id=>document.getElementById(id),dialog=by('readDialog'),jobOf=id=>id?data.jobs.find(j=>j.id===id):null;
 let ids=[],at=0,timer=0;
 const put=(node,text)=>{if(node.textContent!==text)node.textContent=text;};
 const show=(figure,src,says)=>{const box=by(figure),img=box.querySelector('img');box.hidden=!src;if(src&&img.getAttribute('src')!==src)img.src=src;put(box.querySelector('figcaption'),says);img.alt=says;};
 function draw(){
  // One that is not there yet has the words of the others: they were sent together.
  const j=jobOf(ids[at]),any=j??ids.map(jobOf).find(Boolean),many=ids.length>1,said=any?asked(any).trim():'',sent=j?.prompt?.trim()??'',more=!!any?.options?.expand||!!any?.options?.typed,lost=j?.status==='failed',over=!j&&ids.length>1&&!ids.some(id=>id&&data.batch?.ids.includes(id)),later=!lost&&(!j||!!j.options?.expand);
  put(by('readTitle'),many?'第 '+(at+1)+' 張，共 '+ids.length+' 張':'這張圖的字');
  const step=j?.status==='running'&&j.preview>0?'/api/preview/'+j.id+'?n='+j.preview:'';
  show('readBase',any?.reference_thumb_url??any?.reference_url??'','底圖');
  show('readNow',j?.result?(j.result.thumb_url?j.result.thumb_url+'?w=640':j.result.url):step,step?'正在畫':'畫好的圖');
  by('readPictures').hidden=by('readBase').hidden&&by('readNow').hidden;
  put(by('readAsked'),said);by('readAskedRow').hidden=!said||later||said===sent;
  put(by('readText'),(later?said:sent||said)||'這張沒有字。');by('readKind').classList.toggle('error',lost&&!wasStopped(j));
  put(by('readKind'),lost?wasStopped(j)?'已停止，沒有畫完。':'沒畫成：'+(j.error||'沒有回報原因。'):over?'這張沒有畫。這是你寫的字。':later?'等待中。這是你寫的字，輪到時'+(more?'會先補寫再畫。':'照它畫。'):!sent?'':sent===said?'照你寫的字畫':'補寫後送出的字，共 '+sent.length.toLocaleString()+' 字');by('readKind').hidden=!by('readKind').textContent;
  by('readPrev').hidden=by('readNext').hidden=!many;by('readPrev').disabled=!at;by('readNext').disabled=at>=ids.length-1;
  by('readShow').disabled=!j;by('readCopy').disabled=!(later?said:sent||said);
 }
 // A button that has just been switched off would swallow the keys, also the one that closes the page.
 function turn(step){const to=at+step;if(to<0||to>=ids.length)return;at=to;by('readBody').scrollTop=0;draw();if(document.activeElement?.disabled)dialog.querySelector('header button').focus({preventScroll:true});}
 // list: the ids of the pictures, '' for one that is not there yet. place: which one of them, else the one with this id.
 function open(list,id,place=-1){ids=list.length?list:[id];at=place>=0&&place<ids.length?place:Math.max(0,ids.indexOf(id));draw();if(!dialog.open)dialog.showModal();by('readBody').scrollTop=0;clearInterval(timer);timer=setInterval(()=>{if(dialog.open)draw();else clearInterval(timer);},1000);}
 dialog.addEventListener('close',()=>clearInterval(timer));
 for(const [id,name,path] of [['readPrev','上一張','M15 5l-7 7 7 7'],['readNext','下一張','M9 5l7 7-7 7'],['readShow','看圖','M4 5h16v14H4zM4 16l5-5 4 4 2.500-2.500L20 17M15.500 9v.01'],['readCopy','複製','M9 9h11v11H9zM5 15H4V4h11v1']])setIcon(by(id),name,path);
 by('readPrev').onclick=()=>turn(-1);by('readNext').onclick=()=>turn(1);
 dialog.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'){e.preventDefault();turn(-1);}else if(e.key==='ArrowRight'){e.preventDefault();turn(1);}});
 by('readShow').onclick=()=>{const j=jobOf(ids[at]);if(!j)return;dialog.close();island?.close();if(ids.length>1)studio.pick(j.id);else studio.show(j);};
 by('readCopy').onclick=()=>void copy(by('readText').textContent,'已複製這張的字。');
 // A press or two fingers on a picture: the large view, which enlarges it further.
 const pictures=()=>ids.map(jobOf).filter(j=>j?.result).reverse();
 by('readNow').querySelector('button').onclick=e=>{const [one,...rest]=largeOf(e.currentTarget.querySelector('img'));if(/^\/api\/preview\//.test(new URL(one.result.url,location.href).pathname)){const shape=island?.shape(jobOf(ids[at]));one.title='正在畫';if(shape?.exact)one.result.size=[shape.w,shape.h];}openImagePreview(one,...rest);}; // A step picture is small. What is said is the size of the picture to come.
 // The base is the oldest of them, so it stands behind the others.
 by('readBase').querySelector('button').onclick=e=>{const base={...largeOf(e.currentTarget.querySelector('img'))[0],title:'底圖',created:''};openImagePreview(base,e.currentTarget,()=>[...pictures(),base],false);};
 // A sideways stroke goes to another picture, to the right to the one before. One that moves up or down reads on, or closes the page when there is nothing above.
 let start=null;
 by('readBody').addEventListener('touchstart',e=>{start=e.touches.length===1?{x:e.touches[0].clientX,y:e.touches[0].clientY}:null;},{passive:true});
 by('readBody').addEventListener('touchend',e=>{if(!start||!e.changedTouches.length)return;const x=e.changedTouches[0].clientX-start.x,y=e.changedTouches[0].clientY-start.y;start=null;if(Math.abs(x)>60&&Math.abs(x)>2*Math.abs(y))turn(-wayOf(x));},{passive:true});
 return Object.freeze({open,pictures});
})();
