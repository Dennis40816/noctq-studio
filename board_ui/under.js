'use strict';
/* Brave on Android can show its bar at the bottom and still tell the page that this room is free: https://github.com/brave/brave-browser/issues/59940
   Whatever stands at the lower edge is behind the bar then. Every number that a page can ask for is wrong in the same way, only the height of the screen is not.
   Measured there on three phones: the screen is 92 to 93 px higher than the page when it is wrong, and 153 to 156 px when it is right. The bar has 63 px.
   All that stands at the lower edge uses --below, and all that is as high as the page uses --tall. */
// BEGIN PURE
// kept: what somebody chose, '1' or '0'. Without it the numbers decide. With a keyboard the page is far lower, and the bar is gone.
function roomUnder(screenHigh,pageHigh,kept){
 const less=screenHigh-pageHigh;
 return kept==='0'||less>300?0:kept==='1'||less>0&&less<125?64:0;
}
// END PURE
const noctqUnder=(()=>{
 const KEY='noctq.under',concerned=()=>!!navigator.brave&&/Android/.test(navigator.userAgent)&&!matchMedia('(display-mode: standalone)').matches&&!document.fullscreenElement;
 let room=0;
 const kept=()=>{try{return localStorage.getItem(KEY);}catch{return null;}};
 function set(px){if(px===room)return;room=px;document.documentElement.style.setProperty('--bar-below',px+'px');dispatchEvent(new Event('resize'));}
 const look=()=>{const box=document.getElementById('underBar'),mine=concerned();if(mine||room)set(mine?roomUnder(screen.height,innerHeight,kept()):0);if(box){box.checked=room>0;box.closest('label').hidden=!mine;}};
 look();addEventListener('resize',e=>{if(e.isTrusted)look();});document.addEventListener('fullscreenchange',look);document.addEventListener('visibilitychange',look);
 document.getElementById('underBar').onchange=e=>{try{localStorage.setItem(KEY,e.target.checked?'1':'0');}catch{}look();};
 return {set,room:()=>room,high:()=>innerHeight-room};
})();
