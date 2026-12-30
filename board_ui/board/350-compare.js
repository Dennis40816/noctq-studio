// The canvas is a view. Only a deliberate 改這張 can replace the form's reference.
// Compare only the pair explicitly selected on this canvas. Pixel differences
// cannot verify the requested edit. Do not penalize small but localized changes.
async function compareVisible(base,output,stillSelected,small=null){
 const images=await Promise.all((small??[base,output]).map(async src=>{
  const img=new Image();img.src=src;await img.decode();return img;
 }));
 if(!stillSelected())return;
 const [a,b]=images;
 if(Math.abs((a.naturalWidth/a.naturalHeight)/(b.naturalWidth/b.naturalHeight)-1)>.01)return;
 const scale=Math.min(1,512/Math.max(a.naturalWidth,a.naturalHeight));
 const cv=document.createElement('canvas');cv.width=Math.max(1,Math.round(a.naturalWidth*scale));cv.height=Math.max(1,Math.round(a.naturalHeight*scale));
 const ctx=cv.getContext('2d',{willReadFrequently:true});
 const pixels=images.map(img=>{
  ctx.clearRect(0,0,cv.width,cv.height);ctx.drawImage(img,0,0,cv.width,cv.height);
  return ctx.getImageData(0,0,cv.width,cv.height).data;
 });
 let total=0,peak=0;
 for(let y=0;y<cv.height;y+=12)for(let x=0;x<cv.width;x+=12){
  let sum=0,count=0;
  for(let v=y;v<Math.min(y+12,cv.height);v++)for(let u=x;u<Math.min(x+12,cv.width);u++){
   const i=(v*cv.width+u)*4;
   for(let c=i;c<i+3;c++){sum+=Math.abs(pixels[0][c]-pixels[1][c]);count++}
  }
  peak=Math.max(peak,sum/count);total+=sum;
 }
 const mean=total/(cv.width*cv.height*3);
 if(small&&mean<6&&peak<30&&(mean>2.5||peak>14))return stillSelected()?compareVisible(base,output,stillSelected):undefined; // Close to the line the originals decide.
 if(stillSelected()&&mean<4&&peak<22)el('weakEdit').hidden=el('said').hidden=false;
}
