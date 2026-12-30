// unsure: nobody knows whether it was sent. The library tells, so the message leads there.
function err(t='',unsure=false){el('error').textContent=t;if(unsure)el('error').append(btn('打開圖庫',()=>{err();studio.browse();},'text-action'));el('error').hidden=!t;}
let undoAction=null,placeMessage=()=>{}; // placeMessage: where a message goes now, see the composer.
let toastSince=0;
function hideToast(){
 const host=document.querySelector('#wordsDialog[open]')??document.querySelector('#picDialog[open],#imagePreview[open]')??document.querySelector('#diagnoseDialog[open]')??document.querySelector('.batch-dialog[open],#trainDialog[open],#styleDialog[open],#draftsDialog[open]')??document.body;if(el('toast').parentElement!==host)host.append(el('toast'));
 clearTimeout(toastTimer);el('toast').hidden=true;el('undoArchive').hidden=true;undoAction=null;}
// undo: true restores the last archived rows, a function undoes something else, or does what label says. again: it has been said, and only stays longer.
function toast(t,undo=false,label='復原',again=false){
 hideToast();undoAction=typeof undo==='function'?undo:null;
 el('toast').classList.remove('failed');el('toastText').setAttribute('role','status');el('toastClose').hidden=true;
 if(!again||el('toastText').textContent!==t)el('toastText').textContent=t;el('undoArchive').hidden=!undo;el('undoLabel').textContent=label;el('undoKey').hidden=!!undoAction;el('toast').hidden=false;placeMessage();
 // It lies on the picture of a phone, so it is short there: as long as it takes to read, or to change one's mind.
 toastSince=performance.now();toastTimer=setTimeout(hideToast,undo?finger.matches?5000:8000:finger.matches?Math.min(3600,1300+t.length*45):2600);
}
// Whoever goes on with something else has read it.
document.addEventListener('pointerdown',e=>{if(e.pointerType!=='mouse'&&!el('toast').hidden&&!el('toast').contains(e.target)&&performance.now()-toastSince>700)hideToast();},true);
// Failures stay until somebody closes them.
function toastError(t){
 hideToast();el('toast').classList.add('failed');el('toastText').setAttribute('role','alert');
 el('toastText').textContent=t;el('toastClose').hidden=false;el('toast').hidden=false;placeMessage();toastSince=performance.now()+800;
}
// Whether a failure stands there that came after this moment. What only went well does not take its place.
const failedSince=t=>!el('toast').hidden&&el('toast').classList.contains('failed')&&toastSince-800>=t;
el('toastClose').onclick=hideToast;
// A description without one of its phrases. The others keep their commas, and the end its full stop.
// Another phrase may hold the same words, so only a whole one is changed.
const swapped=(text,said,now)=>{let done=false;const out=text.replace(/[^，。；,;\n]+/g,p=>done||p.trim()!==said?p:(done=true,now));return done?out:text.replace(said,()=>now);};
const latin=text=>!/[\u4e00-\u9fff，。]/.test(text);
const without=(text,said)=>(text.match(/[^，。；,;\n]+[，。；,;\n]*/g)??[]).reduce((left,p)=>p.replace(/[，。；,;\n]+$/,'').trim()!==said?left+p:p.includes('\n')&&left&&!left.endsWith('\n')?left.replace(/[，；,; ]+$/,'')+'\n':left,'').trim().replace(/[，；,;]$/,latin(text)?'':'。');
// What is being read stays where it is, however much appears above it: the part that is typed in or pointed at, or the first one in view.
function holdPlace(box,parts,change){
 const {top,bottom}=box.getBoundingClientRect(),at=e=>e.getBoundingClientRect(),shown=e=>at(e).bottom>top&&at(e).top<bottom;
 const used=[':has(:is(input,textarea):focus)',':hover',':focus-within'].flatMap(s=>parts.filter(e=>e.matches(s))),all=box.scrollTop?parts:[];
 const held=used.find(shown)??all.find(e=>shown(e)&&at(e).top>=top)??all.find(shown),was=held&&at(held).top;
 change();if(held?.isConnected)box.scrollTop+=at(held).top-was;
}
function reason(e,offline){
 if(e?.name==='TimeoutError')return '等候工作台回應逾時。'+offline;
 if(e instanceof TypeError)return '連不上工作台。'+offline;
 return e?.message||offline;
}
let noticeEnds=0;
function hideNotice(){clearTimeout(noticeEnds);el('notice').hidden=true;el('noticeText').textContent='';el('noticeAction').onclick=null;}
function showNotice(text,label='',action=null,failed=false){
 el('notice').classList.toggle('failed',failed);el('noticeText').textContent=text;
 el('noticeAction').hidden=!action;el('noticeAction').textContent=label;
 el('noticeAction').onclick=action?()=>{hideNotice();action();}:null;
 el('notice').hidden=false;
 // On a phone it lies on the picture. What only tells something goes by itself.
 clearTimeout(noticeEnds);if(!failed&&matchMedia(PHONE).matches)noticeEnds=setTimeout(hideNotice,8000);
}
el('noticeClose').onclick=hideNotice;
