// A picture of a training that could not be read comes again by itself: after a second, then two, then four, and later every fifteen seconds.
// The workbench starts anew or a phone loses its network for a moment, and the address of the picture stays the same. So nothing else would ask for it again.
'use strict';
document.addEventListener('error',e=>{
 const img=e.target;if(img.localName!=='img'||!img.closest('#trainDialog,#picDialog')||!/^\/api\/training\//.test(img.getAttribute('src')??''))return;
 const src=img.getAttribute('src'),turn=img.dataset.again===src?Number(img.dataset.turn)+1:0;
 img.dataset.again=src;img.dataset.turn=turn;img.classList.add('unread'); // Grey until then, without the torn sign of the browser.
 const wait=Math.min(1000*2**turn,15000),later=()=>{
  if(!img.isConnected||img.getAttribute('src')!==src)return;
  if(!img.closest('dialog').open)return void setTimeout(later,wait); // Nobody looks at it now. It comes when the window is open again.
  img.removeAttribute('src');img.src=src;
 };
 setTimeout(later,wait);
},true);
document.addEventListener('load',e=>{const img=e.target;if(img.localName==='img'&&img.classList.contains('unread')){img.classList.remove('unread');delete img.dataset.again;delete img.dataset.turn;}},true);
