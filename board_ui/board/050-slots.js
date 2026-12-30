const baseSize=()=>{const img=el('thumb1');return (slots[0]?.result??slots[0]?.hid)?.size??[img.naturalWidth,img.naturalHeight];};
function valid(f){return f&&f.size>0&&f.size<=limits.upload_mib*1024*1024&&['image/png','image/jpeg','image/webp'].includes(f.type);}
// result: a finished picture that was taken, with its true size. back: a picture that comes back with its sentence, as it was laid aside.
function setSlot(i,f,label,url,keepView=false,result=null,back=null){
 touchComposer();
 if(i===reportSlot||i===0&&reportSlot<0){el('styleAnswer').hidden=true;styleText='';}
 if(i===0){if(regionFile||regionWaits)clearRegion();backdrop='';awayBase=null;}
 const old=slots[i];
 if(old?.blob&&!studio?.box().slots.includes(old)&&!noctqApart.holds(old))URL.revokeObjectURL(old.url);
 slots[i]=back??(f||url?{file:f,url:url??URL.createObjectURL(f),label:label??f.name,blob:!url,result:result?.size?result:null}:null);
 draftBox?.arrived();const s=slots[i],n=i+1,box=el('drop'+n),img=el('thumb'+n),pick=el('pick'+n),role=['底圖','參考圖'][i];
 box.classList.toggle('has-file',!!s);img.hidden=!s;
 if(s)img.src=s.result?.thumb_url?s.result.thumb_url+'?w=640':s.url;else img.removeAttribute('src');
 el('name'+n).textContent=s?.label??'';el('name'+n).title=s?.label??'';
 el('rm'+n).hidden=!s;if(i===0&&(!s||f))takeOffLook();
 studio?.refreshReport();if(i===0&&!keepView)studio?.source();
 window.noctqSlotChanged?.(i);
 pick.title=(s?'更換':'加入')+role;pick.setAttribute('aria-label',pick.title+(s?'：'+s.label:''));
}
for(const i of [0,1])el('thumb'+(i+1)).addEventListener('load',()=>{
 const img=el('thumb'+(i+1)),w=img.naturalWidth,h=img.naturalHeight;
 if(!slots[i]?.file||w*h<=limits.megapixels*1e6)return;
 el('rm'+(i+1)).click();err('這張圖是 '+w+' × '+h+'，超過 '+(limits.megapixels*100).toLocaleString()+' 萬像素。請先縮小再加入。');
});
