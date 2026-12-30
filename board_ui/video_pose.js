/* The shared pose math. Distances for bones are measured in stage pixels. */
'use strict';
((root)=>{
 const limbs=[[1,2],[1,5],[2,3],[3,4],[5,6],[6,7],[1,8],[8,9],[9,10],[1,11],[11,12],[12,13],[1,0],[0,14],[14,16],[0,15],[15,17]];
 const colours=[[255,0,0],[255,85,0],[255,170,0],[255,255,0],[170,255,0],[85,255,0],[0,255,0],[0,255,85],[0,255,170],[0,255,255],[0,170,255],[0,85,255],[0,0,255],[85,0,255],[170,0,255],[255,0,255],[255,0,170],[255,0,85]];
 const copy=p=>JSON.parse(JSON.stringify(p)),mix=(p,q,t)=>p.map((v,k)=>v+(q[k]-v)*t);
 function between(keys,seconds){
  if(seconds<=keys[0].time)return copy(keys[0].joints);
  for(let i=1;i<keys.length;i++)if(seconds<=keys[i].time){const a=keys[i-1],b=keys[i];let t=(seconds-a.time)/(b.time-a.time);t=t*t*(3-2*t);return a.joints.map((p,j)=>mix(p,b.joints[j],t));}
  return copy(keys.at(-1).joints);
 }
 function doll(ratio=480/832,{x=.5,y=.24,ra=[80,85],la=[80,85],rl=[88,90],ll=[88,90],lean=0}={}){
  const p=[],rad=a=>a*Math.PI/180,at=(o,a,l,side)=>[o[0]+side*Math.cos(rad(a))*l/ratio,o[1]+Math.sin(rad(a))*l];
  const neck=p[1]=[x,y],s=.062,hip=[x+Math.sin(rad(lean))*.19/ratio,y+Math.cos(rad(lean))*.19];
  p[0]=[neck[0]-Math.sin(rad(lean))*.06/ratio,neck[1]-.06];
  for(const [side,sh,el,wr,hi,kn,an,arm,leg,eye,ear] of [[-1,2,3,4,8,9,10,ra,rl,14,16],[1,5,6,7,11,12,13,la,ll,15,17]]){
   p[sh]=[x+side*s/ratio,y+.008];p[el]=at(p[sh],arm[0],.115,side);p[wr]=at(p[el],arm[1],.105,side);
   p[hi]=[hip[0]+side*s*.62/ratio,hip[1]];p[kn]=at(p[hi],leg[0],.19,side);p[an]=at(p[kn],leg[1],.18,side);
   p[eye]=[p[0][0]+side*7/832/ratio,p[0][1]-8/832];p[ear]=[p[0][0]+side*17/832/ratio,p[0][1]-4/832];
  }return p;
 }
 function preset(name,ratio,seconds=5){
  const row=(t,options)=>({time:t*seconds,joints:doll(ratio,options)});
  const moves={stand:[[0,{}]],wave:[[0,{}],[.24,{ra:[-35,-80]}],[.36,{ra:[-35,-125]}],[.48,{ra:[-35,-55]}],[.6,{ra:[-35,-125]}],[.72,{ra:[-35,-55]}],[1,{}]],squat:[[0,{}],[.36,{y:.4,ra:[20,-10],la:[20,-10],rl:[35,118],ll:[35,118]}],[.56,{y:.4,ra:[20,-10],la:[20,-10],rl:[35,118],ll:[35,118]}],[.86,{}]],walk:[[0,{x:.32}],[.2,{x:.39,ra:[55,70],la:[115,85],rl:[65,100],ll:[115,65]}],[.4,{x:.46,ra:[115,85],la:[55,70],rl:[115,65],ll:[65,100]}],[.6,{x:.53,ra:[55,70],la:[115,85],rl:[65,100],ll:[115,65]}],[.8,{x:.6,ra:[115,85],la:[55,70],rl:[115,65],ll:[65,100]}],[1,{x:.67}]],jump:[[0,{}],[.2,{y:.31,rl:[60,110],ll:[60,110]}],[.46,{y:.1,ra:[-60,-85],la:[-60,-85]}],[.72,{y:.3,rl:[65,110],ll:[65,110]}],[.9,{}]],sit:[[0,{}],[.6,{y:.4,ra:[65,10],la:[65,10],rl:[5,90],ll:[5,90]}]]};
  return (moves[name]||moves.stand).map(([t,p])=>row(t,p));
 }
 // Two circles intersect at the bend. An unreachable target stays on the reach circle.
 function solve(a,b,c,target){
  const dist=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]),l=dist(a,b),m=dist(b,c),dx=target[0]-a[0],dy=target[1]-a[1],raw=Math.hypot(dx,dy),d=Math.max(Math.abs(l-m)+1e-9,Math.min(l+m-1e-9,raw));
  const u=raw?[dx/raw,dy/raw]:[0,1],end=[a[0]+u[0]*d,a[1]+u[1]*d],along=(l*l-m*m+d*d)/(2*d),height=Math.sqrt(Math.max(0,l*l-along*along));
  const sign=(b[0]-a[0])*u[1]-(b[1]-a[1])*u[0]>=0?1:-1;
  return [[a[0]+u[0]*along+u[1]*height*sign,a[1]+u[1]*along-u[0]*height*sign],end];
 }
 function move(points,joint,target,ratio){
  const p=points.map(([x,y])=>[x*ratio,y]),to=[target[0]*ratio,target[1]],old=copy(p);
  const chains=[[2,3,4],[5,6,7],[8,9,10],[11,12,13]],chain=chains.find(c=>c.includes(joint));
  const shift=(ids,delta)=>ids.forEach(i=>p[i]=p[i].map((v,k)=>v+delta[k]));
  if(joint===-1){shift(p.map((_,i)=>i),to.map((v,k)=>v-old[1][k]));}
  else if(joint===18){
   const hip=mix(old[8],old[11],.5),delta=to.map((v,k)=>v-hip[k]);shift(p.map((_,i)=>i),delta);
   for(const [a,b,c] of chains.slice(2))[p[b],p[c]]=solve(p[a],p[b],p[c],old[c]);
  }else if(joint===0||joint===1){
   const hip=mix(old[8],old[11],.5),a=old[joint],angle=Math.atan2(to[1]-hip[1],to[0]-hip[0])-Math.atan2(a[1]-hip[1],a[0]-hip[0]);
   for(const i of [0,1,2,3,4,5,6,7,14,15,16,17]){const x=p[i][0]-hip[0],y=p[i][1]-hip[1];p[i]=[hip[0]+x*Math.cos(angle)-y*Math.sin(angle),hip[1]+x*Math.sin(angle)+y*Math.cos(angle)];}
  }else if(chain){
   const [a,b,c]=chain;
   if(joint===c)[p[b],p[c]]=solve(p[a],p[b],p[c],to);
   else if(joint===b){
    const length=Math.hypot(...old[b].map((v,k)=>v-old[a][k])),angle=Math.atan2(to[1]-p[a][1],to[0]-p[a][0]);p[b]=[p[a][0]+Math.cos(angle)*length,p[a][1]+Math.sin(angle)*length];
    const fore=Math.hypot(...old[c].map((v,k)=>v-old[b][k])),turn=Math.atan2(old[c][1]-p[b][1],old[c][0]-p[b][0]);p[c]=[p[b][0]+Math.cos(turn)*fore,p[b][1]+Math.sin(turn)*fore];
   }
  }return p.map(([x,y])=>[x/ratio,y]);
 }
 function draw(canvas,points,{picture=null,floor=false,grab=-1,weight=1}={}){
  const pen=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  pen.fillStyle='#000';pen.fillRect(0,0,w,h);
  if(picture?.complete&&picture.naturalWidth){const scale=Math.max(w/picture.naturalWidth,h/picture.naturalHeight);pen.globalAlpha=.24;pen.drawImage(picture,(w-picture.naturalWidth*scale)/2,(h-picture.naturalHeight*scale)/2,picture.naturalWidth*scale,picture.naturalHeight*scale);pen.globalAlpha=1;}
  else if(floor){pen.strokeStyle='#45454a';pen.lineWidth=1;pen.beginPath();pen.moveTo(0,h*.81);pen.lineTo(w,h*.81);pen.stroke();}
  pen.lineWidth=9*h/832*weight;pen.lineCap='butt';
  limbs.forEach(([a,b],i)=>{pen.strokeStyle=`rgb(${colours[i].map(v=>Math.floor(v*.6)).join(',')})`;pen.beginPath();pen.moveTo(points[a][0]*w,points[a][1]*h);pen.lineTo(points[b][0]*w,points[b][1]*h);pen.stroke();});
  points.forEach(([x,y],i)=>{pen.fillStyle=`rgb(${colours[i].join(',')})`;pen.beginPath();pen.arc(x*w,y*h,5*h/832*weight,0,Math.PI*2);pen.fill();});
  if(grab>=0){const q=grab===18?mix(points[8],points[11],.5):points[grab];pen.strokeStyle='white';pen.lineWidth=2;pen.beginPath();pen.arc(q[0]*w,q[1]*h,26*(canvas.width/canvas.getBoundingClientRect().width),0,Math.PI*2);pen.stroke();}
 }
 const api={limbs,colours,copy,mix,between,doll,preset,solve,move,draw};
 if(typeof module==='object')module.exports=api;else root.VideoPose=api;
})(globalThis);
