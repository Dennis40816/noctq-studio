'use strict';
// The part of the settings that lets the person's own phone in. noctq_phone.py asks Tailscale. Here is what each of its answers means for the person, and the code to scan.
// BEGIN PURE
// A QR code for an address: rows of true for dark, without the white border. Bytes, level L, sizes 1 to 6, so up to 134 letters. Longer ones give null.
function qrCode(text){
 const room=[19,34,55,80,108,136],checks=[7,10,15,20,26,18],bytes=[...text].map(c=>c.charCodeAt(0)),kind=room.findIndex(n=>n>=bytes.length+2);
 if(kind<0||bytes.some(b=>b>126))return null;
 const size=21+4*kind,more=checks[kind],range=n=>[...Array(n).keys()];
 // The words: what it is, how long, the letters, an end, and filling. All of that comes in halves of a byte.
 const halves=[4,bytes.length>>4,bytes.length&15,...bytes.flatMap(b=>[b>>4,b&15]),0],words=range(halves.length/2).map(i=>halves[2*i]<<4|halves[2*i+1]);
 for(let fill=0xec;words.length<room[kind];fill^=0xfd)words.push(fill);
 // Reed-Solomon, so that a dirty or bent code can still be read.
 const times=(a,b)=>{let out=0;for(;b;b>>=1,a=a<<1^(a&128?0x11d:0))if(b&1)out^=a;return out;};
 let rule=[1];for(let i=0,root=1;i<more;i++,root=times(root,2))rule=[...rule,0].map((c,k)=>c^(k?times(rule[k-1],root):0));
 const checked=part=>{const rest=[...part,...Array(more).fill(0)];part.forEach((_,i)=>{const lead=rest[i];rule.forEach((c,k)=>{rest[i+k]^=times(c,lead);});});return rest.slice(part.length);};
 const parts=kind===5?[words.slice(0,68),words.slice(68)]:[words],woven=list=>list[0].flatMap((_,i)=>list.map(part=>part[i]));
 const bits=[...woven(parts),...woven(parts.map(checked))].flatMap(word=>range(8).map(i=>!!(word>>7-i&1)));
 // What every code has: three corners, a smaller mark, and two dotted lines.
 const fixed=range(size).map(()=>Array(size)),put=(x,y,dark)=>{if(x>=0&&y>=0&&x<size&&y<size)fixed[y][x]=dark;},far=(x,y)=>Math.max(Math.abs(x),Math.abs(y));
 for(const i of range(size))put(6,i,i%2===0),put(i,6,i%2===0);
 for(const [x,y] of [[3,3],[size-4,3],[3,size-4]])for(let dy=-4;dy<5;dy++)for(let dx=-4;dx<5;dx++)put(x+dx,y+dy,![2,4].includes(far(dx,dy)));
 if(kind)for(let dy=-2;dy<3;dy++)for(let dx=-2;dx<3;dx++)put(size-7+dx,size-7+dy,far(dx,dy)!==1);
 const label=mask=>{
  let rest=(8|mask)<<10;for(let i=14;i>9;i--)if(rest>>i&1)rest^=0x537<<i-10;
  const code=((8|mask)<<10|rest)^0x5412,bit=i=>!!(code>>i&1);
  for(const i of range(15)){put(...i<6?[8,i]:i<8?[8,i+1]:i<9?[7,8]:[14-i,8],bit(i));put(...i<8?[size-1-i,8]:[8,size-15+i],bit(i));}
  put(8,size-8,true);
 };
 label(0);
 // The rest is filled in pairs of columns from the right, up and down, and each of eight patterns is tried on it.
 const free=[];for(let right=size-1;right>0;right-=2){if(right===6)right=5;for(const i of range(size))for(const x of [right,right-1]){const y=right+1&2?i:size-1-i;if(fixed[y][x]===undefined)free.push([x,y]);}}
 const turned=[(x,y)=>(x+y)%2,(x,y)=>y%2,x=>x%3,(x,y)=>(x+y)%3,(x,y)=>((x/3|0)+(y>>1))%2,(x,y)=>x*y%2+x*y%3,(x,y)=>(x*y%2+x*y%3)%2,(x,y)=>((x+y)%2+x*y%3)%2];
 const drawn=mask=>{label(mask);const out=fixed.map(row=>[...row]);free.forEach(([x,y],i)=>{out[y][x]=!!bits[i]!==(turned[mask](x,y)===0);});return out;};
 // The one with the fewest long lines, blocks and false corners is the easiest to read.
 const trouble=code=>{
  let n=0;for(const line of [...code,...range(size).map(x=>code.map(row=>row[x]))].map(row=>row.map(Number).join(''))){for(const run of line.match(/0{5,}|1{5,}/g)??[])n+=run.length-2;n+=40*(line.match(/(?=10111010000|00001011101)/g)??[]).length;}
  for(const y of range(size-1))for(const x of range(size-1))if(code[y][x]===code[y][x+1]&&code[y][x]===code[y+1][x]&&code[y][x]===code[y+1][x+1])n+=3;
  return n+10*Math.floor(Math.abs(code.flat().filter(Boolean).length*20/size**2-10));
 };
 return range(8).map(drawn).map(code=>[trouble(code),code]).reduce((best,next)=>next[0]<best[0]?next:best)[1];
}
// END PURE
const phone=(()=>{
 const HERE='127.0.0.1',MACHINES='https://console.tailscale.com/admin/machines';
 // The state: in a few words beside the name of the group, in a sentence, and where to go.
 const SAID={
  missing:['還沒有 Tailscale','這台電腦還沒有 Tailscale。裝好並登入之後，這裡會自己出現開關。','Tailscale 下載頁 ↗','https://tailscale.com/download/windows'],
  login:['要先登入 Tailscale','要先登入 Tailscale。請在電腦右下角找到它的圖示，按右鍵，選「Log in」。','到 Tailscale 登入 ↗'],
  approval:['等你核准這台電腦','這台電腦要等你核准。請到 Tailscale 的裝置頁核准它。','Tailscale 的裝置頁 ↗',MACHINES],
  stopped:['Tailscale 沒有連線','Tailscale 現在沒有連線。請在電腦右下角按它的圖示，選「Connect」。'],
  starting:['Tailscale 正在連線','Tailscale 正在連線，請等一下。'],
  other:['別的 Windows 帳號在用','別的 Windows 帳號正在用 Tailscale。請先在那個帳號把它登出。'],
  unnamed:['這台電腦還沒有網址','Tailscale 還沒有給這台電腦網址。請到它的 DNS 頁打開「MagicDNS」。','Tailscale 的 DNS 頁 ↗'],
  away:['連不上 Tailscale','連不上 Tailscale。請從開始功能表打開它，再回到這裡。'],
  consent:['還差一步','還差一步：Tailscale 要你同意使用 HTTPS。同意之後，這裡會自己接著做。','到 Tailscale 同意 ↗'],
  silent:['Tailscale 沒有回應','Tailscale 沒有回應。請看它是不是開著，再按「再試一次」。'],
  failed:['沒有打開','沒有打開。下面是 Tailscale 的回答。','看 Tailscale 的說明 ↗'],
  ready:['還沒打開','還沒有打開。打開之後，登入同一個 Tailscale 帳號的手機就能用這個工作台。'],
  on:['已打開','已經打開。手機先打開 Tailscale，再用相機掃這個圖。']};
 const STAYS=['ready','on','failed']; // The others change by what the person does elsewhere, or were only too slow, so they are looked at again and again.
 const box=el('phoneBox'),dialog=el('settingsDialog'),power=el('phoneOn'),away=location.hostname!==HERE,onPhone=away&&matchMedia('(pointer:coarse)').matches,put=(id,text)=>{const e=el(id);if(e.textContent!==text)e.textContent=text;e.hidden=!text;};
 let now={on:false,state:null,said:'',link:'',url:'',left:false},clock=0,busy=false,wanted=null;
 async function ask(body){
  const r=await fetch('/api/phone',{cache:'no-store',signal:AbortSignal.timeout(120000),...(body?{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(body)}:{})});
  const out=await r.json().catch(()=>({}));if(!r.ok)throw Error(out.error||'請再試一次。');
  return out;
 }
 const fine=()=>!now.state||now.state==='on';
 const how=()=>settingsWindow.tell('phoneBox',!now.on?'還沒打開':fine()?'已打開':SAID[now.state][0],now.on&&!fine());
 function sentence(){
  if(!now.on&&now.left)return '已經關掉，手機連不進來了。Tailscale 裡還留著一條設定'+(now.state==='failed'?'，這次沒有清掉。':'。它連上之後，打開這一頁就會自己清掉。');
  if(now.on&&fine())return away?'已經打開。你現在就是用這個網址連進來的。':SAID.on[1];
  if(!now.state)return '正在問 Tailscale…';
  if(now.state==='consent'&&!now.said)return '還差一步：Tailscale 還沒有打開 HTTPS。請到它的 DNS 頁，按「Enable HTTPS」。之後這裡會自己接著做。';
  if(now.state==='ready'&&away)return '已經關掉。這個網址打不開了，要到電腦上用原本的網址才能再打開。';
  return SAID[now.state][1];
 }
 function drawCode(url){
  const code=el('phoneCode');if(code.dataset.url===url)return;code.dataset.url=url;
  const rows=qrCode(url),path=code.querySelector('path');code.classList.toggle('missing',!rows);if(!rows)return;
  code.setAttribute('viewBox',`-4 -4 ${rows.length+8} ${rows.length+8}`);path.setAttribute('d',rows.flatMap((row,y)=>row.map((dark,x)=>dark?`M${x} ${y}h1v1h-1z`:'')).join(''));
 }
 function draw(){
  const [,,label,usual]=SAID[now.state]??[],link=now.link||usual||'',works=now.on&&fine()&&!!now.url;how();
  power.checked=now.on;power.disabled=false;el('phoneRow').hidden=!now.on&&!['ready','failed'].includes(now.state);
  put('phoneState',sentence());el('phoneState').classList.toggle('warn',now.on&&!fine());put('phoneSaid',now.said);
  el('phoneGo').hidden=!label||!link;if(link)el('phoneGo').href=link;el('phoneGo').textContent=now.state==='consent'&&!now.said?'Tailscale 的 DNS 頁 ↗':label??'';
  el('phoneAgain').hidden=!['failed','silent','consent'].includes(now.state);el('phoneAgain').disabled=false;
  el('phoneCard').hidden=!works;if(works){el('phoneUrl').textContent=now.url;drawCode(now.url);}
  // The phone that shows this page needs no code to get here. It can pass the address on.
  el('phoneCode').toggleAttribute('hidden',onPhone);el('phoneTip').textContent=onPhone?'要像 App 一樣打開，按瀏覽器的選單，選「加到主畫面」。':'這個網址不會變，打開後可以加到手機的主畫面。第一次打開要等一下。';
  el('phoneHere').hidden=!works||!away;
 }
 // One at a time. While somebody looks at it, what changes elsewhere is seen by itself. A press during such a look comes right after it.
 async function act(body={}){
  const pressed='on' in body||!!body.again;if(pressed)power.disabled=el('phoneAgain').disabled=true;
  if('on' in body)put('phoneState',body.on?'正在打開…':'正在關掉…');
  if(busy){if(pressed)wanted=body;return;}
  clearTimeout(clock);busy=true;
  try{now=await ask(body);}
  catch(e){
   if(away&&body.on===false)now={...now,on:false,state:'ready',url:'',said:'',link:''}; // The answer may not come back the way that was just closed.
   else if(!wanted){busy=false;draw();put('phoneState',reason(e,'請再試一次。'));el('phoneAgain').hidden=false;again(true);return;}
  }
  busy=false;if(wanted){const next=wanted;wanted=null;return act(next);}
  draw();again();
 }
 function again(lost=false){
  clearTimeout(clock);if(!lost&&STAYS.includes(now.state)||!dialog.open)return;
  clock=setTimeout(()=>document.hidden||!box.checkVisibility()?again(lost):void act(),4000); // A window that gets narrower folds the group away for a moment.
 }
 power.onchange=()=>void act({on:power.checked});
 el('phoneAgain').onclick=()=>void act({again:true});
 const address=el('phoneCopy');
 if(onPhone&&navigator.share)address.textContent='分享網址';
 else{address.replaceChildren();address.classList.add('inline-icon');setIcon(address,'複製網址',copyPath);}
 el('phoneCopy').onclick=()=>onPhone&&navigator.share?void navigator.share({title:document.title,url:now.url}).catch(()=>{}):void copy(now.url,'已複製網址。'); // Closing the sheet of the phone is no failure.
 // Away from the computer, ComfyUI cannot be reached. The ways to it stay, and say so.
 if(away){el('comfyHome').textContent='ComfyUI 首頁 ↗（只在電腦上打得開）';el('graphAway').hidden=false;}
 // What the workbench knows already, for the word beside the name of the group. This does not run Tailscale.
 const open=()=>ask().then(found=>{if(!now.state&&!busy){now=found;how();}},()=>{});
 setTimeout(open,8000);
 // What starts along with the workbench. The switch is only there when the settings file names something.
 const along=el('alongOn'),told=on=>{el('alongState').textContent=on?'下次啟動工作台時，會一起打開。':'下次啟動工作台時，不會一起打開。現在開著的不受影響。';};
 async function side(on){
  const r=await fetch('/api/start-with',{cache:'no-store',signal:AbortSignal.timeout(15000),...(on===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({on})})}),out=await r.json().catch(()=>({}));
  if(!r.ok)throw Error(out.error||'沒有存下，請再試一次。');
  el('alongPart').hidden=!out.there;along.checked=out.on;document.querySelector('label[for=alongOn]').textContent=out.test?'啟動時一起打開測試版':'啟動時一起執行設定檔裡的指令';told(out.on);
 }
 along.onchange=async()=>{const on=along.checked;along.disabled=true;try{await side(on);}catch(e){along.checked=!on;el('alongState').textContent=reason(e,'沒有存下，請再試一次。');}along.disabled=false;};
 return {open,look(){if(!power.disabled)draw();void act();side().catch(()=>{});}}; // While a press is under way, what it says stays.
})();
