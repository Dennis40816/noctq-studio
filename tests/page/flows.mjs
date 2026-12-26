// One flow per process: node flows.mjs FLOW BOARD_PORT COMFY_PORT FOLDER
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {launch, sleep} from './driver.mjs';
import {serve} from './serve.mjs';
import {PHONES, OVERLAPS, SMALL} from './phones.mjs';

const [flow, board, comfy, folder, ollama, guest] = process.argv.slice(2);
// With NOCTQ_PAGE_AWAY a flow opens the page as a phone does: through the address of the private network, see serve.mjs. The computer itself uses HERE.
const HERE = `http://127.0.0.1:${board}/`, away = !!process.env.NOCTQ_PAGE_AWAY, way = away || ['away', 'both', 'apart', 'chat', 'carry', 'crossed', 'copies', 'asks', 'chosen', 'line2', 'twice'].includes(flow) ? await serve('my-pc.yak-bebop.ts.net', board) : null, HOME = away ? way.url : HERE;
const control = (values, port = comfy) => fetch(`http://127.0.0.1:${port}/control`, {method: 'POST', body: JSON.stringify(values)});
const shown = id => `!!document.querySelector('${id}')?.checkVisibility()`;
const shut = async () => {
  await p.run(`(()=>{window.hits=[];for(const type of ['pointerdown','pointerup','click','close'])addEventListener(type,e=>hits.push(type+' '+(e.target.id||e.target.className||e.target.nodeName)),true);})()`); // It stayed open three times on a busy computer. So a failure tells what the press reached.
  await p.click('#trainClose');
  await p.until(`!document.querySelector('#trainDialog').open`, 'the window of the training closes', 5000).catch(async e => { throw new Error(`${e.message}. The press reached ${await p.run('hits.join()')}`); });
};
const side = async tab => { await p.click(`#trainTabs [value=${tab}]`); await p.until(`document.querySelector('#trainDialog').dataset.tab==='${tab}'`); }; // The training window: its pictures, its run, and what it kept.
const text = id => `document.querySelector('${id}').textContent`;
// The window that brings a style in is open for whoever asked. A file of this device goes in there.
const upload = async (button, file) => { await p.click(button); await p.until(`document.querySelector('#importDialog').open`); await p.file('#importFile', [file]); };
// What the export window sends to the disk: the click on the link is caught, and the file is fetched instead.
const exported = async (look = async () => {}) => {
  await p.until(`document.querySelector('#packDialog').open&&!document.querySelector('#packGo').disabled`, 'the export window'); await tidy('the export window'); await look();
  await p.run(`(()=>{delete window.packed;HTMLAnchorElement.prototype.click=function(){window.packed=this.href;};})()`);
  await p.click('#packGo'); await p.until(`!!window.packed&&!document.querySelector('#packDialog').open`, 'the file is ready');
  return Buffer.from(await p.run(`(delete HTMLAnchorElement.prototype.click,fetch(packed)).then(r=>r.arrayBuffer()).then(b=>btoa(Array.from(new Uint8Array(b),x=>String.fromCharCode(x)).join('')))`), 'base64');
};
// The looks of one's own, as they are on the disk: {folder: [what 畫風.json says, its pictures]}.
const styles = path.join(folder, 'main', 'data', 'styles');
const disk = () => Object.fromEntries((fs.existsSync(styles) ? fs.readdirSync(styles) : []).filter(f => fs.existsSync(path.join(styles, f, '畫風.json'))).map(f => [f, [JSON.parse(fs.readFileSync(path.join(styles, f, '畫風.json'), 'utf8')), fs.readdirSync(path.join(styles, f, '畫風圖')).sort()]]));
// The page takes no new work for a moment after it sent some, also when that was done at once.
const finished = count => `data.jobs.filter(j=>j.status==='done').length>=${count}&&!data.active&&!isBusy()`;
let p;
// What a person presses first when a control stands behind another one: the panel to write in grows out of the bar, how it is drawn and the pictures have a place of their own in it,
// everything else is behind the round button, and the pictures are on the wall. Every press on the way is a real one, so a way that is lost is found here.
const wayTo = target => `(()=>{
  const t=${JSON.stringify(target)},by=id=>document.getElementById(id),seen=e=>!!e?.checkVisibility({visibilityProperty:true}),all=t.startsWith('text=')?[...document.querySelectorAll('button,summary,a,label')].filter(n=>n.textContent.trim()===t.slice(5)):[document.querySelector(t)],e=all.find(seen)??all[0];
  if(!e||e.closest('dialog')||document.querySelector('dialog[open]'))return '';
  const inside=(...ids)=>ids.some(id=>by(id).contains(e)&&by(id)!==e),home=studio?.home(),making=by('desktop').classList.contains('making'),back=seen(by('backToLook'))?'#backToLook':'';
  if(home&&(inside('canvasToolbar','about','reel','folderRow','refGrid','takeRow','stage')||e.matches('.bar>button,#newPicture,#toWall,#home,#modeEdit,#modeNew,#circleOpen,#backToLook')))return e.matches('#newPicture')?'':inside('refGrid','takeRow')||e.matches('#modeEdit,#modeNew,#circleOpen,#backToLook')?'#homeOn':'#homeAll'; // home is where a new one is written, and every picture is behind it
  if(inside('form')){
    if(!making&&!home)return prompt.value.trim()||slots[0]?seen(by('canvasEdit'))?'#canvasEdit':'':seen(by('newPicture'))?'#newPicture':'';
    if(inside('setBox')&&by('setBox').hidden)return '#setOpen';
    const page=inside('setBox')&&document.querySelector('#setBox .pop[open]'),over=page&&!page.contains(e)&&page.querySelector('.sheet-back');if(over&&seen(over))return '#'+page.id+' .sheet-back'; // another page of the settings lies over it
    if(inside('refGrid','takeRow')&&by('refGrid').classList.contains('folded')&&seen(by('addImage')))return '#addImage';
  }
  if(by('moreBox').contains(e)&&by('moreBox').hidden)return making?back:seen(by('moreOpen'))?'#moreOpen':'';
  if(making&&inside('nextRow','canvasToolbar','about','reel','folderRow'))return back;
  if(making&&e.matches('#newPicture')&&!seen(e))return back; // the keyboard has its place
  if(inside('reel')&&!seen(e)&&seen(by('toWall')))return '#toWall';
  if(inside('canvasToolbar')&&!seen(e)&&!e.hidden&&seen(by('bigOpen')))return '#bigOpen';
  let shut=null;for(let d=e.closest('details:not([open])');d;d=d.parentElement.closest('details:not([open])'))if(!d.querySelector(':scope>summary').contains(e)||d!==e.closest('details'))shut=d;const sum=shut?.querySelector(':scope>summary');
  if(sum&&!sum.contains(e)&&shut.id&&seen(sum))return '#'+shut.id+'>summary';
  return '';})()`;
function person(q) {
  const {click, type, hover} = q, under = target => `(()=>{const by=id=>document.getElementById(id),t=${JSON.stringify(target)},e=t.startsWith('text=')?null:document.querySelector(t);if(!e||document.querySelector('dialog[open]')||!studio?.home()||!by('setShade').checkVisibility()||by('setBox').contains(e))return false;const r=e.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return !!hit&&!e.contains(hit)&&(hit===by('setShade')||by('setBox').contains(hit));})()`; // the sheet of the settings lies on the rest of home
  const reach = async target => { if (await q.run(under(target)).catch(() => false)) { await q.key('Escape', 27); await sleep(250); } for (let n = 0; n < 5; n++) { const next = await q.run(wayTo(target)).catch(() => ''); if (!next) return; if (await q.run(under(next)).catch(() => false)) { await q.key('Escape', 27); await sleep(250); } await click(next); await sleep(60); } };
  // A page of the settings covers the row that opened it. A second press on that row is a press on its way back.
  const back = target => q.run(`(d=>d?.open&&d.querySelector('.sheet-back')?'#'+d.id+' .sheet-back':'')(document.querySelector(${JSON.stringify(/Menu>? ?summary$/.test(target) ? target : '#none')})?.parentElement)`);
  q.click = async target => { await reach(target); target = await back(target).catch(() => '') || target; return click(target); }; q.hover = async target => { await reach(target); return hover(target); };
  q.type = async (target, words) => {
    if (target !== '#prompt') await reach(target);
    else if (await q.run(`(()=>{if(document.querySelector('dialog[open]'))return false;if(studio.home()&&finger.matches)openSet(false);prompt.focus();return studio.home()&&document.activeElement!==prompt;})()`)) await click(target); // On a phone the keyboard comes with a press on the box.
    return type(target, words);
  };
  return q;
}
// One group of the settings, which are open.
const group = async id => { await p.click(`[aria-controls=${id}]`); await p.until(shown('#' + id)); };

// Every control that is on screen can be reached, and nothing makes the page scroll sideways.
// Where the picture lies. It changes only when the person does something.
const room = `(r=>[r.x,r.y,r.width,r.height].map(Math.round).join())(document.querySelector('#canvasSurface').getBoundingClientRect())`;
// The island at the top: a press opens its page, Escape closes it.
const isle = {
  open: async () => { await p.until(`document.querySelector('#isle').dataset.form==='pill'`, 'the island is closed'); await p.click('#runtimeOpen'); await p.until(shown('#isleSheet'), 'the page of the island'); await p.until(`!document.querySelector('.i-fly')`); },
  shut: async () => { await p.key('Escape', 27); await p.until(`!${shown('#isleSheet')}`, 'the page of the island is closed'); },
  press: async (deed, id = '') => { const key = `#isleSheet [data-act=${deed}]${id && `[data-id="${id}"]`}`; await p.until(`!!document.querySelector('${key}')`, deed + ' is there'); await p.click(key); },
  says: text('#isleSay'), told: text('#isleTell'), rest: `document.querySelector('#isle').hasAttribute('data-rest')` // Nothing goes on: only the sign of the card is left.
};
// The size that the island says while a picture is drawn is the one that comes. guess() notes it from now on, after a reload too, and guessed() compares.
const guess = async () => {
  const source = `setInterval(()=>{if(typeof island==='undefined'||!island)return;const j=data.jobs.find(j=>j.id===data.active),s=j&&island.shape(j);if(s?.exact)sessionStorage.setItem('said.'+j.id,s.w+'x'+s.h);},20)`;
  await p.send('Page.addScriptToEvaluateOnNewDocument', {source}); await p.run(source);
};
const guessed = async least => { const all = await p.run(`data.jobs.map(j=>[kindName(j),sessionStorage.getItem('said.'+j.id),j.result?.size?.join('x')]).filter(x=>x[1]&&x[2])`); assert.ok(all.length >= least, all.length + ' were seen while they were drawn'); assert.deepEqual(all.filter(([, a, b]) => a !== b), []); };
async function tidy(where) {
  await sleep(60);
  const bad = await p.run(`(()=>{
    const out=[],w=innerWidth,h=innerHeight,open=[...document.querySelectorAll('dialog[open]')],modal=open.find(d=>d.contains(document.elementFromPoint(w/2,h/2)))??open[0];
    if(document.documentElement.scrollWidth>w)out.push('page is '+document.documentElement.scrollWidth+' wide');
    for(const e of [...(modal??document).querySelectorAll('div,section,form,aside,main,nav,ul,ol'),...(modal?[modal]:[])]){
      if(e.scrollWidth<=e.clientWidth+1||!e.clientWidth||getComputedStyle(e).overflow!=='auto'||e.id==='maskViewport'||!e.checkVisibility())continue; // A strip that is meant to do so hides what is below it. An enlarged picture is moved around in its window.
      const right=e.getBoundingClientRect().left+e.clientWidth,wide=[...e.querySelectorAll('*')].filter(c=>c.getBoundingClientRect().right>right+1);
      out.push((e.id||e.className)+' scrolls sideways, '+e.scrollWidth+' in '+e.clientWidth+': '+wide.slice(0,4).map(c=>c.tagName+'#'+c.id+'.'+(c.className.baseVal??c.className)).join(' '));
    }
    for(const e of (modal??document).querySelectorAll('button,a,summary,select,input:not([type=file]),textarea')){
      if(!e.checkVisibility({visibilityProperty:true,opacityProperty:true}))continue;
      const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,name=(e.id||e.className||e.tagName)+' "'+(e.getAttribute('aria-label')||e.textContent.trim()).slice(0,16)+'"';
      if(r.width<2)continue;
      if(y<0||y>h)continue;                       // further down a scrolling list
      if(r.left<-1||r.right>w+1){let q=e.parentElement;while(q&&q.scrollWidth<=q.clientWidth+1)q=q.parentElement;if(!q||q===document.documentElement||q===document.body){out.push(name+' leaves the page');}continue;}
      if(e.tagName==='BUTTON'&&!e.querySelector('img')&&e.scrollWidth>e.clientWidth+2){const words=document.createRange();words.selectNodeContents(e);if(words.getBoundingClientRect().width>e.getBoundingClientRect().width+2&&e.dataset.odd!=='negative')out.push(name+' text is cut');} // The room for a finger is wider too, and shows nothing.
      const hit=document.elementFromPoint(x,y);
      if(hit?.closest('#toast')&&(e.closest('#jobs,#reel,.batch-grid,.tip')||e.closest('#homeRow')&&!document.querySelector('#history').hidden))continue; // a message may pass over the pictures and the notes
      if(hit?.closest('#toast')&&document.querySelector('#isle[data-form=page]')&&!e.closest('#isle'))continue; // the page of the island is open, and this lies behind it
      if(hit?.closest('#talkDown')&&e.closest('#talkLog'))continue;            // it lies over the end of the words, which move below it
      if(hit?.closest('#fan')&&!e.closest('#fan,.topbar'))continue; // it lies over the page while a group is looked through
      if(hit?.closest('.composer,#canvasToolbar,#reelAll,#reelTop')&&!e.closest('.composer,#canvasToolbar')&&e.closest('#desktop'))continue;
      if(hit?.closest('#newPicture')&&e.closest('#canvasSurface,#reel')&&document.querySelector('#desktop').scrollTop>0)continue; // and below the way home
      // the page scrolls on below the bar, and below the row above it
      if(hit?.closest('#tipBubble'))continue; // it is there while the mouse points at something
      if(hit?.closest('#trainCutRow')&&e.closest('#trainGrid'))continue; // the slider stays on top while its pictures scroll by
      if(hit?.closest('#artOwnRow')&&e.closest('#artFields')){ // the row of an own style stays at the bottom while the fields scroll by. Each of them has to come out from under it.
        const list=e.closest('.arts'),was=list.scrollTop;e.scrollIntoView({block:'nearest',behavior:'instant'});
        const b=e.getBoundingClientRect(),free=e.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2));list.scrollTop=was;
        if(free)continue;
      }
      if(e.matches('.tile-count')&&getComputedStyle(e).pointerEvents==='none'&&e.parentElement.contains(hit))continue; // for a finger the number is part of its picture
      if(hit?.closest('#setEnd')&&e.closest('#setBox')){ // the button stays at the bottom while the settings scroll by, and each of them has to come out from under it
        const list=e.closest('#setBox'),was=list.scrollTop;list.scrollTop=list.scrollHeight;
        const b=e.getBoundingClientRect(),free=e.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2));list.scrollTop=was;
        if(free)continue;
      }
      const panel=hit?.closest('.side,.history,.sheet,.drawer,#about.open,#styleAnswer,#isleSheet,#isleShade,#setShade'); // The closed island is none of them. It covers nothing.
      if(hit&&!e.contains(hit)&&!hit.contains(e)&&!(panel&&!panel.contains(e))){
        let q=e.parentElement,clipped=false;while(q){const b=q.getBoundingClientRect();if(getComputedStyle(q).overflowY!=='visible'&&(y<b.top||y>b.bottom||x<b.left||x>b.right))clipped=true;q=q.parentElement;}
        if(!clipped)out.push(name+' is under '+hit.tagName+'#'+hit.id+'.'+hit.className);
      }
    }
    return out})()`);
  assert.deepEqual(bad, [], where);
}
// The same page on phones, upright and turned, and with a finger: nothing lies on top of anything else. Afterwards it is as large as before.
async function phones(where) {
  const [w, h] = await p.run('[innerWidth,innerHeight]'), bad = [];
  for (const [width, height] of PHONES) {
    await p.phone(width, height); await sleep(120);
    bad.push(...[...await p.run(OVERLAPS), ...await p.run(SMALL)].map(x => `${width}x${height}: ${x}`));
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `phones-${where.replaceAll(' ', '-')}-${width}x${height}.png`));
    // The letters of the phone are set larger, and the page follows them.
    await p.run(`document.documentElement.style.setProperty('text-size-adjust','130%')`); await sleep(120);
    bad.push(...(await p.run(OVERLAPS)).map(x => `${width}x${height} with large letters: ${x}`));
    await p.run(`document.documentElement.style.removeProperty('text-size-adjust')`); await sleep(60);
  }
  await p.touch(false); await p.size(w, h); await sleep(60);
  assert.deepEqual(bad, [], where + ' on phones');
}
// With a finger every list comes to its end, and what stands there is on the screen. Nothing that has to be read or pressed is cut off below.
const LONG = '一位成年女子坐在窗邊的木椅上，午後的陽光從左邊照進來。'.repeat(28);
const FRONT = `[...document.querySelectorAll('#moreBox')].find(e=>e.checkVisibility())??[...document.querySelectorAll('.pop[open]>.sheet')].filter(e=>e.checkVisibility()).at(-1)??[...document.querySelectorAll('.side,.history,#desktop>#styleAnswer')].find(e=>e.checkVisibility())??document.body`; // An open sheet lies over the page, and a push beside it closes it. So does a panel.
const SCROLLS = `(()=>{const w=innerWidth,h=innerHeight,open=[...document.querySelectorAll('dialog[open]')],root=open.find(d=>d.contains(document.elementFromPoint(w/2,h/2)))??open.at(-1)??${FRONT};
  const over=e=>/auto|scroll/.test(getComputedStyle(e).overflowY)&&e.scrollHeight>e.clientHeight+1,out=[];window.lists=[];
  for(const e of [root,...root.querySelectorAll('*')]){
    if(!over(e)||e.clientHeight<30||!e.checkVisibility({visibilityProperty:true}))continue;
    const r=e.getBoundingClientRect(),l=Math.max(0,r.left),t=Math.max(0,r.top),b=Math.min(h,r.bottom),right=Math.min(w,r.right);let at=null;
    for(const fx of [.5,.2,.8,.05,.95])for(let y=b-14;y>t+14&&!at;y-=9){const x=l+(right-l)*fx;let q=document.elementFromPoint(x,y);if(e.id==='desktop'&&q?.closest('.composer,#canvasToolbar,.batch-strip,#toWall,#reelAll,#reelTop'))continue;while(q&&!over(q))q=q.parentElement;if(q===e)at=[x,y,t+12];}
    if(at){window.lists.push(e);out.push([e.id||e.className||e.tagName,...at]);}
  }return out})()`;
const FINGER = n => `(()=>{const e=window.lists[${n}],r=e.getBoundingClientRect(),l=Math.max(0,r.left),t=Math.max(0,r.top),b=Math.min(innerHeight,r.bottom),right=Math.min(innerWidth,r.right),over=e=>/auto|scroll/.test(getComputedStyle(e).overflowY)&&e.scrollHeight>e.clientHeight+1;let far=null;
  for(const fx of [.5,.2,.8,.05,.95])for(let y=b-14;y>Math.max(t+14,far?.[1]??0);y-=9){const x=l+(right-l)*fx;let q=document.elementFromPoint(x,y);if(e.id==='desktop'&&q?.closest('.composer,#canvasToolbar,.batch-strip,#toWall,#reelAll,#reelTop'))continue;while(q&&!over(q))q=q.parentElement;if(q===e){far=[x,y,t+12];break;}}return far})()`; // Where it has the longest way. What stands still over the page moves nothing.
const LEFT = n => `(()=>{const e=window.lists[${n}],w=innerWidth,h=innerHeight,r=e.getBoundingClientRect(),out=[],rest=Math.round(e.scrollHeight-e.clientHeight-e.scrollTop);
  if(rest>2)out.push('stops '+rest+' px before its end');if(r.bottom>h+1)out.push('ends '+Math.round(r.bottom-h)+' px below the screen');
  if(e.tagName!=='TEXTAREA'){const last=[...e.querySelectorAll('button,a,summary,select,input,textarea,p,span,h2,h3,small,li,label,img')].filter(q=>q.checkVisibility({visibilityProperty:true,opacityProperty:true})&&q.getBoundingClientRect().height>6&&q.getBoundingClientRect().width>6&&!q.closest('.visually-hidden')&&!(e.id==='desktop'&&q?.closest('.composer,#canvasToolbar,.batch-strip,#toWall,#reelAll,#reelTop')))
    .map(q=>[q,q.getBoundingClientRect()]).filter(([,b])=>b.right>0&&b.left<w).sort((a,b)=>b[1].bottom-a[1].bottom)[0];
    if(last){const [q,b]=last,name=(q.id||q.className||q.tagName)+' "'+(q.textContent||q.ariaLabel||'').trim().slice(0,14)+'"';if(b.bottom>Math.min(h,r.bottom)+1)out.push(name+' ends '+Math.round(b.bottom-Math.min(h,r.bottom))+' px too low');
      else{const hit=document.elementFromPoint(b.left+b.width/2,b.bottom-Math.min(6,b.height/2));if(hit&&!q.contains(hit)&&!hit.contains(q)&&(!e.contains(hit)||e.id==='desktop'&&hit.closest('.composer,#canvasToolbar')))out.push(name+' is behind '+(hit.id||hit.className||hit.tagName));}}}
  return out})()`;
const LOST = `(()=>{const w=innerWidth,h=innerHeight,open=[...document.querySelectorAll('dialog[open]')],root=open.find(d=>d.contains(document.elementFromPoint(w/2,h/2)))??open.at(-1)??${FRONT},out=[];
  for(const e of root.querySelectorAll('button,a,summary,select,input:not([type=file]),textarea,p,h2,h3,small,li,label,img')){
    if(!e.checkVisibility({visibilityProperty:true,opacityProperty:true})||e.closest('.visually-hidden,#glow,#canvasFrame,.image-preview-frame,.compare-track,#aspectRow,#sizeRow'))continue;
    const r=e.getBoundingClientRect(),name=(e.id||e.className.baseVal||e.className||e.tagName)+' "'+(e.textContent||e.ariaLabel||'').trim().slice(0,14)+'"';if(r.width<6||r.height<6)continue;
    let b=r.bottom,right=r.right,lost='';
    for(let q=e.parentElement;q;q=q.parentElement){const s=getComputedStyle(q),c=q.getBoundingClientRect();
      if(/auto|scroll/.test(s.overflowY)&&/auto|scroll/.test(s.overflowX)){lost='';b=right=-1e9;break;}
      if(/auto|scroll/.test(s.overflowY)){b=-1e9;}else if(/hidden|clip/.test(s.overflowY)&&b>c.bottom+4&&b>0)lost='is cut '+Math.round(b-c.bottom)+' px below by '+(q.id||q.className||q.tagName);
      if(/auto|scroll/.test(s.overflowX)){right=-1e9;}else if(/hidden|clip/.test(s.overflowX)&&right>c.right+4&&right>0)lost='is cut '+Math.round(right-c.right)+' px on the right by '+(q.id||q.className||q.tagName);
      if(lost)break;if(s.position==='fixed'||q===root)break;}
    if(!lost&&b>h+2)lost='ends '+Math.round(b-h)+' px below the screen and nothing scrolls';if(!lost&&(right>w+2||right>-1e8&&r.left<-2&&r.right>0))lost='leaves the screen at the side';
    if(!lost&&e.matches('button,summary')&&!e.querySelector('img')&&e.scrollWidth>e.clientWidth+2){const words=document.createRange();words.selectNodeContents(e);if(words.getBoundingClientRect().right>r.right-1)lost='has more words than room';}
    if(lost&&getComputedStyle(e).webkitLineClamp==='none')out.push(name+' '+lost);
  }return [...new Set(out)].slice(0,12)})()`;
async function ends(where, sizes = [[390, 844], [412, 700], [360, 640], [300, 560], [844, 390]]) {
  const bad = [], [w, h] = await p.run('[innerWidth,innerHeight]'), hand = fingersOf(p);
  for (const [width, height] of sizes) {
    await p.phone(width, height); await sleep(150);
    const said = x => bad.push(`${where} ${width}x${height}: ${x}`), lists = await p.run(SCROLLS);
    for (const x of await p.run(LOST)) said(x);
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `ends-${where.replaceAll(' ', '-')}-${width}x${height}-0.png`));
    for (const [n, [name]] of lists.entries()) {
      await p.run(`window.lists[${n}].scrollTop=0`); await hand.frame();
      if (await p.run(`(e=>e.scrollHeight>e.clientHeight*9&&(e.scrollTop=e.scrollHeight-e.clientHeight*4))(window.lists[${n}])`)) await hand.frame(); // Of a very long list only the last part goes by hand.
      let was = -1, still = 0;
      for (let i = 0; i < 70 && still < 3; i++) {
        const at = await p.run(FINGER(n)); if (!at) { said(name + ' cannot be reached with a finger'); break; }
        const [x, y, top] = at; await hand.push([x, y], [x, Math.max(top, y - 520)]); const now = await p.run(`window.lists[${n}].isConnected?window.lists[${n}].scrollTop:-9`); if (now === -9) { said(name + ' was built anew under the finger'); break; } still = now === was ? still + 1 : 0; was = now; }
      await sleep(80); for (const l of await p.run(LEFT(n))) said(name + ' ' + l);
      if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `ends-${where.replaceAll(' ', '-')}-${width}x${height}-${n + 1}.png`));
    }
  }
  await p.touch(false); await p.size(w, h); await sleep(60);
  return bad;
}
// What a walk through the phone page finds, one place after the other. Whatever cannot be opened is a finding too.
const walk = () => {
  const bad = [], began = Date.now(), tell = (...found) => { for (const x of found) console.log(`${Math.round((Date.now() - began) / 1000)} s: ${x}`); bad.push(...found); }; // Told at once, for a flow that takes too long is ended.
  return {bad, tell, see: async (where, sizes) => tell(...await ends(where, sizes)), step: async (name, f) => { try { await f(); } catch (e) { tell(name + ' did not go on: ' + e.message.slice(0, 300)); await p.key('Escape', 27); } console.log(`${Math.round((Date.now() - began) / 1000)} s: after ${name}`); }};
};
// Around the bar and below it the page looks the same with pictures and without them: nobody sees a strip of one there. In the middle of the wall and at its end.
async function aside(tell, where) {
  const look = async () => (await p.send('Page.captureScreenshot', {format: 'png', clip: {...await p.run(`(r=>({x:0,y:r.top,width:innerWidth,height:innerHeight-r.top}))(document.querySelector('#nextRow').getBoundingClientRect())`), scale: 1}})).data;
  await p.until(`[...document.querySelectorAll('#reel .tile img')].slice(0,9).every(i=>i.naturalWidth>0)`, 'the wall has its pictures'); await p.run(`hideToast()`); await sleep(100);
  for (const down of [0, 333, 1e6]) {
    await p.run(`desktop.scrollTop=${down}`); await sleep(200); const has = await look(), all = `document.querySelectorAll('#reel,#folderRow,#canvasSurface,#about,#reelMore').forEach(e=>e.style.`;
    await p.run(`${all}opacity='0')`); await sleep(60); const none = await look(); await p.run(`${all}opacity='')`);
    if (has !== none) tell(`${where}: a part of a picture shows around the bar, ${down} px down`);
  }
  await p.run(`desktop.scrollTop=0`);
}
// Three weights: 400 explains, 450 is read or pressed, 600 names something. Every letter on the screen has one of them, and none comes from the font without them.
async function weights(where) {
  const all = `[...(document.querySelector('dialog[open]')??document).querySelectorAll('*')].filter(e=>e.checkVisibility()).map(e=>getComputedStyle(e))`;
  assert.deepEqual(await p.run(`[...new Set(${all}.flatMap(s=>[s.fontWeight,...(/JhengHei/.test(s.fontFamily)?['JhengHei']:[])]))].filter(w=>!['400','450','600'].includes(w))`), [], 'three weights: ' + where);
}
// What a hand does on a phone: one press, two fingers that go somewhere, one that moves or pushes. And where a picture lies, with its middle, its size and how many pixels it has.
const fingersOf = p => {
  const touch = (type, ...points) => p.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y], id) => ({x, y, id}))}), frame = () => p.run('new Promise(f=>requestAnimationFrame(()=>requestAnimationFrame(f)))');
  return {
    touch, frame, press: at => Promise.all([touch('touchStart', at.slice(0, 2)), touch('touchEnd')]), // At once, or it is a long press on a busy computer.
    box: e => p.run(`(r=>[r.x+r.width/2,r.y+r.height/2,r.width,r.height])(document.querySelector(${JSON.stringify(e)}).getBoundingClientRect())`),
    lie: e => p.run(`(()=>{const e=document.querySelector(${JSON.stringify(e)}),r=e.getBoundingClientRect(),k=Math.min(r.width/e.naturalWidth,r.height/e.naturalHeight);return [r.x+r.width/2,r.y+r.height/2,e.naturalWidth*k,e.naturalHeight*k,e.naturalWidth]})()`),
    pinch: async (a, b, a2, b2, end = true) => { // The second finger comes a little later, as from a hand.
      const at = i => [[a, a2], [b, b2]].map(([from, to]) => from.map((v, k) => v + (to[k] - v) * i / 8)); await touch('touchStart', a); await sleep(20); await touch('touchStart', a, b); for (let i = 1; i <= 8; i++) await touch('touchMove', ...at(i)); await frame(); if (end) { await touch('touchEnd'); await sleep(60); }
    },
    push: async (a, b, away = false) => { // away: it leaves the screen while it still moves. Its own times count then, however busy the computer is.
      const from = Date.now() / 1000, put = (type, i) => p.send('Input.dispatchTouchEvent', {type, timestamp: from + i * .016, touchPoints: type === 'touchEnd' ? [] : [{x: a[0] + (b[0] - a[0]) * i / 8, y: a[1] + (b[1] - a[1]) * i / 8, id: 0}]}); await put('touchStart', 0); for (let i = 1; i <= 8; i++) await put('touchMove', i); if (!away) await frame(); await (away ? put('touchEnd', 9) : touch('touchEnd')); await sleep(60);
    }
  };
};
// On a phone the large picture comes alone. A touch brings what can be done with it.
const touched = async () => { assert.equal(await p.run(`imagePreview.classList.contains('bare')`), true, 'the picture alone'); await fingersOf(p).press(await p.run('[innerWidth/2,innerHeight/2]')); await p.until(`!imagePreview.classList.contains('bare')`, 'a touch brings the deeds'); await sleep(200); };
// By finger to the diagnosis of the picture: its menu, and the deed in there. menu: what to look at while the menu is open.
const diagnosis = async (tap, menu = async () => {}) => { await p.until(`(e=>{const r=e.getBoundingClientRect(),at=[r.x,r.y].join(),still=e.was===at;e.was=at;return still&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})(document.querySelector('#deeds>summary'))`, 'the menu of the picture lies still and free'); await tap('#deeds>summary'); await p.until(shown('#canvasDiagnose'), 'the diagnosis is in the menu of the picture'); await sleep(150); await menu(); if (!await p.run(shown('#canvasDiagnose'))) await tap('#deeds>summary'); await tap('#canvasDiagnose'); await p.until(`document.querySelector('#diagnoseDialog').open`, 'the window of the diagnosis'); assert.equal(await p.run(`document.querySelector('#deeds').open`), false, 'the menu makes way'); };
// What the menu of the picture offers.
const deeds = `[...document.querySelectorAll('#deeds :is(.way,.deed)')].filter(x=>x.checkVisibility()).map(x=>x.id)`;
// A new training with these pictures. From then on it runs as window.run says, and nothing is really trained. Returns the folder of its trial pictures.
async function training(...files) {
  await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(shown('#trainName'));
  await p.type('#trainName', '厚塗人物'); await p.click('text=建立'); await p.until(`${text('#trainGo')}==='加入圖片'`);
  await p.file('#trainFile', files.map(name => path.join(folder, name))); await p.until(`document.querySelectorAll('.train-card').length===${files.length}`);
  await p.run(`(()=>{const every=window.setInterval;window.setInterval=(f,ms)=>every(f,ms===15000?50:ms);
    const real=window.fetch;window.fetch=async(u,...r)=>{
    const a=await real(u,...r);if(!window.run||!decodeURIComponent(u).endsWith('/api/training/厚塗人物')||!a.ok)return a;
    const x=await a.json(),{results,scenes,next,...run}=window.run;return Response.json({...x,run:{going:true,failed:false,stopping:false,...run,elapsed:run.elapsed??Date.now()/1000-run.began,...(run.since?{spent:Date.now()/1000-run.since}:{})},...(results?{results}:{}),...(scenes?{scenes}:{}),...(next?{next}:{})});};})()`);
  const trials = path.join(folder, 'main', 'data', 'style-training', '厚塗人物', '試畫'); fs.mkdirSync(trials, {recursive: true}); return trials;
}
// The nth newest picture, from the strip. A picture behind the cover of its group is one press further.
async function strip(n) {
  if (await p.run('studio.home()')) await p.click('#homeAll');
  const [id, cover] = await p.run(`(()=>{const j=data.jobs[${n}];return [j.id,document.querySelector('#reel [data-family="'+familyOf(j)+'"] .tile').dataset.job===j.id]})()`);
  if (cover) return p.click(`#reel .tile[data-job="${id}"]`);
  await p.click(`#reel .tile-slot:has([data-job="${await p.run(`document.querySelector('#reel [data-family="'+familyOf(data.jobs[${n}])+'"] .tile').dataset.job`)}"]) .tile-count`);
  await p.until(shown('#fan')); await p.click(`#fan [data-id="${id}"]`);
}
// Opened anew the page is at home. One press leads to all pictures.
const pictures = async (url = HOME) => { await p.go(url); await p.click('#homeAll'); await p.until('!studio.home()', 'all pictures'); };
async function send(words) {
  if (words) await p.type('#prompt', words);
  await p.until(`!document.querySelector('#submit').disabled`, 'the picture can be sent');
  await p.click('#submit');
}
async function make(words, count = 1) {
  const before = await p.run(`data.jobs.filter(j=>j.status==='done').length`);
  await send(words);
  await p.until(finished(before + count), 'picture for ' + words);
  await p.until(`${shown('#canvasPhoto')}&&document.querySelector('#canvasPhoto').naturalWidth>0`, 'the picture is on the canvas');
}
// A change of the picture that is there.
const make2 = async words => { await p.click('#canvasEdit'); await make(words); };

// Two sentences can wait: one on home, and one with the picture that it changes. This goes to the one that is there.
const toWords = async x => { if (await x.run(`!prompt.value&&!!studio.box().text`)) await x.click(await x.run('studio.home()') ? '#homeOn' : '#newPicture'); };
// Home, with nothing in either of them. Each press is one that a person has.
const fresh = async x => {
  if (!await x.run('studio.home()')) await x.click('#newPicture'); await x.until('studio.home()'); if (await x.run('!!prompt.value')) await x.click('#promptClear');
  if (await x.run(`!!studio.waiting()`)) { await x.click('#homeOn'); await x.until('!studio.home()'); if (await x.run('!!prompt.value')) await x.click('#promptClear'); if (await x.run('ownPhoto(slots[0])')) await x.click('#rm1'); else await x.click('#newPicture'); await x.until('studio.home()'); }
};
// The phone beside the computer: a page at the address of the private network, so it keeps things of its own. p is the computer.
async function pair(name) {
  await p.send('Emulation.setFocusEmulationEnabled', {enabled: true}); const q = person(await browser.page(390, 844, true)); await q.phone(390, 844); await q.go(way.url);
  assert.deepEqual([await p.run('document.visibilityState'), await q.run('document.visibilityState')], ['visible', 'visible'], 'both are looked at');
  const box = x => x.run('prompt.value||studio.box().text'), shots = process.env.NOCTQ_PAGE_SHOTS;
  return {q, box,
    look: async (what, phone = q) => { if (!shots) return; await sleep(250); await p.shot(path.join(shots, `${name}-${what}-computer.png`)); await phone.shot(path.join(shots, `${name}-${what}-phone.png`)); },
    same: (x, words, what) => x.until(`[prompt.value,studio.box().text].includes(${JSON.stringify(words)})`, what, 15000).catch(async e => { throw Error(e.message + `. In its box: ${await box(x)}. Stored: ${JSON.stringify(await drafts())}. It knows: ${await x.run('JSON.stringify(Object.entries(localStorage).filter(([k])=>k.startsWith("noctq.draft.")))')}`); }),
    more: async (x, words) => { await toWords(x); await x.run(`prompt.focus();prompt.setSelectionRange(prompt.value.length,prompt.value.length)`); await x.send('Input.insertText', {text: words}); },
    open: async () => (await drafts()).length};
}
// What the workbench has: every sentence that was not sent.
const drafts = async () => (await (await fetch(HERE + 'api/shared')).json()).drafts.filter(d => d.body);
const until = async (f, what, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await f().catch(() => false)) return; throw Error('never happened: ' + what + ', stored: ' + JSON.stringify(await drafts().catch(() => null))); };
// The workbench ends hard, or starts again, see test_page.py.
const workbench = async what => { const note = path.join(folder, what); fs.writeFileSync(note, ''); for (let n = 0; fs.existsSync(note); n++) { if (n > 600) throw Error('the workbench did not ' + what); await sleep(50); } };
// Everything that is wrong is told at the end, so that one mistake does not hide the next.
function claims() {
  const wrong = [];
  return {claim: (good, what, seen = '') => { if (!good) { wrong.push(what + ': ' + JSON.stringify(seen)); console.error('claim: ' + wrong.at(-1)); } }, end: () => assert.deepEqual(wrong, [])};
}
const posts = (at, body) => p.run(`fetch('${at}',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:${JSON.stringify(JSON.stringify(body))}}).then(r=>r.status)`);
// A circle on the base picture.
const circle = async q => {
  await q.run(`studio.make(true)`); await q.click('#regionPanel summary'); await q.click('#drawOpen'); await q.until(`document.querySelector('#drawDialog').open&&document.querySelector('#drawCanvas').width>0&&!document.querySelector('#drawPaint').disabled`); await sleep(300);
  await q.run(`document.querySelector('#drawPaint').click()`); const [left, top, wide, high] = await q.run(`(r=>[r.left,r.top,r.width,r.height])(document.querySelector('#drawCanvas').getBoundingClientRect())`); await q.drag([left + wide * .4, top + high * .4], [left + wide * .6, top + high * .6]);
  await q.until(`/可修改/.test(${text('#maskStats')})`); await q.click('#drawApply'); await q.until(`!document.querySelector('#drawDialog').open&&!!regionFile`);
};

const flows = {
  async gaps() {
    const {boxes, inspect} = await import('./gaps.mjs');
    const shots = process.env.NOCTQ_PAGE_SHOTS, failures = [];
    const press = q => p.run(`document.querySelector('${q}').click()`);
    const frames = () => p.run('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
    for (const [w, h, scale = 100] of [[412, 836], [360, 740], [412, 836, 130], [844, 390], [1440, 900]]) {
      const size = w + 'x' + h + (scale === 100 ? '' : '-large');
      if (w === 1440) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h);
      const start = async () => {
        await p.go(HOME);
        await p.run(`{document.documentElement.style.setProperty('text-size-adjust','${scale}%');}`);
        await frames();
      };
      const see = async (name, selector) => {
        const at = name + '@' + size;
        if (selector) await p.until(shown(selector), at, 4000);
        await frames();
        await p.run('for (const a of document.getAnimations()) if (Number.isFinite(a.effect.getComputedTiming().endTime)) a.finish()');
        if (['home', 'single', 'picture', 'pair'].includes(name)) await tidy(at);
        if (shots && ['styles', 'models', 'train-pics', 'wall'].includes(name)) await sleep(180);
        const sample = await p.run(`(${boxes})()`);
        sample.overlaps = await p.run(OVERLAPS);
        const result = inspect(sample);
        if (['home', 'single', 'picture'].includes(name) && h > w && scale === 100 && sample.scroll.some(x => x > 1)) {
          result.failures.push('scroll #desktop → viewport ' + sample.scroll.join(' / ') + ' px');
        }
        if (shots) {
          const file = path.join(shots, at);
          fs.writeFileSync(file + '.json', JSON.stringify({sample, result}));
          await p.shot(file + '.png');
        }
        for (const issue of result.failures) failures.push(at + ' ' + issue);
      };
      await start();
      await see('home', '#homeAll');
      await press('#setOpen'); await see('new', '#setBox');
      await press('#exampleMenu summary'); await see('advanced', '#exampleMenu .sheet');
      await p.run(`noctqPlaces.put([{things:[{name:'藍色花瓶'},{name:'白色盤子'},{name:'黃色檸檬',seen:'露出來的半顆'}]},{things:[{name:'木桌'},{name:'黑貓',how:'all'}]}]);noctqPlaces.open()`); await see('places', '#placesDialog'); await p.run('noctqPlaces.put([])');
      await start(); await press('#homeArt'); await see('styles', '#artMenu .sheet');
      await press('#artImport'); await see('files', '#importDialog');
      await start(); await press('#homeAll'); await p.until('studio.onWall()');
      await see('wall', '#bigOpen');
      await press('#bigOpen'); await p.until('document.querySelector("#canvasPhoto").naturalWidth>0');
      await see('picture', '#canvasPhoto');
      await press('#deeds summary'); await see('deeds', '#canvasInfo');
      await press('#canvasInfo'); await see('info', '#infoClose'); await press('#infoClose');
      await press('#canvasLarge'); await p.until('imagePreview.open'); await p.run("imagePreview.classList.remove('bare')");
      await see('zoom', '#imagePreviewPhoto'); await p.key('Escape', 27); await p.until('!imagePreview.open');
      await press('#canvasVersions'); await see('group', '.batch-dialog[open] .batch-card'); await p.key('Escape', 27);
      await press('#canvasDiagnose'); await see('diagnosis', '#diagnoseDialog'); await p.key('Escape', 27);
      await press('#canvasEdit'); await p.until(shown('#circleOpen'), 'region button', 3000); await press('#circleOpen');
      await p.until('document.querySelector("#drawBase").naturalWidth>0'); await see('region', '#drawDialog'); await press('#drawClose');
      await p.file('#file2', [path.join(folder, 'small.png')]); await p.until('!!slots[1]'); await p.run('document.activeElement.blur()');
      await see('pair', '#thumb2'); await press('#rm2'); await press('#rm1');
      await start(); await press('#homeAll'); await p.until('studio.onWall()');
      const one = '#reel .tile-slot:not(.stacked) .tile';
      await p.until(shown(one)); await press(one);
      await p.until('!studio.onWall() && document.querySelector("#canvasPhoto").naturalWidth > 0');
      await p.until('document.querySelector("#aboutMates").hidden', 'one picture without the batch strip');
      await see('single', '#canvasPhoto');
      await start(); await press('#historyToggle'); await see('library', '#jobs .job');
      await press('#historyClose'); await press('#wayFolders'); await see('folders', '#folderDialog');
      await start(); await press('#settingsOpen'); await see('settings', '#settingsDialog');
      await press('[aria-controls=modelBox]'); await p.until(shown('#modelFiles')); await see('models', '#modelBox');
      await p.run("document.querySelector('#modelFiles').scrollIntoView({block:'end',behavior:'instant'})"); await see('model-files', '#modelFiles');
      await start(); await press('#talkOpen'); await p.until(shown('#talkText')); await press('#talkNew');
      await control({answer: '試試把遠處的燈光畫成暖黃色。', pace: 0, delay: 0}, ollama);
      await p.type('#talkText', '這幅畫可以怎麼改？'); await press('#talkSend');
      await p.until("document.querySelector('.turn:last-child .answer')?.textContent.includes('暖黃色')");
      await p.run('document.activeElement.blur()'); await see('talk', '#talkSend'); assert.ok(await p.run(`(()=>{const at=[...document.querySelector('#talkForm>.row').children].filter(e=>e.checkVisibility()).map(e=>(r=>r.top+r.height/2)(e.getBoundingClientRect()));return Math.max(...at)-Math.min(...at)})()`) < 20, 'the buttons under the box of the conversation are one row'); await press('#talkClose');
      await start(); await see('closed', '#islePill'); await press('#runtimeOpen'); await see('island', '#isleSheet');
      await start(); await p.run("toast('提示詞已放回輸入框。')"); await see('message', '#toast');
      await press('#trainOpen'); await p.until(shown('#trainDialog'));
      if (w === 412 && scale === 100) {
        await p.until(shown('#trainName')); await p.type('#trainName', '厚塗人物'); await p.click('text=建立');
        await p.until(shown('#trainPc'));
        await p.file('#trainFile', ['photo.png', 'base.png'].map(x => path.join(folder, x)));
      }
      await p.until("document.querySelectorAll('.train-card').length===2");
      await press('#trainPc'); await see('picker', '#pickDialog .pick-list button'); await p.key('Escape', 27);
      await p.until('!document.querySelector("#pickDialog").open');
      for (const part of ['pics', 'words', 'learn']) {
        await press('#trainParts [value=' + part + ']'); await see('train-' + part, '#trainPictures');
      }
      for (const tab of ['run', 'pick']) {
        await press('#trainTabs [value=' + tab + ']'); await see('train-' + tab, '#trainDialog[data-tab=' + tab + ']');
      }
    }
    await p.phone(360, 740); await p.go(HOME); await p.run(`{document.documentElement.style.setProperty('text-size-adjust','130%');}`);
    await press('#talkOpen'); await p.until(shown('#talkText')); await frames();
    assert.ok(await p.run(`(()=>{const at=[...document.querySelector('#talkForm>.row').children].filter(e=>e.checkVisibility()).map(e=>(r=>r.top+r.height/2)(e.getBoundingClientRect()));return Math.max(...at)-Math.min(...at)})()`) < 20, 'the buttons under the box of the conversation are one row, also with large letters on a narrow phone');
    assert.deepEqual(failures, []);
  },
  // The phone and the computer at the same time. What is begun on the one goes on at the other, and nobody's words are touched while he types.
  async both() {
    const {q, look, same, more, box, open} = await pair('both'), says = `[...document.querySelectorAll('#draftSay')].map(e=>e.hidden?'':e.querySelector('span').textContent).join()`;
    // Begun on the phone. The computer shows it without a panel, a cursor or a step of the page.
    const still = `[document.activeElement.id,${shown('#form')},document.querySelector('#desktop').dataset.view,scrollY]`, before = await p.run(still);
    await q.type('#prompt', 'a red boat on a quiet lake'); await same(p, 'a red boat on a quiet lake', 'the computer has the words of the phone'); await look('begun');
    assert.deepEqual(await p.run(still), before, 'nothing else moved'); assert.deepEqual([await p.run(says), await q.run(says)], ['', ''], 'nobody says anything about it'); await tidy('a sentence from the phone');
    // It goes on at the computer, with other choices, and the phone follows.
    await more(p, ', in the morning mist'); await p.run(`{const x=document.querySelector('#candidateCount');x.value='2';x.dispatchEvent(new Event('input',{bubbles:true}));}`); await p.pick('#aspect', '1:1');
    await same(q, 'a red boat on a quiet lake, in the morning mist', 'the phone has the words of the computer'); await q.until(`quantity.value==='2'&&wantedAspect==='1:1'`, 'and the choices'); await look('on');
    // The cursor stands in the box of the one that only looks. It stays between the same letters.
    await sleep(3200); await p.run(`prompt.focus();prompt.setSelectionRange(10,10)`); await q.run(`prompt.focus();prompt.setSelectionRange(0,0)`); await q.send('Input.insertText', {text: 'Oil painting: '}); await same(p, 'Oil painting: a red boat on a quiet lake, in the morning mist', 'also with a cursor in the box');
    assert.deepEqual(await p.run(`[prompt.selectionStart,document.activeElement.id]`), [24, 'prompt'], 'behind the same letter');
    // His own last words are one press away.
    await p.until(shown('#promptBack'), 'the way back');
    // Sent at the computer: the box of the phone is empty, and it says why.
    await p.run(`quantity.value='1';quantity.oninput()`); await p.until(`!document.querySelector('#submit').disabled`); await p.click('#submit'); await q.until(`prompt.value===''&&/「.+」已經從電腦送出了/.test(${text('#toast')})`, 'the phone knows that it was sent'); await look('sent'); await p.until(finished(1)); await q.until(finished(1));
    assert.equal(await open(), 0, 'nothing waits'); await sleep(600); assert.deepEqual([await box(p), await box(q)], ['', '']);
    // A photo and a circle on the phone. Sent at the computer, the job has both.
    await fresh(q); await q.file('#file1', [path.join(folder, 'small.png')]); await q.until(shown('#thumb1'), 'the photo'); await circle(q); await q.type('#prompt', 'make this part green');
    await same(p, 'make this part green', 'the words'); await p.until(`!!slots[0]?.file&&!!regionFile&&document.querySelector('#thumb1').naturalWidth===800`, 'the photo and the circle'); assert.deepEqual([await p.run(`noctqShared.pictures.name(regionFile)`), await p.run(`noctqShared.pictures.name(slots[0].file)`)], [await q.run(`noctqShared.pictures.name(regionFile)`), await q.run(`noctqShared.pictures.name(slots[0].file)`)], 'they are the same pictures');
    // The computer looks at a finished picture, which has no words yet. The line in the panel leads to the photo.
    await p.click('#canvasEdit'); await p.click('#apartBack'); await look('photo'); await tidy('a photo from the phone'); await p.click('#submit'); await p.until(finished(2)); const job = await p.run(`(({prompt,reference_url,options})=>[prompt,!!reference_url,!!options.region_mask])(data.jobs[0])`); assert.deepEqual(job, ['make this part green', true, true]);
    await q.until(`prompt.value===''&&!slots[0]&&!regionFile`, 'the phone has let go of all of it'); assert.equal(await open(), 0, 'the photo that stays for a second sentence is no draft'); assert.equal(await p.run(`!!slots[0]?.file||previous?.id===data.jobs[0].id`), true, 'where it was sent the next change goes on');
    // A finished picture is the base. The other one gets it too, and a second picture.
    await fresh(p); await p.run(`studio.show(data.jobs[1])`); await p.click('#canvasEdit'); await p.type('#prompt', 'make the boat blue'); await same(q, 'make the boat blue', 'the words for a finished picture'); assert.equal(await q.run(`(d=>d.previous?.id===data.jobs[1].id&&!!d.slots[0])(studio.box('change'))`), true, 'and what they are for');
    await p.file('#file2', [path.join(folder, 'photo.png')]); await q.until(`!!slots[1]?.file`, 'the second picture'); await q.run(`studio.make(true)`); await look('base'); await q.click('#rm2'); await p.until(`!slots[1]`, 'taken away on the phone, it is gone here'); assert.equal(await p.run(`previous?.id===data.jobs[1].id`), true);
    // Cleared on one, it can come back on the other.
    await sleep(3200); await q.click('#promptClear'); await p.until(`prompt.value===''&&/「make the boat bl.*」在手機上清掉了/.test(${text('#toast')})`, 'cleared on the phone'); await look('cleared'); await p.click('#undoArchive'); await same(q, 'make the boat blue', 'and brought back at the computer');
    // Both write at once. Neither loses a letter, both are told, and one press exchanges the two.
    await sleep(3200); await p.run(`window.held=noctqShared.sync;prompt.focus()`); await q.run(`prompt.focus()`);
    await Promise.all([p.send('Input.insertText', {text: ' COMPUTER'}), q.send('Input.insertText', {text: ' PHONE'})]);
    await p.until(`!document.querySelector('#draftSay').hidden`, 'the computer knows of the other one'); await q.until(`!document.querySelector('#draftSay').hidden`, 'and the phone');
    const [mine, his] = [await box(p), await box(q)]; assert.match(mine, /COMPUTER/); assert.match(his, /PHONE/); assert.equal(await open(), 2, 'both are stored'); assert.match(await p.run(says), /還有 1 句沒送出/); await look('two'); await tidy('two sentences');
    await p.click('#draftSay button'); await p.until(`document.querySelector('#draftsDialog').open&&document.querySelectorAll('#draftsList li').length===1`, 'the list'); await look('list'); await tidy('the list of what was not sent'); await p.click('#draftsList .draft-use'); await p.until(`prompt.value===${JSON.stringify(his)}`, 'the other one is in the box'); assert.equal(await open(), 2); assert.equal(await box(q), his, 'the phone keeps its own');
    await p.click('#undoArchive'); await p.until(`prompt.value===${JSON.stringify(mine)}`, 'and back');
    await p.click('#draftSay button'); await p.click('#draftsList .icon'); await p.until(shown('#draftsList .dropped .text-action'), 'the last one is cleared, and its row has the way back'); await p.click('#draftsDialog .image-preview-close'); await q.until(`prompt.value===''||document.querySelector('#draftSay').hidden===false`, 'the phone hears of it');
    // The answer to 送出 is lost. The job has ended the sentence, so both boxes are empty and say so.
    await fresh(p); await fresh(q); await sleep(3500); await q.type('#prompt', 'a quiet harbour'); await same(p, 'a quiet harbour', 'both have it'); way.lose('POST /api/jobs'); await q.click('#submit'); await q.until(`${shown('#error')}`, 'the phone is not sure'); assert.equal(await box(q), 'a quiet harbour', 'at first the words stay');
    await q.until(`prompt.value===''&&/剛才那句已經送出了/.test(${text('#toast')})&&!${shown('#error')}`, 'then it knows'); await p.until(`prompt.value===''`); assert.equal(await open(), 0); q.problems.length = 0;
    assert.deepEqual(q.problems, [], 'the console of the phone');
  },
  // One conversation on two devices: asked on the phone, read along at the computer while it is written, and gone on with there.
  async chat() {
    const {q, look} = await pair('chat'), model = values => control(values, ollama).then(r => r.json()), rows = `document.querySelectorAll('.talk-row').length`, bin = `document.querySelectorAll('.bin-row').length`, box = `document.querySelector('#talkText').value`;
    const all = `[...document.querySelectorAll('.turn')].map(t=>t.querySelector('.asked').textContent+'>'+t.querySelector('.answer').textContent+'|'+t.querySelector('.talk-note').textContent)`, ready = `${text('#talkSend')}==='送出'&&!!document.querySelector('.turn')`;
    const says = (x, wanted, what) => x.until(`${ready}&&JSON.stringify(${all})===${JSON.stringify(JSON.stringify(wanted))}`, what).catch(async e => { throw Error(e.message + `. It says: ${JSON.stringify(await x.run(all))}`); }), last = `(document.querySelector('.turn:last-child .answer')?.textContent??'')`, tiles = `document.querySelectorAll('#talkPictures .ref img:not([hidden])').length`;
    await model({answer: '這是一艘船。', pace: 0}); await p.click('#talkOpen'); await p.until(shown('.talk-hello')); assert.match(await p.run(text('.talk-hello')), /對話存在這台電腦上，手機和電腦看得到同樣的內容。/);
    // The words and a picture of a question, before it is asked.
    await q.click('#talkOpen'); await q.until(shown('.talk-hello')); await q.type('#talkText', '這是什麼'); await q.file('#talkFile', [path.join(folder, 'small.png')]); await q.until(`${tiles}===1`, 'the picture'); await p.until(`${box}==='這是什麼'&&${tiles}===1`, 'the computer has the words and the picture'); await look('draft'); await tidy('a question that is written on the phone');
    await sleep(3200); await p.type('#talkText', '這是什麼船？'); await q.until(`${box}==='這是什麼船？'`, 'and the phone what was changed'); await sleep(3200);
    // Asked on the phone, answered on both. The box of the computer is empty.
    await q.click('#talkSend'); await says(q, ['這是什麼船？>這是一艘船。|'], 'the answer'); await p.until(`${box}===''&&${tiles}===0`, 'it left the box at the computer'); await p.until(`${rows}===1`, 'the list at the computer has it'); assert.equal((await drafts()).length, 0);
    await p.click('.talk-past'); await says(p, ['這是什麼船？>這是一艘船。|'], 'the whole of it'); await p.until(`document.querySelector('.asked-pictures img')?.naturalWidth===800`, 'with its picture'); await look('opened'); await tidy('a conversation from the phone');
    // It goes on at the computer. The model gets all of it, and the phone reads along while it is written.
    const long = '慢慢地寫。'.repeat(40); await model({answer: long, pace: .04}); await p.type('#talkText', '再說詳細一點'); await p.click('#talkSend'); await q.until(`${last}.length>10&&${last}.length<150`, 'the phone reads along'); await look('along'); const heard = (await model({})).asked.messages;
    assert.deepEqual([heard.at(-3).content, heard.at(-3).images.length, heard.at(-2).content, heard.at(-1).content], ['這是什麼船？', 1, '這是一艘船。', '再說詳細一點']); for (const x of [p, q]) await says(x, ['這是什麼船？>這是一艘船。|', `再說詳細一點>${long}|`], 'the same on both'); assert.equal((await model({})).count ?? 2, 2, 'nobody asked twice');
    // The phone goes away in the middle of an answer. The computer hears the end of it.
    await model({answer: '第三個回答。'.repeat(40), pace: .04}); await q.type('#talkText', '第三題'); await q.click('#talkSend'); await p.until(`${last}.length>10&&document.querySelectorAll('.turn').length===3`, 'the third one'); way.cut(); await says(p, ['這是什麼船？>這是一艘船。|', `再說詳細一點>${long}|`, `第三題>${'第三個回答。'.repeat(40)}|`], 'to its end'); way.join(); await says(q, await p.run(all), 'and the phone when it is back');
    // Stopped before its first word on the phone: the question is in the box there, and nowhere else.
    await model({answer: '不會來', delay: 6, pace: 0}); await q.type('#talkText', '算了'); await q.click('#talkSend'); await p.until(`document.querySelectorAll('.turn').length===4`, 'the computer sees the question'); await q.click('#talkSend'); await q.until(`${box}==='算了'&&document.querySelectorAll('.turn').length===3`, 'it is back in the box'); await p.until(`document.querySelectorAll('.turn').length===3`, 'and gone at the computer'); await model({delay: 0});
    await p.until(`${box}==='算了'`, 'as words that were not sent'); assert.equal((await drafts()).length, 1); await sleep(3200); await p.type('#talkText', ''); await p.key('Backspace', 8); await q.until(`${box}===''`);
    // Both ask at once in the same conversation. Both questions stay, in the same order on both.
    await model({answer: '好', pace: 0}); await p.type('#talkText', '電腦問'); await q.type('#talkText', '手機問'); await Promise.all([p.click('#talkSend'), q.click('#talkSend')]); for (const x of [p, q]) await x.until(`document.querySelectorAll('.turn').length===5&&${ready}&&!/回答/.test(document.querySelector('.turn:last-child .talk-note').textContent)`, 'both questions'); // Each device hears of the answer of the other with its next question to the workbench, which can take some seconds.
    for (const x of [p, q]) await x.until(`JSON.stringify(${all}.slice(3).sort())===${JSON.stringify(JSON.stringify(['手機問>好|', '電腦問>好|']))}`, 'both answers'); assert.deepEqual(await q.run(all), await p.run(all));
    // A reload, and a browser that has never seen it.
    await q.go(way.url); await q.until(`document.querySelectorAll('.turn').length===5`, 'after a reload'); await workbench('stop'); await workbench('start'); await p.until(`!pollingError`);
    // Deleted on the phone, gone at the computer. It lies among the deleted ones until it is brought back, or deleted for good.
    await q.click('#talkNew'); await p.click('#talkNew'); for (const x of [p, q]) await x.until(`${rows}===1`); await q.run(`document.querySelector('.talk-row').scrollIntoView()`); await q.click('.talk-row .icon'); for (const x of [p, q]) await x.until(`${rows}===0&&${bin}===1`, 'it is gone from both lists'); await look('deleted'); await p.click('.talk-bin summary'); await tidy('the deleted ones'); await p.click('.bin-row button'); for (const x of [p, q]) await x.until(`${rows}===1&&${bin}===0`, 'and back in both');
    await p.click('.talk-past'); await p.until(`document.querySelectorAll('.turn').length===5`, 'whole'); await p.click('#talkNew'); await p.until(`${rows}===1`); await p.hover('.talk-row'); await p.click('.talk-row .icon'); await p.until(`${bin}===1`); if (!await p.run(shown('.bin-row'))) await p.click('.talk-bin summary'); await p.click('.bin-row .danger-outline'); await p.until(`document.querySelector('#purgeDialog').open`); await tidy('the question before it is deleted for good'); await look('forever'); await p.click('#purgeConfirm');
    for (const x of [p, q]) await x.until(`${rows}===0&&${bin}===0`, 'nothing is left of it'); assert.deepEqual((await (await fetch(HERE + 'api/shared')).json()).talks.filter(t => t.count), []); assert.deepEqual(fs.readdirSync(path.join(folder, 'main', 'data', 'shared')).filter(f => /\.(png|jpg|webp)$/.test(f)), [], 'nor of its picture');
    for (const x of [p, q]) x.problems.splice(0, x.problems.length, ...x.problems.filter(t => !/ERR_|Failed to load/.test(t))); assert.deepEqual(q.problems, [], 'the console of the phone');
  },
  // What a browser kept for itself before the devices shared it: its sentence and its conversations go to the computer once, and the browser keeps them as they were.
  async carry() {
    const {q, same, look} = await pair('carry'), rows = `document.querySelectorAll('.talk-row').length`, turns = `[...document.querySelectorAll('.turn')].map(t=>t.querySelector('.asked').textContent+'>'+t.querySelector('.answer').textContent)`;
    const stored = `new Promise(f=>{indexedDB.open('noctq.talk',1).onsuccess=e=>{const db=e.target.result;db.transaction('talks').objectStore('talks').getAll().onsuccess=e=>{db.close();f(e.target.result.filter(t=>t.id.startsWith('old')).map(t=>[t.id,t.changed,t.turns.length,t.turns.every(x=>x.pictures.every(b=>b instanceof Blob))]));};};})`;
    // A page of the same address that is not the workbench, so that nothing writes meanwhile.
    await p.send('Page.navigate', {url: HERE + 'api/options'}); await p.until(`location.pathname==='/api/options'&&document.readyState==='complete'`); await p.run(`(async()=>{
      localStorage.clear();sessionStorage.clear();localStorage.setItem('noctq-draft-v2',JSON.stringify({prompt:'an old sentence',preset:'quality',aspect:'1:1',images:0}));
      const c=Object.assign(document.createElement('canvas'),{width:300,height:200});c.getContext('2d').fillRect(0,0,99,99);const blob=await new Promise(f=>c.toBlob(f,'image/png'));
      const db=await new Promise((f,no)=>{const r=indexedDB.open('noctq.talk',1);r.onupgradeneeded=()=>r.result.createObjectStore('talks',{keyPath:'id'});r.onsuccess=()=>f(r.result);r.onerror=no;}),t=db.transaction('talks','readwrite');t.objectStore('talks').clear();
      for(let n=1;n<=3;n++)t.objectStore('talks').put({id:'old'+n+'-'.padEnd(20,'x'),changed:Date.UTC(2026,10,n),turns:[{id:crypto.randomUUID(),question:'舊問題 '+n,pictures:n===2?[blob]:[],model:'helper:test',think:'',answer:'舊回答 '+n,end:'done'},{id:crypto.randomUUID(),question:'再問 '+n,pictures:[],model:'helper:test',think:'',answer:'再答 '+n,end:'done'}]});
      await new Promise(f=>{t.oncomplete=f;});db.close();})()`);
    const before = await p.run(stored); assert.equal(before.length, 3); await p.go(HERE); await p.until(`prompt.value==='an old sentence'`); await same(q, 'an old sentence', 'the sentence is on the phone');
    await q.click('#talkOpen'); await q.until(`${rows}===3`, 'and all conversations'); assert.deepEqual(await q.run(`[...document.querySelectorAll('.talk-past span')].map(x=>x.textContent)`), ['舊問題 3', '舊問題 2', '舊問題 1'], 'in their order'); assert.match(await q.run(text('.talk-row small')), /^11\/3/, 'with their own time'); await look('moved');
    await q.click('.talk-row:nth-of-type(2) .talk-past'); await q.until(`JSON.stringify(${turns})===${JSON.stringify(JSON.stringify(['舊問題 2>舊回答 2', '再問 2>再答 2']))}`, 'a whole one'); await q.until(`document.querySelector('.asked-pictures img')?.naturalWidth===300`, 'with its picture');
    // Loaded again there is nothing left to do, and nothing twice. For a program of before everything still lies as it did.
    await p.go(HERE); await p.until(`prompt.value==='an old sentence'`); await sleep(1500); const all = await (await fetch(HERE + 'api/shared')).json(); assert.deepEqual([all.drafts.length, all.talks.length], [1, 3]); assert.deepEqual(await p.run(stored), before);
    // A sentence that was changed in a program of before is the newer one. It does not come back as a second one.
    await p.send('Page.navigate', {url: HERE + 'api/options'}); await p.until(`location.pathname==='/api/options'&&document.readyState==='complete'`); await p.run(`(()=>{const {writer,...old}=JSON.parse(localStorage.getItem('noctq-draft-v2'));localStorage.setItem('noctq-draft-v2',JSON.stringify({...old,prompt:'changed in the program of before'}));})()`);
    await sleep(3200); await p.go(HERE); await same(p, 'changed in the program of before', 'it is still there'); await same(q, 'changed in the program of before', 'the phone has it'); assert.equal((await drafts()).length, 1); assert.deepEqual(q.problems, []);
    p.problems.splice(0, p.problems.length, ...p.problems.filter(x => !/favicon/.test(x))); // The page that is not the workbench names no icon.
  },
  // One of them is alone for a while: no network, a reload, or a new start of the workbench. Nothing that was written gets lost.
  async apart() {
    const {q, look, same, more, box, open} = await pair('apart'), says = `(e=>e.hidden?'':e.querySelector('span').textContent)(document.querySelector('#draftSay'))`;
    // Without a network the phone goes on writing, also through a reload, and with a photo. It says that the computer does not have it yet.
    await q.type('#prompt', 'a paper kite'); await same(p, 'a paper kite', 'the beginning'); await q.send('Network.enable');
    way.cut(); await more(q, ' over the hills'); await q.file('#file1', [path.join(folder, 'photo.png')]); await q.until(`${says}==='還沒存到電腦，連上後會自己存。'`, 'it says so', 15000); await look('alone'); assert.equal(await box(p), 'a paper kite');
    way.join(); await same(p, 'a paper kite over the hills', 'it goes by itself when the network is back'); await p.until(`!!studio.box('change').slots[0]?.file`, 'with its photo'); await q.until(`${says}===''`); await look('back');
    // A reload on both: the words, the photo and the choices are there again.
    await q.run(`testSeed.value='77';testSeed.oninput()`); await p.until(`[testSeed.value,studio.box().commons?.seed].includes('77')`); for (const [x, home] of [[q, way.url], [p, HERE]]) { await x.go(home); await same(x, 'a paper kite over the hills', 'home knows of it after a reload'); await toWords(x); await x.until(`prompt.value==='a paper kite over the hills'&&!!slots[0]?.file&&document.querySelector('#thumb1').naturalWidth===900&&testSeed.value==='77'`, 'all of it is there after a reload'); }
    assert.equal(await open(), 1, 'a reload makes no second one'); await sleep(700); assert.equal(await open(), 1); assert.deepEqual([await p.run(says), await q.run(says)], ['', '']);
    // Closed in the middle of a sentence, and opened again without the workbench ever hearing of it before.
    await more(q, ' at dusk'); await q.go('about:blank').catch(() => { }); const again = person(await browser.page(390, 844, true)); await again.phone(390, 844); await q.send('Page.close').catch(() => { }); await again.go(way.url); await same(again, 'a paper kite over the hills at dusk', 'another tab has the last words'); await same(p, 'a paper kite over the hills at dusk', 'and so has the computer'); assert.equal(await open(), 1);
    // Both go on while the phone is alone. Both sentences stay, on both of them.
    await sleep(3200); way.cut(); await more(again, ', from the phone'); await more(p, ', from the computer'); await sleep(1500); way.join(); await again.until(`!document.querySelector('#draftSay').hidden&&/還有 1 句/.test(${says})`, 'the phone tells of the other one'); await p.until(`/還有 1 句/.test(${says})`, 'the computer too');
    assert.deepEqual([await box(p), await box(again)], ['a paper kite over the hills at dusk, from the computer', 'a paper kite over the hills at dusk, from the phone']); assert.equal(await open(), 2); await look('two', again); assert.deepEqual(await again.run(SMALL), [], 'the button in the line has room for a finger');
    // The workbench starts anew while he types.
    await workbench('stop'); await p.until(`!!pollingError`); await more(p, ', and on'); await more(again, ' and on'); await sleep(500); await workbench('start'); await p.until(`!pollingError`, 'it is back'); await until(async () => (await drafts()).map(d => d.body.prompt).sort().join('|') === 'a paper kite over the hills at dusk, from the computer, and on|a paper kite over the hills at dusk, from the phone and on', 'both are stored after the new start');
    // Sent on the phone while the computer has none of the news: the job ends only its own.
    await again.until(`!document.querySelector('#submit').disabled`); await again.click('#submit'); await again.until(finished(1)); assert.equal(await open(), 1); assert.equal(await box(p), 'a paper kite over the hills at dusk, from the computer, and on');
    p.problems.length = again.problems.length = 0; // The lost requests.
  },
  // Both devices write at once, more than once, and exchange sentences meanwhile. Every word stays, and every deed in the list can be taken back.
  async crossed() {
    const {q, same, look, box} = await pair('crossed'), {claim, end} = claims(), line = `(e=>e.hidden?'':e.querySelector('span').textContent)(document.querySelector('#draftSay'))`, all = async () => (await drafts()).map(d => d.body.prompt);
    const at = async (a, b) => { for (const x of [p, q]) await x.run(`prompt.focus();prompt.setSelectionRange(prompt.value.length,prompt.value.length)`); await Promise.all([p.send('Input.insertText', {text: a}), q.send('Input.insertText', {text: b})]); };
    const list = async x => { if (!await x.run('studio.home()')) await x.click('#newPicture'); await x.click('#draftSay button'); await x.until(`document.querySelector('#draftsDialog').open`); await sleep(200); };
    // Two sentences of the phone go beside the same one of the computer, one after the other.
    await q.type('#prompt', 'a boat'); await same(p, 'a boat', 'both'); await sleep(3300); await at(' in the harbour', ' with a long story from the phone'); await q.until(`/還有 1 句/.test(${line})`); await sleep(3500);
    await q.run('studio.make(true)'); await list(q); await q.click('#draftsList .draft-use'); await sleep(3500); assert.equal(await box(q), 'a boat in the harbour');
    await at(' at night', ' at noon'); await sleep(4000); const three = (await all()).sort(); claim(['a boat in the harbour at night', 'a boat in the harbour at noon', 'a boat with a long story from the phone'].every(s => three.includes(s)), 'three sentences are open', three); await look('three');
    // The button in the line has room for a finger.
    claim(!(await q.run(SMALL)).length, 'no small button', await q.run(SMALL));
    // The hint of the list can be read, and a long sentence is told from its other version by what differs.
    const now = await (await fetch(HERE + 'api/shared')).json(), long = '海邊的車站，雨後的黃昏，遠處有燈塔。'.repeat(7), other = (id, prompt) => ({id, kind: 'draft', key: 'new', n: 1, was: 0, body: {prompt, intent: 'edit', pictures: [null, null], settings: {count: '1'}}});
    await posts('/api/shared', {store: now.store, writer: 'W-other', device: 'computer', rows: [other('long1', long + '加上一盞燈'), other('long2', long + '改成清晨')]}); await q.until(`/還有 [345] 句/.test(${line})`);
    await list(q); await look('list'); const rows = await q.run(`[...document.querySelectorAll('#draftsList b')].map(b=>b.textContent)`); claim(rows.some(r => r.includes('加上一盞燈')) && rows.some(r => r.includes('改成清晨')), 'the rows say what differs', rows);
    claim(await q.run(`(e=>{const r=e.getBoundingClientRect(),hit=document.elementFromPoint(r.left+20,r.top+3);return e.contains(hit);})(document.querySelector('#draftsNote'))`), 'the hint is not covered', await q.run(`(e=>JSON.stringify(e.getBoundingClientRect()))(document.querySelector('#draftsNote'))`));
    claim(!(await q.run(OVERLAPS)).length, 'nothing lies on something else', await q.run(OVERLAPS));
    // Cleared by mistake: the way back is in the row, and beside the box when the list was closed with a touch.
    const count = (await drafts()).length, gone = `[...document.querySelectorAll('#draftsList li')].find(li=>/加上一盞燈/.test(li.textContent))`; await q.run(`${gone}.querySelector('.icon').click()`); await until(async () => (await drafts()).length === count - 1, 'cleared'); await look('dropped');
    claim(await q.run(`(()=>{const b=${gone}?.querySelector('.text-action')??document.querySelector('#undoArchive'),r=b.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return b.contains(hit)&&/復原/.test(b.textContent);})()`), 'the way back can be pressed', await q.run(`document.querySelector('#toast').textContent`));
    await q.run(`${gone}?.querySelector('.text-action')?.click()`); await until(async () => (await drafts()).length === count, 'brought back', 4000).catch(e => claim(false, 'it is back', e.message));
    await q.run(`${gone}?.querySelector('.icon')?.click()`); await sleep(1500); await q.run(`document.querySelector('#draftsDialog .image-preview-close').click()`); await sleep(400); claim(await q.run(shown('#undoArchive')), 'the way back is there after the list was closed', await q.run(`document.querySelector('#toast').textContent`));
    if (await q.run(shown('#undoArchive'))) { await q.click('#undoArchive'); await until(async () => (await all()).some(s => /加上一盞燈/.test(s)), 'brought back from the message', 4000).catch(e => claim(false, 'it is back again', e.message)); }
    // He clears one and begins the next. The other device says which one was cleared.
    for (const d of await drafts()) await posts('/api/shared', {store: now.store, writer: 'W-other', device: 'computer', rows: [{id: d.id, kind: 'draft', key: d.key, n: Date.now(), was: d.rev, how: 'cleared'}]}); await until(async () => !(await drafts()).length, 'all are cleared'); await sleep(1500);
    for (const x of [p, q]) await x.until(`prompt.value===''`); await sleep(3300); await p.type('#prompt', '海邊的車站，雨後'); await same(q, '海邊的車站，雨後', 'the next one'); await sleep(3300); await fresh(p); await q.until(`/「海邊的車站.*」在電腦上清掉了/.test(${text('#toast')})`, 'it says which one').catch(async () => claim(false, 'it says which one', await q.run(text('#toast'))));
    // 送出 on a slow line: he writes on, and takes another sentence before the answer is there.
    await sleep(3300); await q.type('#prompt', 'a red boat'); await same(p, 'a red boat', 'stored'); await posts('/api/shared', {store: now.store, writer: 'W-other', device: 'computer', rows: [other('other', 'the other sentence')]}); await q.until(`/還有 1 句/.test(${line})`); await sleep(800);
    await q.run(`(()=>{const real=fetch;window.fetch=async(u,o)=>{if(String(u)==='/api/jobs'&&o?.method==='POST'){window.fetch=real;await new Promise(f=>setTimeout(f,6000));}return real(u,o);};})()`); await q.until(`!document.querySelector('#submit').disabled`); await q.click('#submit'); await sleep(500);
    await q.run(`prompt.focus();prompt.setSelectionRange(prompt.value.length,prompt.value.length)`); await q.send('Input.insertText', {text: ', on a lake with swans'}); await sleep(1500); await q.run('studio.make(true)'); await list(q); await q.click('#draftsList .draft-use'); await sleep(9000); const left = await all(), jobs = await p.run(`data.jobs.map(j=>j.prompt)`);
    claim(left.includes('a red boat, on a lake with swans') && left.includes('the other sentence') && left.length === 2 && jobs.length === 1 && /^a red boat(?!, on)/.test(jobs[0]), 'what was typed on after 送出 is open', {left, jobs}); claim(await box(q) === 'the other sentence', 'the box has the one that he took', await box(q));
    // The same without typing on: the answer does not empty the box of the other sentence.
    await sleep(500); await q.until(finished(1)); await q.run(`(()=>{const real=fetch;window.fetch=async(u,o)=>{if(String(u)==='/api/jobs'&&o?.method==='POST'){window.fetch=real;await new Promise(f=>setTimeout(f,5000));}return real(u,o);};})()`); await q.run('studio.make(true)'); await q.until(`!document.querySelector('#submit').disabled`); await q.click('#submit'); await sleep(500); await q.run('studio.make(true)'); await list(q); await q.click('#draftsList .draft-use'); await sleep(8000);
    claim(await box(q) === 'a red boat, on a lake with swans' && (await all()).join() === 'a red boat, on a lake with swans', 'the box keeps what he took while the other one was sent', {box: await box(q), open: await all()});
    p.problems.length = q.problems.length = 0; end();
  },
  // A tab that was closed with words of its own, and a workbench whose history is an older copy, as after a crash and last night's backup.
  async copies() {
    const {q, same, more, box} = await pair('copies'), {claim, end} = claims(), all = async () => (await drafts()).map(d => d.body.prompt), t2 = person(await browser.page(1366, 768, true)); await t2.go(HERE);
    const DB = path.join(folder, 'main', 'data', 'board-history.sqlite3'), kept = path.join(folder, 'older.sqlite3'), copy = (from, to) => { for (const tail of ['', '-wal', '-shm']) { fs.rmSync(to + tail, {force: true}); if (fs.existsSync(from + tail)) fs.copyFileSync(from + tail, to + tail); } };
    const back = async () => { for (const x of [p, q]) await x.until(`!pollingError`, 'it is back'); };
    // The last words of a tab arrive after it was closed. The tab beside it shows them.
    await p.type('#prompt', 'a boat'); await same(t2, 'a boat', 'the second tab follows'); await same(q, 'a boat', 'the phone too'); await sleep(1500); await workbench('stop'); await t2.until(`!!pollingError`); await more(t2, ' at dusk with three lamps'); await sleep(700); await t2.send('Page.close').catch(() => { }); await sleep(500);
    await workbench('start'); await p.go(HERE); await until(async () => (await all()).some(s => /lamps/.test(s)), 'the words of the closed tab arrive'); await sleep(5000); claim(await box(p) === 'a boat at dusk with three lamps', 'the other tab shows them', await box(p)); await more(p, ', and fog'); await sleep(2500); claim((await all()).join('|').includes('lamps'), 'and they stay', await all());
    // Now the older copy. Both devices have newer words, and one sentence waits in the list.
    await fresh(p); await q.until(`prompt.value===''`); await sleep(3300); await q.type('#prompt', 'a harbour'); await same(p, 'a harbour', 'both'); await sleep(1200); await workbench('stop'); copy(DB, kept); await workbench('start'); await back();
    await more(q, ' at dawn with gulls'); await same(p, 'a harbour at dawn with gulls', 'both have the newer words'); const now = await (await fetch(HERE + 'api/shared')).json(); await posts('/api/shared', {store: now.store, writer: 'W-other', device: 'computer', rows: [{id: 'listed', kind: 'draft', key: 'new', n: 1, was: 0, body: {prompt: 'only in the list', intent: 'edit', pictures: [null, null], settings: {count: '1'}}}]}); await sleep(4000);
    await workbench('stop'); copy(kept, DB); await workbench('start'); await back(); await sleep(6000); const open = (await all()).sort(); claim(open.includes('a harbour at dawn with gulls') && open.includes('only in the list') && open.length === 2, 'the newer words are stored again, and once', open); claim(await box(p) === 'a harbour at dawn with gulls' && await box(q) === 'a harbour at dawn with gulls', 'and nobody lost them', [await box(p), await box(q)]);
    // A tab was closed when everything was stored, and then comes the older copy.
    const t3 = person(await browser.page(1366, 768, true)); await t3.go(HERE); await fresh(t3); await sleep(3500); for (const d of await drafts()) await posts('/api/shared', {store: (await (await fetch(HERE + 'api/shared')).json()).store, writer: 'W-other', device: 'computer', rows: [{id: d.id, kind: 'draft', key: d.key, n: Date.now(), was: d.rev, how: 'cleared'}]});
    for (const x of [p, q, t3]) await x.until(`prompt.value===''`); await sleep(3300); await q.send('Page.close').catch(() => { }); await workbench('stop'); await t3.until(`!!pollingError`); await p.type('#prompt', 'said in the first tab'); await t3.type('#prompt', 'said in a third tab'); await workbench('start'); await until(async () => (await all()).length === 2, 'both are stored'); await sleep(3500); assert.equal(await box(p), 'said in the first tab');
    await t3.send('Page.close').catch(() => { }); await sleep(500); await workbench('stop'); copy(kept, DB); await workbench('start'); await p.go(HERE); await sleep(6000);
    claim((await all()).includes('said in a third tab'), 'the sentence of a tab that was closed is stored again', await all());
    p.problems.length = 0; end();
  },
  // Conversations: a photo on its way, a question that is asked once more, a deleted conversation with something that only one browser has, and a list that somebody reads.
  async asks() {
    let {q, look} = await pair('asks'); const {claim, end} = claims(), model = v => control(v, ollama).then(r => r.json()), box = `document.querySelector('#talkText').value`, tiles = `document.querySelectorAll('#talkPictures .ref').length`, rows = `document.querySelectorAll('.talk-row').length`, line = `(e=>e.hidden?'':e.querySelector('span').textContent)(document.querySelector('#talkSay'))`;
    const said = `[...document.querySelectorAll('.turn')].map(t=>t.querySelector('.asked').textContent+'>'+t.querySelector('.answer').textContent)`, free = `${text('#talkSend')}==='送出'`, anew = `[...document.querySelectorAll('.talk-deeds button')].filter(b=>b.textContent==='再問一次'&&b.checkVisibility()).at(-1).click()`;
    const bench = async n => { const {talks} = await (await fetch(HERE + 'api/shared')).json(), id = talks[n].id; return (await (await fetch(HERE + 'api/shared/talk/' + id)).json()).turns.map(t => t.body.question + '>' + t.body.answer); };
    // The computer is loaded again while the photo of the phone is still on its way.
    await model({answer: '很好的第一個回答', pace: 0}); for (const x of [p, q]) { await x.click('#talkOpen'); await x.until(shown('.talk-hello')); } await q.send('Network.enable'); await q.send('Network.setBlockedURLs', {urls: ['*/api/shared/picture']});
    await q.type('#talkText', '這是什麼'); await q.file('#talkFile', [path.join(folder, 'small.png')]); await p.until(`${box}==='這是什麼'&&${tiles}===1`, 'the words and the place of the photo'); await sleep(1500); await p.go(HERE); await p.until(shown('#talkText')); await sleep(2500);
    claim(await p.run(tiles) === 1 && /照片/.test(await p.run(line)), 'the place of the photo is there after a reload', [await p.run(tiles), await p.run(line)]); await look('photo'); await q.send('Network.setBlockedURLs', {urls: []}); await p.until(`document.querySelector('#talkPictures img:not([hidden])')?.naturalWidth>0`, 'the photo', 12000).catch(e => claim(false, 'the photo comes', e.message));
    await p.click('#talkSend'); await p.until(`${free}&&/很好/.test(${text('.turn .answer')})`); claim((await model({})).asked.messages.at(-1).images?.length === 1, 'the model gets the photo');
    // Asked once more, and the model fails. Both devices have the good answer in the end.
    await q.until(`${rows}===1`); await q.click('.talk-past'); await q.until(`/很好/.test(${text('.turn .answer')})`); await sleep(1500); await model({answer: '', delay: 3, error_line: 'out of memory'}); await q.run(anew); await p.until(`!/很好/.test(${text('.turn .answer')})||!${free}`, 'the computer follows'); await sleep(500); await q.until(free, 'the end', 60000); await sleep(4000);
    for (const [name, x] of [['phone', q], ['computer', p]]) claim((await x.run(said)).join() === '這是什麼>很好的第一個回答', 'the good answer at the ' + name, await x.run(said)); claim((await bench(0)).join() === '這是什麼>很好的第一個回答', 'and on the workbench', await bench(0));
    // The phone throws its page away before the first word.
    await q.run(anew); await sleep(1200); await q.send('Page.close').catch(() => { }); await sleep(1000); await p.until(free, 'the computer hears the end', 60000); await sleep(4000); claim((await p.run(said)).join() === '這是什麼>很好的第一個回答', 'the good answer without the phone', await p.run(said)); claim((await bench(0)).join() === '這是什麼>很好的第一個回答', 'and it is stored', await bench(0));
    q = person(await browser.page(390, 844, true)); await q.phone(390, 844); await q.go(way.url); await q.click('#talkOpen'); await q.until(`${rows}===1`); await q.click('.talk-past'); await sleep(3000); claim((await q.run(said)).join() === '這是什麼>很好的第一個回答', 'and the phone, opened again', await q.run(said));
    // The list on the phone stays where it is while somebody writes at the computer, also after a reload.
    await model({answer: '好', delay: 0, error_line: ''}); await q.click('#talkNew'); await q.until(`${rows}===1`); await p.type('#talkText', '電腦的字'); await until(async () => (await drafts()).some(d => d.body.prompt === '電腦的字'), 'stored'); await sleep(2500); claim(await q.run(rows) === 1 && /還有 1 句/.test(await q.run(line)), 'the list stays', [await q.run(rows), await q.run(line)]); await look('list', q);
    await q.go(way.url); await q.until(shown('#talkText')); await sleep(3500); claim(await q.run(rows) === 1, 'also after a reload', await q.run(rows)); if (await q.run(shown('#talkSay button'))) { await q.click('#talkSay button'); await sleep(300); if (await q.run(`document.querySelector('#draftsDialog').open`)) await q.click('#draftsList .draft-use'); await q.until(`document.querySelectorAll('.turn').length===1&&${box}==='電腦的字'`, 'he asks for it, and its conversation opens', 6000).catch(e => claim(false, 'it opens', e.message)); }
    // A question that only the browser of the computer has, as the program of before leaves it. The phone deletes the conversation, and takes it back.
    await p.type('#talkText', ''); await p.key('Backspace', 8); await q.until(`${box}===''`); await sleep(1500); await p.send('Page.navigate', {url: HERE + 'api/options'}); await p.until(`location.pathname==='/api/options'&&document.readyState==='complete'`);
    await p.run(`new Promise(ok=>{indexedDB.open('noctq.talk',1).onsuccess=e=>{const db=e.target.result,t=db.transaction('talks','readwrite'),s=t.objectStore('talks');s.getAll().onsuccess=e=>{const r=e.target.result.find(t=>t.turns.length);r.turns.push({id:crypto.randomUUID(),question:'第二題，只在這個瀏覽器',pictures:[],model:'helper:test',think:'',answer:'很長的第二個回答',end:'stop',ask:crypto.randomUUID()});r.changed=Date.now();s.put(r);};t.oncomplete=()=>{db.close();ok();};};})`);
    await q.click('#talkNew'); await q.until(`${rows}===1`); await q.click('.talk-row .icon'); await q.until(`document.querySelectorAll('.bin-row').length===1`); await p.go(HERE); await p.until(shown('#talkText')); await sleep(4500); claim(await q.run(`document.querySelectorAll('.bin-row').length`) === 1, 'it stays deleted', await q.run(rows)); if (!await q.run(shown('.bin-row'))) await q.click('.talk-bin summary'); await q.click('.bin-row button'); await q.until(`${rows}===1`); await sleep(1000);
    claim((await bench(0)).join() === '這是什麼>很好的第一個回答,第二題，只在這個瀏覽器>很長的第二個回答', 'all of it is there again', await bench(0)); await q.click('.talk-past'); await sleep(2500); claim((await q.run(said)).length === 2, 'on the phone too', await q.run(said));
    p.problems.length = q.problems.length = 0; end();
  },
  // What he chose or added on one device while he writes on the other: a style, a photo, a picture in a folder, and one that is gone.
  async chosen() {
    const {q, look, same, more} = await pair('chosen'), {claim, end} = claims(), line = `(e=>e.hidden?'':e.querySelector('span').textContent)(document.querySelector('#draftSay'))`, style = `JSON.stringify([art.key,(artPictures()??[]).length,quantity.value])`;
    // A style for one time, chosen at the computer. Then he writes the sentence on the phone.
    await p.click('#artMenu summary'); await p.click('#styleOpen'); await p.until(`document.querySelector('#styleDialog').open`); await p.file('#shotFile', [path.join(folder, 'small.png'), path.join(folder, 'photo.png')]); await p.until(`document.querySelectorAll('#recipeShots .shot').length===2`); await p.type('#recipeSource', '下雨的夜景，厚塗'); await p.click('text=用這個畫風'); await p.until(`art.key==='once'`); await p.run(`quantity.value='4';quantity.oninput?.()`); await sleep(4000);
    await q.type('#prompt', 'a red boat'); await same(p, 'a red boat', 'the words'); await sleep(1500); claim(await p.run(style) === '["once",2,"4"]', 'the style is still chosen', await p.run(style)); await look('style'); await more(q, ' at sea'); await same(p, 'a red boat at sea', 'more words'); await sleep(1000); claim(await p.run(style) === '["once",2,"4"]', 'also after more words', await p.run(style));
    await p.go(HERE); await sleep(2500); claim(await p.run(style) === '["once",2,"4"]', 'and after a reload', await p.run(style)); await more(p, ', at dawn'); await same(q, 'a red boat at sea, at dawn', 'and when he goes on at the computer'); await q.until(`${style}==='["once",2,"4"]'`, 'the phone gets the style with them', 8000).catch(async () => claim(false, 'the phone has the style', await q.run(style)));
    // The phone has another style for its sentence. The one of the computer comes back when that sentence is over.
    await fresh(p); await q.until(`prompt.value===''`); await sleep(3300); await p.run(`setArt({key:'once',values:{},once:{name:'電腦的',text:'computer look'}})`); await q.run(`setArt({key:'once',values:{},once:{name:'手機的',text:'phone look'}})`); await sleep(1000); await q.type('#prompt', 'a tree'); await same(p, 'a tree', 'the words'); await sleep(1000); claim(await p.run(`art.once?.name`) === '手機的', 'the sentence has its own style', await p.run(`art.once?.name`));
    await fresh(q); await p.until(`prompt.value===''`); await sleep(1500); claim(await p.run(`art.once?.name`) === '電腦的', 'the style of the computer is back', await p.run(`art.once?.name`)); for (const x of [p, q]) await x.run(`setArt({...NO_ART});quantity.value='1'`); await sleep(3500);
    // 開始改圖 before the photo is there. The red words go away when it has come.
    await q.send('Network.enable'); await q.send('Network.setBlockedURLs', {urls: ['*/api/shared/picture']}); await fresh(q); await q.file('#file1', [path.join(folder, 'third.png')]); await q.until(shown('#thumb1')); await q.type('#prompt', 'make it green'); await same(p, 'make it green', 'the words'); await toWords(p); await p.run('studio.make(true)'); await p.until(`!document.querySelector('#submit').disabled`); await p.click('#submit'); await p.until(shown('#error'), 'it says what is missing'); await q.send('Network.setBlockedURLs', {urls: []}); await p.until(`!!slots[0]?.file`, 'the photo'); await sleep(400);
    claim(!await p.run(shown('#error')), 'the red words are gone', await p.run(text('#error'))); await p.run('studio.make(true)'); await fresh(p); await q.until(`prompt.value===''&&!slots[0]`); await sleep(3300);
    // The base picture lies in a folder. Its tile is closed, and so is the canvas.
    await make('a boat'); const id = await p.run(`data.jobs[0].id`); await fresh(p); await make('a tree'); await q.until(`data.jobs.length===2&&data.jobs[0].status==='done'`); await posts('/api/folders', {name: '私人的', ids: [id]}); await sleep(1500); await q.go(way.url); await sleep(2500); const now = await (await fetch(HERE + 'api/shared')).json(), sees = `document.querySelector('#canvasPhoto').src.includes('${id}')`, body = {intent: 'edit', settings: {count: '1'}};
    await posts('/api/shared', {store: now.store, writer: 'W-other', device: 'computer', rows: [{id: 'folder-draft', kind: 'draft', key: id, n: 1, was: 0, body: {...body, prompt: 'make the boat blue', pictures: [null, null]}}]}); await same(q, 'make the boat blue', 'the words'); await sleep(1500); await q.click('#canvasEdit'); await sleep(800); claim(!await q.run(sees), 'the picture is not shown', await q.run(`document.querySelector('#canvasPhoto').src`)); await look('folder');
    await q.run('studio.make(false)'); await sleep(300); await q.run('studio.make(true)'); await sleep(300); claim(!await q.run(sees), 'nor when he comes back to the box'); claim(/資料夾/.test(await q.run(line)), 'it says why', await q.run(line)); await q.click('#draftSay button'); await sleep(800); claim(await q.run(sees), '顯示 shows it', await q.run(`document.querySelector('#canvasPhoto').src`));
    // The base picture was deleted for good. What else the sentence had is named.
    await posts('/api/shared', {store: now.store, writer: 'W-other', device: 'computer', rows: [{id: 'folder-draft', kind: 'draft', key: id, n: 2, was: 0, how: 'cleared'}]}); for (const x of [p, q]) await x.until(`prompt.value===''`); await sleep(3300); const name = await p.run(`fetch('/image/'+data.jobs[0].id).then(r=>r.blob()).then(b=>fetch('/api/shared/picture',{method:'POST',headers:{'X-NoctQ-Board':'1'},body:b})).then(r=>r.json()).then(x=>x.name)`);
    await posts('/api/shared', {store: now.store, writer: 'W-other', device: 'computer', rows: [{id: 'baseless', kind: 'draft', key: 'e'.repeat(32), n: 1, was: 0, body: {...body, prompt: 'make the boat red', pictures: [null, {name, label: 'x'}]}}]}); await same(q, 'make the boat red', 'the words'); await q.until(`/底圖不在了/.test(${line})`); claim(/第二張圖/.test(await q.run(line)), 'the second picture is named', await q.run(line)); await look('gone');
    p.problems.length = q.problems.length = 0; end();
  },
  // Home has two sentences: one for a new picture in its box, and a change behind 接著寫. Both devices have both, each with its own choices, and neither gets into the other.
  async twice() {
    const {q, look} = await pair('twice'), {claim, end} = claims(), both = `[prompt.value,studio.box().text]`, on = text('#homeOn'), set = `[art.key,quantity.value,wantedAspect,testSeed.value]`, stored = async () => (await drafts()).map(d => [d.key === 'new' ? 'new' : d.key === 'photo' ? 'photo' : 'change', d.body.prompt]).sort().map(String);
    const is = (x, wanted, what) => x.until(`JSON.stringify(${both})===${JSON.stringify(JSON.stringify(wanted))}`, what, 12000).catch(async e => claim(false, what, [await x.run(both), await drafts(), e.message.slice(0, 200)]));
    // 主頁 with its choices, on both and after a reload.
    await make('a lake'); await make2('a lake at dawn'); await p.click('#newPicture'); await q.until(finished(2)); const base = await p.run(`data.jobs[0].id`), style = await p.run(`'s:'+looks[1].id`), other = await p.run(`'s:'+looks[2].id`);
    await sleep(3300); await p.run(`setArt({key:'${style}',values:{}})`); await p.pick('#aspect', '3:4'); await p.run(`{const x=document.querySelector('#candidateCount');x.value='3';x.dispatchEvent(new Event('input',{bubbles:true}));testSeed.value='77';testSeed.oninput();}`); await p.type('#prompt', 'a fox');
    await is(q, ['a fox', ''], 'the phone has it on home'); const mine = [style, '3', '3:4', '77']; await q.until(`JSON.stringify(${set})===${JSON.stringify(JSON.stringify(mine))}`, 'with its style, number, shape and seed', 8000).catch(async () => claim(false, 'the choices are on the phone', await q.run(set))); await look('new');
    for (const [name, x, at] of [['computer', p, HERE], ['phone', q, way.url]]) { await x.go(at); await is(x, ['a fox', ''], 'after a reload'); claim(await x.run('studio.home()') && JSON.stringify(await x.run(set)) === JSON.stringify(mine), 'home and the choices after a reload at the ' + name, await x.run(set)); }
    // A change on the phone, with another style. At the computer it waits behind 接著寫, and home keeps its own words and choices.
    await sleep(3300); await q.run(`studio.show(data.jobs[0])`); await q.click('#canvasEdit'); await q.run(`setArt({key:'${other}',values:{}});quantity.value='2';quantity.oninput?.()`); await q.type('#prompt', 'make it night');
    await is(p, ['a fox', 'make it night'], 'the computer has both'); await sleep(1500); claim(await p.run(on) === '接著寫make it night', 'home shows the change', await p.run(on)); claim(JSON.stringify(await p.run(set)) === JSON.stringify(mine), 'the choices of home stay', await p.run(set)); claim(await p.run(`studio.home()&&!slots[0]`), 'no picture opens by itself'); claim((await stored()).join() === 'change,make it night,new,a fox', 'two are stored', await stored()); await look('two'); await tidy('home with two sentences');
    await p.go(HERE); await is(p, ['a fox', 'make it night'], 'both after a reload'); claim(JSON.stringify(await p.run(set)) === JSON.stringify(mine), 'and the choices of home', await p.run(set));
    await p.click('#homeOn'); await is(p, ['make it night', 'a fox'], 'he goes on with the change'); claim(await p.run(`studio.current()==='${base}'&&previous?.id==='${base}'&&studio.making()`), 'at its picture', await p.run('[studio.current(),previous?.id]')); claim(await p.run(`art.key==='${other}'&&quantity.value==='2'`), 'with the style and the number of the phone', await p.run(set)); await look('change');
    await p.click('#newPicture'); await is(p, ['a fox', 'make it night'], 'and back'); claim(JSON.stringify(await p.run(set)) === JSON.stringify(mine), 'home has its own choices again', await p.run(set)); await sleep(1500); claim((await drafts()).every(d => d.key !== 'new' || d.body.settings.count === '3'), 'to look at them writes nothing', (await drafts()).map(d => d.body.settings));
    // The change is sent on the phone. The other one stays.
    await q.until(`!document.querySelector('#submit').disabled`); await q.run(`quantity.value='1';quantity.oninput?.()`); await sleep(2500); await q.click('#submit'); await is(p, ['a fox', ''], 'it is gone from home'); await p.until(finished(3)); claim(/接著改$/.test(await p.run(on)), 'and home says so', await p.run(on)); claim(await p.run('studio.home()'), 'he stays on home'); claim((await stored()).join() === 'new,a fox', 'one is left', await stored());
    // Changes at the computer go to the phone, and 畫新的 takes the words along as the same sentence.
    await sleep(3300); await p.click('#promptClear'); await is(q, ['', ''], 'cleared'); await sleep(3300); await p.click('#homeOn'); await p.type('#prompt', 'add snow'); await until(async () => (await stored()).join() === 'change,add snow', 'the change is stored'); const id = (await drafts())[0].id; await q.click('#newPicture'); await is(q, ['', 'add snow'], 'the phone has it behind 接著寫'); await sleep(3300);
    await p.click('#modeNew'); await is(p, ['add snow', ''], 'on home'); await is(q, ['add snow', ''], 'on the home of the phone as well'); await sleep(3500); claim((await stored()).join() === 'new,add snow' && (await drafts())[0].id === id, 'it is the same sentence', await drafts()); await look('new again');
    await p.click('#undoArchive').catch(() => {}); await is(p, ['add snow', ''], 'and back to the picture'); await sleep(3500); claim((await stored()).join() === 'change,add snow', 'one sentence, a change again', await stored());
    // The base picture goes into the trash meanwhile. The words can still be used.
    await fresh(p); await sleep(3300); await is(q, ['', ''], 'both are empty'); await sleep(3300); await q.run(`studio.show(data.jobs[0])`); await q.click('#canvasEdit'); const last = await q.run('previous.id'); await q.type('#prompt', 'a bird above it'); await is(p, ['', 'a bird above it'], 'a change'); await q.click('#backToLook'); await q.click('#newPicture'); await sleep(3300);
    await posts('/api/archive', {ids: [last], archive: true}); await sleep(1500); await p.go(HERE); await is(p, ['a bird above it', ''], 'loaded again, the words are for a new picture'); claim(/底圖不在了/.test(await p.run(text('#noticeText'))), 'and it says why', await p.run(text('#noticeText'))); claim((await stored()).length === 1, 'still one sentence', await stored()); await look('gone');
    // A photo on home: the words go along to it, on both.
    await fresh(p); await sleep(3500); for (const d of await drafts()) await posts('/api/shared', {store: (await (await fetch(HERE + 'api/shared')).json()).store, writer: 'W-other', device: 'computer', rows: [{id: d.id, kind: 'draft', key: d.key, n: Date.now(), was: d.rev, how: 'cleared'}]}); await is(q, ['', ''], 'nothing is left'); await sleep(3300);
    await p.type('#prompt', 'in watercolour'); await is(q, ['in watercolour', ''], 'the words'); await sleep(3300); await p.file('#file1', [path.join(folder, 'small.png')]); await is(p, ['in watercolour', ''], 'with the photo'); await is(q, ['', 'in watercolour'], 'a change on the phone'); await q.until(`!!studio.box().slots[0]?.file`, 'with the photo', 12000).catch(e => claim(false, 'the photo is on the phone', e.message.slice(0, 200))); claim((await stored()).join() === 'photo,in watercolour', 'one sentence', await stored());
    await q.click('#homeOn'); await q.until(`document.querySelector('#canvasPhoto').naturalWidth===800`, 'the photo on the canvas'); await look('photo'); await fresh(q); await p.until(`prompt.value===''&&!slots[0]`, 'cleared on the phone, gone at the computer', 12000).catch(async () => claim(false, 'cleared at the computer', await p.run(both)));
    p.problems.length = q.problems.length = 0; end();
  },
  // A line with some delay, and an input method that is in the middle of a word.
  async line2() {
    const {q, same} = await pair('line2'), {claim, end} = claims(), spy = `(()=>{window.posts=[];const real=fetch;window.fetch=(u,o)=>{if(String(u)==='/api/shared'&&o?.method==='POST')posts.push(Date.now());return real(u,o);};})()`;
    await q.send('Network.enable'); await q.run(spy);
    for (const [latency, keys, pace] of [[150, 60, 150], [400, 60, 150], [0, 200, 0]]) {
      await q.send('Network.emulateNetworkConditions', {offline: false, latency, downloadThroughput: -1, uploadThroughput: -1}); await q.type('#prompt', '海邊的車站，雨後的黃昏。'.repeat(40)); await sleep(2500); await q.run(`posts.length=0;prompt.focus();prompt.setSelectionRange(prompt.value.length,prompt.value.length)`);
      const began = Date.now(); for (let n = 0; n < keys; n++) { await q.send('Input.insertText', {text: '字'}); if (pace) await sleep(pace); } const seconds = (Date.now() - began) / 1000; await sleep(1800); const sent = await q.run('posts.length'); claim(sent >= 1 && sent <= Math.ceil(seconds / 2) + 3, `${latency} ms: a sending every two seconds at the most`, [sent, 'in', seconds]); await same(p, await q.run('prompt.value'), 'and the last letter is there');
    }
    await q.send('Network.emulateNetworkConditions', {offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1}); await q.type('#prompt', '在海邊'); await same(p, '在海邊', 'stored'); await sleep(2500); await q.run(`prompt.focus();prompt.setSelectionRange(prompt.value.length,prompt.value.length)`);
    await q.send('Input.imeSetComposition', {text: 'ㄒㄧㄚ', selectionStart: 3, selectionEnd: 3}); await sleep(2000); claim(await p.run('prompt.value') === '在海邊', 'half a word is not sent', await p.run('prompt.value')); await q.send('Input.insertText', {text: '下'}); await same(p, '在海邊下', 'the whole one is');
    // An input method that never closes its word, as for English on some phones, does not hold the sentence back for good.
    await q.send('Input.imeSetComposition', {text: 'rain', selectionStart: 4, selectionEnd: 4}); await same(p, '在海邊下rain', 'after a while it goes as it is'); assert.equal((await drafts()).length, 1); p.problems.length = q.problems.length = 0; end();
  },
  // Home, the page that opens first: one question, one box, one button and one low row. It looks the same whatever was drawn, written or goes on, and all of it is on the screen.
  // Every setting that is unusual, at once, on every size of screen and of letters: nothing may leave the box, whatever is chosen.
  // The words come first: how much of them is in sight is counted, with everything else on the page at once. That nothing overlaps does not say that anybody can write there.
  async room() {
    const line = '一位旅人站在黃昏的山谷裡，遠方的雪山被夕陽照成橘紅色，前景有一條小河和木橋。', wrong = [], hand = fingersOf(p);
    const shot = async name => { if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `room-${name}.png`)); };
    await p.phone(412, 836); await p.go(HOME); await make('一隻紅狐狸'); await make('一座石橋'); await p.click('#newPicture'); await p.until('studio.home()');
    const all = `(()=>{const put=(id,v)=>{const e=document.getElementById(id);e.value=v;for(const n of ['input','change'])e.dispatchEvent(new Event(n,{bubbles:true}));};setArt({key:'s:'+looks[1].id,values:{}});setSteps('fine');setBackdrop('none');put('testSeed','123456789');put('negativeText','路人, 招牌上的文字, 汽車');quantity.value='3';quantity.oninput();putWords(${JSON.stringify(line)}.repeat(12),null);})()`;
    const lines = `(()=>{const s=getComputedStyle(prompt),r=prompt.getBoundingClientRect();return Math.floor((Math.min(innerHeight,r.bottom)-Math.max(0,r.top)-parseFloat(s.paddingTop)-parseFloat(s.paddingBottom)+2)/parseFloat(s.lineHeight));})()`;
    const check = async (at, least) => {
      const n = await p.run(lines); if (n < least) wrong.push(`${at}: only ${n} lines of the words, ${least} are wanted`);
      for (const x of [...await p.run(OVERLAPS), ...await p.run(SMALL)]) wrong.push(at + ': ' + x);
      if (await p.run(`(()=>{const a=document.querySelector('#submit').getBoundingClientRect(),b=document.querySelector('#moreOpen');return b.checkVisibility({visibilityProperty:true})&&(r=>r.left<a.right&&r.right>a.left&&r.top<a.bottom&&r.bottom>a.top)(b.getBoundingClientRect());})()`)) wrong.push(at + ': the round button is under the one that starts');
      if (!(await p.run(`(r=>r.width<=56&&r.bottom<=innerHeight&&r.right<=innerWidth)(document.querySelector('#submit').getBoundingClientRect())`))) wrong.push(at + ': the button that starts is not a sign in sight'); await shot(at);
    };
    await p.run(all);
    for (const [w, h, still, low, writes] of [[412, 836, 9, 430, 8], [390, 664, 5, 360, 5], [360, 640, 5, 340, 5], [320, 568, 2, 300, 3]]) {
      await p.phone(w, h); await p.run('prompt.blur()'); await sleep(150); await check(`${w}x${h}`, still);
      await hand.press((await hand.box('#prompt')).slice(0, 2)); await p.until('document.activeElement===prompt'); await p.phone(w, low); await p.until(`document.querySelector('#desktop').classList.contains('typing')`); await sleep(150); await check(`${w}x${low}-typing`, writes);
    }
    // The pictures below fold and open, with the bar and with a finger, and the words get what they leave.
    await p.phone(412, 836); await p.run('prompt.blur()'); await sleep(150); const now = `document.querySelector('#desktop').dataset.shelf`, before = await p.run(lines);
    assert.equal(await p.run(now), 'row'); await p.click('#lowGrip'); assert.equal(await p.run(now), 'open'); await sleep(150); assert.ok(await p.run(`document.querySelector('#homeRow>.sq').offsetWidth>80`)); await check('open', 2);
    assert.deepEqual(await p.run(`(()=>{const row=document.querySelector('#homeRow'),old=[...row.children],one=old[0];for(let i=0;i<12;i++)row.append(one.cloneNode(true));const all=[...row.children].filter(e=>e.checkVisibility()).map(e=>e.getBoundingClientRect()),bad=all.filter((r,i)=>r.height<r.width-1||all[i+3]&&all[i+3].top<r.bottom+7).length;row.replaceChildren(...old);return [all.length>=12,bad];})()`), [true, 0], 'the pictures of a long list are whole and none lies on another');
    await p.click('#lowGrip'); assert.equal(await p.run(now), 'row');
    const pull = async y => { const [x, from] = await hand.box('#homeLow>header'); await hand.push([x, from], [x, from + y]); await sleep(150); };
    await pull(90); assert.equal(await p.run(now), 'fold', 'a pull downwards folds it'); assert.ok(await p.run(lines) > before, 'and the words get the room'); await check('fold', 10); await p.go(HOME); assert.equal(await p.run(now), 'fold', 'it stays folded');
    await pull(-60); assert.equal(await p.run(now), 'row'); await pull(-60); assert.equal(await p.run(now), 'open'); await pull(60); assert.equal(await p.run(now), 'row');
    assert.deepEqual(wrong, []);
  },
  async combos() {
    // Changing a picture, with everything that can be on that page at once: an area, a second picture, a style, unusual settings, and few or many words. No combination pushes something away.
    const line = '一位旅人站在黃昏的山谷裡，遠方的雪山被夕陽照成橘紅色，前景有一條小河和木橋。', wrong = [], shots = process.env.NOCTQ_PAGE_SHOTS;
    await p.phone(412, 836); await p.go(HOME); await make('一座紅色的石橋'); await p.run(`asPrevious(data.jobs[0])`); await p.until('!!slots[0]?.file||!!slots[0]?.result'); await p.touch(false); await p.size(1366, 768); await circle(p);
    await p.run(`window.kept={area:regionFile};fetch(slots[0].url).then(r=>r.blob()).then(b=>{kept.second=new File([b],'參考圖.png',{type:b.type});})`); await p.until('!!kept.second');
    const put = ([area, second, style, odd, words]) => `(()=>{const put=(id,v)=>{const e=document.getElementById(id);e.value=v;for(const n of ['input','change'])e.dispatchEvent(new Event(n,{bubbles:true}));};hideToast();hideNotice();
      if(${second}!==!!slots[1])${second}?setSlot(1,kept.second,'參考圖',URL.createObjectURL(kept.second)):setSlot(1);
      regionFile=${area}?kept.area:null;document.querySelector('#regionClear').hidden=!regionFile;setArt(${style}?{key:'s:'+looks[1].id,values:{}}:{...NO_ART});put('testSeed',${odd}?'123456789':'');quantity.value=${odd}?'4':'1';quantity.oninput();setSteps(${odd}?'fine':'full');
      putWords(${JSON.stringify(line)}.repeat(${words}),null);studio.make(true);studio.refresh();})()`;
    const look = `(()=>{const bad=[],seen=e=>!!e&&e.checkVisibility({visibilityProperty:true,opacityProperty:true}),box=e=>e.getBoundingClientRect(),q=s=>document.querySelector(s),name=e=>'#'+(e.id||e.closest('[id]')?.id)+' "'+(e.getAttribute('aria-label')||e.textContent).trim().slice(0,12)+'"';
      const s=getComputedStyle(prompt),r=box(prompt),lines=Math.floor((Math.min(innerHeight,r.bottom)-Math.max(0,r.top)-parseFloat(s.paddingTop)-parseFloat(s.paddingBottom)+2)/parseFloat(s.lineHeight));
      for(const e of document.querySelectorAll('.composer :is(button,summary,select,input:not([type=file])),#canvasToolbar :is(button,summary)')){if(!seen(e)||e.disabled)continue;const b=box(e);if(b.width<2||getComputedStyle(e).clipPath==='inset(50%)')continue;
        let strip=false;for(let p=e.parentElement;p&&p.id!=='desktop';p=p.parentElement)if(/auto|scroll/.test(getComputedStyle(p).overflowX+getComputedStyle(p).overflowY)&&(p.scrollWidth>p.clientWidth+1||p.scrollHeight>p.clientHeight+1))strip=true;
        if(!strip&&(b.left<-1||b.right>innerWidth+1||b.top<-1||b.bottom>innerHeight+1))bad.push(name(e)+' is off the screen');}
      for(const id of ['#submit','#setOpen','#backToLook'])if(!seen(q(id)))bad.push(id+' is not there');
      if(q('#desktop').scrollWidth>innerWidth+1)bad.push('it scrolls to the side');const pill=q('#islePill');if(seen(pill)&&seen(q('#panelHead'))&&((a,b)=>a.left<b.right-1&&a.right>b.left+1&&a.top<b.bottom-1&&a.bottom>b.top+1)(box(pill),box(q('#panelHead'))))bad.push('the island is over the title');return {lines,bad};})()`;
    const states = []; for (const area of [false, true]) for (const second of [false, true]) for (const style of [false, true]) for (const odd of [false, true]) for (const words of [0, 12]) states.push([area, second, style, odd, words]);
    for (const [w, h, least] of [[412, 836, 5], [360, 640, 3], [320, 568, 2], [412, 430, 3], [844, 390, 2], [1366, 768, 3]]) {
      if (w > 1000) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h);
      for (const state of states) {
        await p.run(put(state)); await sleep(70); const at = `${w}x${h}-` + (['area', 'second', 'style', 'odd'].filter((_, i) => state[i]).join('+') || 'plain') + (state[4] ? '-long' : ''), {lines, bad} = await p.run(look);
        if (state[4] && lines < least) bad.push(`only ${lines} lines of the words, ${least} are wanted`);
        for (const x of [...bad, ...await p.run(OVERLAPS), ...await p.run(SMALL)]) wrong.push(at + ': ' + x);
        if (shots && (state[4] || !state.some(Boolean))) await p.shot(path.join(shots, `combos-${at}.png`));
      }
    }
    assert.deepEqual(wrong, []);
  },
  async atonce() {
    // Two pictures are the usual number here, for a new picture and for a change. What somebody chooses goes before it.
    const many = () => p.run('[quantity.value,countNow()]'), jobs = () => p.run('data.jobs.length'), rest = n => p.until(`data.jobs.length===${n}&&!data.active&&data.jobs.every(j=>j.status==='done')&&!sending`);
    const go = async words => { await p.type('#prompt', words); await p.click('#submit'); };
    await p.phone(412, 836); await p.go(HOME); assert.deepEqual(await many(), ['2', 2]); assert.match(await p.run(text('#setWords')), /2 張/); assert.equal(await p.run(`document.querySelector('#countMenu [aria-pressed=true]').dataset.count`), '2');
    await go('一隻紅狐狸'); await rest(2); assert.deepEqual(await many(), ['2', 2], 'the next one is two again');
    await p.click('#newPicture'); await p.until('studio.home()'); await p.run(`document.querySelector('#countMenu [data-count="4"]').click()`); await go('一座石橋'); await rest(6); assert.deepEqual(await many(), ['2', 2], 'four were for once');
    await p.click('#newPicture'); await p.until('studio.home()'); await p.run(`document.querySelector('#countMenu [data-count="1"]').click()`); await go('一盞路燈'); await rest(7); assert.deepEqual(await many(), ['1', 1], 'whoever wants one goes on with one');
    await p.click('#newPicture'); await p.until('studio.home()'); await sleep(400); await p.run('window.before=1'); await p.send('Page.reload'); await p.until(`window.before===undefined&&document.readyState==='complete'&&!!studio&&lastBoardRead>0`); assert.deepEqual(await many(), ['1', 1], 'also when the page is loaded again');
    await p.type('#prompt', '一隻貓'); await p.run(`document.querySelector('#setUsual').click()`); assert.deepEqual(await many(), ['2', 2]);
    await p.type('#prompt', '畫一張手機桌布，雪山'); await p.until('countNow()===1', 'the sentence says one');
    assert.deepEqual(await p.run(`[countOf({count:'1'}),countOf({count:'1',usual:'2'}),countOf({count:'4'}),countOf({count:'1',usual:'1'}),countOf({}),countOf()]`), ['2', '1', '4', '2', '2', '2'], 'one that was kept before was no choice');
    await p.type('#prompt', ''); await p.run(`asPrevious(data.jobs[0])`); await p.until('!!slots[0]'); assert.deepEqual(await many(), ['2', 2], 'a change too'); await go('改成晚上'); await rest(9); assert.equal(await p.run(`data.jobs.filter(j=>j.options.previous).length`), 2);
  },
  async badges() {
    const line = '一位旅人站在黃昏的山谷裡，遠方的雪山被夕陽照成橘紅色，前景有一條小河和木橋。', wrong = [];
    await p.phone(412, 836); await p.go(HOME);
    const state = `(()=>{const seen=e=>!!e&&e.checkVisibility(),box=e=>e.getBoundingClientRect(),q=s=>document.querySelector(s),form=box(q('#form')),head=q('#panelHead'),words=q('#prompt'),bad=[],page=q('#desktop'),home=page.dataset.view==='home';
      const top=seen(head)?box(head):null,say=box(words),line=parseFloat(getComputedStyle(words).lineHeight),end=box(q('#submit')),chips=[...document.querySelectorAll('#oddRow .chip')].filter(seen);
      if(top&&top.top<form.top-1)bad.push('the title is '+(form.top-top.top).toFixed()+' above the box');
      if(say.top<form.top-1)bad.push('the words are '+(form.top-say.top).toFixed()+' above the box');
      if(top&&say.top<top.bottom-9)bad.push('the words are over the title');
      if(say.height<line-1)bad.push('no line of the words is left: '+say.height.toFixed());
      if(seen(q('#submit'))&&(end.bottom>innerHeight+1||end.right>innerWidth+1))bad.push('the button is off the screen');
      if(form.top<-1||form.left<-1||form.right>innerWidth+1)bad.push('the box is off the screen: '+[form.left,form.top,form.right].map(Math.round));
      const ways=q('#homeWays');if(home&&seen(ways)&&innerWidth<700&&box(ways).bottom>form.top+1)bad.push('the signs are over the box');
      if(new Set(chips.map(e=>Math.round(box(e).top))).size>1)bad.push('the chips take more than one line');
      if(chips.length&&(r=>chips.some(e=>box(e).top<r.top-1||box(e).bottom>r.bottom+1))(box(q('#oddRow'))))bad.push('the chips are cut');
      const rows=['#prompt','#addsRow','#setRow','#form>.tools'].map(q).filter(seen);rows.slice(1).forEach((e,i)=>{if(box(e).top<box(rows[i]).bottom-1.5&&box(e).left<box(rows[i]).right-1.5&&box(e).right>box(rows[i]).left+1.5)bad.push((e.id||'tools')+' is over '+rows[i].id);});
      if(!chips.length&&home&&!(seen(q('#oddCount'))&&q('#oddCount').textContent==='＋5'))bad.push('nothing says that five things are unusual');
      if(q('#desktop').scrollWidth>innerWidth+1)bad.push('it scrolls to the side');const pill=q('#islePill');if(seen(pill)&&seen(head)&&(a=>(b=>a.left<b.right-1&&a.right>b.left+1&&a.top<b.bottom-1&&a.bottom>b.top+1)(box(head)))(box(pill)))bad.push('the island is over the title');return bad;})()`;
    const all = `(()=>{const put=(id,v)=>{const e=document.getElementById(id);e.value=v;for(const n of ['input','change'])e.dispatchEvent(new Event(n,{bubbles:true}));};preset.value='draft';if(!preset.value)preset.selectedIndex=preset.options.length-1;preset.onchange();setSteps('fine');setBackdrop('none');put('testSeed','123456789');put('negativeText','路人, 招牌上的文字, 汽車, 電線, 浮水印, 影子');})()`;
    for (const [w, h] of [[412, 836], [412, 760], [390, 664], [360, 640], [360, 560], [320, 568], [412, 430], [844, 390], [740, 340], [1024, 768], [1440, 900]]) for (const scale of [100, 130, 160]) {
      if (w > 1000) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h);
      await p.run(`document.documentElement.style.setProperty('text-size-adjust','${scale}%')`);
      for (const n of [0, 1, 12]) {
        await p.run(`putWords(${JSON.stringify(line)}.repeat(${n}),null)`); await p.run(all); await sleep(90);
        const at = `${w}x${h}-${scale}-${n}`; for (const x of await p.run(state)) wrong.push(at + ': ' + x);
        if (process.env.NOCTQ_PAGE_SHOTS && n === 1) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'badges-' + at + '.png'));
      }
    }
    assert.deepEqual(wrong, []);
    // One line of signs goes on to the side, and each still goes back with one press. With room again they are all there.
    await p.touch(true); await p.phone(412, 836); await p.run(`document.documentElement.style.removeProperty('text-size-adjust')`); await sleep(120);
    const chips = `[...document.querySelectorAll('#oddRow .chip')].filter(e=>e.checkVisibility()).length`; await p.until(`${chips}===5`, 'with room again all of them are there'); assert.ok(await p.run(`oddRow.scrollWidth>oddRow.clientWidth`));
    await p.run(`document.querySelector('#stepsChip').click()`); await p.until(`${chips}===4`); await sleep(100); assert.equal(await p.run(shown('#oddCount')), await p.run(`oddRow.scrollWidth>oddRow.clientWidth+1`), 'the number says that there is more at the side');
    await p.run(`document.querySelector('#setUsual').click()`); await p.until(`${chips}===0`);
    // The conversation: with the longest names, and with both buttons of an answer that is being written, every control is on the screen and as large as a thumb needs.
    await p.run(`document.querySelector('#talkOpen').click()`); await p.until(shown('#talkText')); await sleep(300);
    await p.run(`(()=>{const long='Qwen4 35B A3B Uncensored Heretic Balanced Q4_K_M · Basalt · 64K 看圖';for(const id of ['talkModel','talkThink']){const e=document.getElementById(id);e.hidden=false;const o=new Option(long,'long');e.append(o);o.selected=true;}talkStop.hidden=false;})()`);
    for (const [w, h] of [[412, 836], [360, 640], [320, 568], [844, 390], [1440, 900]]) for (const scale of [100, 130, 160]) {
      if (w > 1000) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h);
      await p.run(`document.documentElement.style.setProperty('text-size-adjust','${scale}%')`); await sleep(120);
      const at = `talk ${w}x${h}-${scale}`; for (const x of await p.run(`(()=>{const box=e=>e.getBoundingClientRect(),room=box(document.querySelector('#talk')),bad=[],row=[...document.querySelectorAll('#talk>.side-head>:is(select,button),#talkForm>.row>:is(details,span,button)')].filter(e=>e.checkVisibility());
        for(const e of row){const r=box(e),name=e.id||e.className;if(r.left<room.left-1||r.right>room.right+1||r.bottom>innerHeight+1)bad.push(name+' is pushed out');if(r.width<${w > 1000 ? 28 : 39})bad.push(name+' is only '+r.width.toFixed()+' wide');}
        row.slice(1).forEach((e,i)=>{if(e.parentElement===row[i].parentElement&&(box(e).left<box(row[i]).right-1||Math.abs(box(e).top+box(e).height/2-box(row[i]).top-box(row[i]).height/2)>1.5))bad.push((e.id||e.className)+' is not beside '+(row[i].id||row[i].className));});return bad;})()`)) wrong.push(at + ': ' + x);
      if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, at.replace(' ', '-') + '.png'));
    }
    assert.deepEqual(wrong, []);
  },
  async home() {
    const SIZES = [[320, 568], [360, 640], [390, 844], [844, 390], [768, 1024], [1366, 768], [1440, 900]], hand = fingersOf(p), first = new Map(), kinds = `[...document.querySelectorAll('#homeRow>.sq')].filter(e=>e.checkVisibility()).map(e=>e.localName==='span'?'':e.className.slice(3)||'done')`;
    const at = async ([w, h]) => { if (w > 1000) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); await sleep(120); };
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(120); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `home-${name}.png`)); } }, on = `(studio.home()&&document.querySelector('#desktop').dataset.view==='home')`;
    // Where everything stands: the chips, the button, the end of the box, the row with its head, and the round button. The words of the left button may be longer, and nothing else moves for them.
    const places = `(()=>{const r=q=>document.querySelector(q).getBoundingClientRect(),all=q=>(b=>[b.left,b.top,b.right,b.bottom])(r(q)),sq=[...document.querySelectorAll('#homeRow>.sq')].filter(e=>e.checkVisibility()).map(e=>e.getBoundingClientRect());
      return {plus:all('#addImage'),how:all('#setOpen'),style:all('#homeArt'),button:all('#submit'),box:[r('#form').left,r('#form').right,r('#form').bottom],head:all('#homeLow>header'),all:all('#homeAll'),row:all('#homeRow'),squares:sq.flatMap(b=>[b.left,b.top,b.width,b.height]),more:all('#moreOpen')};})()`;
    const clean = async where => {
      await tidy(where); assert.deepEqual([...await p.run(OVERLAPS), ...await p.run(SMALL)], [], where);
      assert.deepEqual(await p.run(`(()=>{const e=document.querySelector('#desktop'),out=[];if(e.scrollHeight>e.clientHeight+1||e.scrollTop)out.push('home scrolls');for(const q of ['#homeTitle','#prompt','#addImage','#setOpen','#homeArt','#submit'])if(document.querySelector(q).checkVisibility({visibilityProperty:true}))for(const r of [document.querySelector(q).getBoundingClientRect()])if(r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight)out.push(q+' leaves the screen '+[r.left,r.top,r.right,r.bottom]);return out;})()`), [], where);
    };
    const same = async (name, sizes = SIZES) => {
      for (const size of sizes) {
        const where = `${name} at ${size.join('x')}`; await at(size); assert.equal(await p.run(on), true, where); const now = await p.run(places), then = first.get(size.join()) ?? now; first.set(size.join(), then);
        assert.deepEqual(Object.keys(now).filter(k => now[k].length !== then[k].length || now[k].some((v, i) => Math.abs(v - then[k][i]) > 1)).map(k => `${k} ${now[k]} was ${then[k]}`), [], where); await clean(where); await look(`${name.replaceAll(' ', '-')}-${size[0]}`);
      }
    };
    const post = async (what, body) => { const r = await fetch(HERE + 'api/' + what, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-NoctQ-Board': '1', Origin: HERE.slice(0, -1)}, body: JSON.stringify(body)}); assert.equal(r.status, 200); return r.json(); };
    const long = '深夜的老街下著雨，石板路映著兩側木造房子的暖黃燈光。一位穿深灰風衣的女子撐著黑傘，獨自站在巷子中央。畫面安靜，像電影的最後一幕。'.repeat(9);
    const home = async () => { await p.click('#newPicture'); await p.until(on, 'home'); }, clear = async () => { await p.run(`putWords('',null);save()`); }, stars = `[...document.querySelectorAll('#homeRow>.new')].length`;

    await p.run(`document.querySelector('#aheadCheck').checked&&document.querySelector('#aheadCheck').click()`); // What is written while somebody waits adds a line, and would come at any moment here.
    // The first visit: the same places, and the examples of the styles in the row.
    assert.deepEqual(await p.run(`[${on},${text('#homeTitle')},${shown('#homeTry')},${text('#homeAll')},document.activeElement.id,document.querySelector('#submit').disabled]`), [true, '想畫什麼？', true, '全部範例', 'prompt', true]); await same('nothing yet'); await weights('home');
    await at([1366, 768]); await p.click('#homeRow>.sq:nth-child(2)'); assert.deepEqual(await p.run(`[prompt.value.length>5,artNow()?.name===document.querySelector('#homeRow>.sq:nth-child(2)').title,${text('#homeArt')}===artNow().name,document.activeElement.id,${on}]`), [true, true, true, 'prompt', true], 'an example lends its sentence and its style');
    for (const size of [[390, 844], [844, 390], [1366, 768]]) {
      await at(size); await p.click('#homeAll'); await p.until(shown('#samples')); assert.equal(await p.run(`[document.querySelectorAll('#samples .example').length===looks.length,/先借一張/.test(document.querySelector('#samples p').textContent)].join()`), 'true,true'); await tidy('all examples at ' + size); assert.deepEqual([...await p.run(OVERLAPS), ...await p.run(SMALL)], []); await look('examples-' + size[0]);
      if (size[0] > 1000) await p.press(20, 400); else await hand.press([20, 24]); await p.until(`!${shown('#samples')}`, 'a press beside them closes them'); assert.equal(await p.run(on), true);
    }
    await p.click('#homeAll'); await p.key('Escape', 27); await p.until(`!${shown('#samples')}`, 'and Escape'); await p.click('#homeAll'); await p.click('#samples .example:nth-of-type(3)'); assert.deepEqual(await p.run(`[${shown('#samples')},artNow()?.name===document.querySelectorAll('#samples .example span')[2].textContent]`), [false, true], 'a press takes one and closes them');
    await p.run(`setArt({key:'',values:{}})`); await clear();

    // Whatever is written: the words grow upwards, and nothing below them moves.
    for (const [name, words] of [['one line', '一隻紅狐狸站在樹林裡'], ['some lines', long.slice(0, 180)], ['a long text', long]]) { await p.run(`putWords(${JSON.stringify(words)},null)`); await same(name, name === 'one line' ? SIZES.slice(2, 4) : SIZES); }
    await p.run(`wordsBack=null`); await clear();

    // The first picture is drawn, and then it is finished, while somebody is on home. A square says it, and home stays.
    await at([1366, 768]); await control({steps_delay: .3}); await send('一隻紅狐狸站在樹林裡'); await p.until(`!${on}&&data.jobs[0]?.step>0`, 'what is drawn is looked at'); assert.deepEqual(await p.run('history.state.from+history.state.n'), 'home1'); await home(); await control({steps_delay: 5});
    assert.deepEqual(await p.run(kinds), ['run', ...Array(7).fill('')], 'one square is drawn'); await same('the first one is drawn'); await control({steps_delay: .01}); await p.until(finished(1)); await p.until(`${stars}===1`, 'it has a point'); assert.deepEqual(await p.run(`[${on},studio.current(),document.querySelector('#homeOn').lastChild.textContent,${text('#homeAll')}]`), [true, null, '接著改', '全部圖片']); await same('finished and not seen');
    await at([1366, 768]); await p.click('#homeRow>.new'); await p.until(`!${on}&&studio.current()===data.jobs[0].id`); await home(); assert.deepEqual(await p.run(kinds), ['done', ...Array(7).fill('')], 'seen, so the point is gone'); assert.equal(await p.run(`document.querySelector('#homeRow img').complete`), true);
    // Pictures of every shape have equal squares.
    for (const [shape, words] of [['9:16', '一座高塔'], ['1:1', '一顆蘋果']]) { await p.click('#setOpen'); await p.pick('#aspect', shape); await p.click('#setOpen'); await make(words); await home(); }
    await p.pick('#aspect', '16:9'); assert.deepEqual(await p.run(`[data.jobs.length,new Set(data.jobs.map(j=>j.result.size.join())).size,${kinds}.join()]`), [3, 3, 'done,done,done,,,,,']); await p.until(`[...document.querySelectorAll('#homeRow img')].every(i=>i.naturalWidth>0)`); await same('three pictures of three shapes');
    // A change that waits is named at the left, and the row stays.
    await p.click('#homeOn'); await p.until(shown('#prompt')); await p.type('#prompt', '把天空改成傍晚的橘色，雲要再多一點，遠處的山也要有光'); await p.click('#backToLook'); await home(); assert.match(await p.run(text('#homeOn')), /^接著寫把天空改成/); assert.equal(await p.run('prompt.value'), ''); await same('a change waits'); await p.run(`studio.lay({text:''});save()`);
    // Forty of them.
    await p.run(`quantity.value='37';quantity.oninput()`); await send('一群小鳥'); await p.until(finished(40), 'forty pictures', 120000); await p.run(`quantity.value='1';quantity.oninput()`); await home(); await p.run(`for(const j of data.jobs)noctqWall.open(j);noctqHome.draw()`); assert.deepEqual(await p.run(kinds), [...Array(4).fill('done'), ...Array(4).fill('')], 'forty pictures in four groups: the ones of one sentence have one square'); await same('forty pictures');
    // Something to know stands above the title, and a message as well.
    await at([1366, 768]); await p.run(`putWords(${JSON.stringify(long)},null)`);
    for (const say of [`toast('已移到垃圾桶。',true)`, `showNotice('這是一則要知道的事。')`]) { for (const size of SIZES) { await at(size); await p.run(say); await sleep(60); const now = await p.run(places), then = first.get(size.join()); for (const k of ['plus', 'button', 'box', 'row', 'more']) assert.ok(now[k].every((v, i) => Math.abs(v - then[k][i]) <= 1), `${k} with a message at ${size}`); await tidy('a message at ' + size); assert.deepEqual(await p.run(OVERLAPS), [], 'a message at ' + size); await look('message-' + size[0]); await p.run('hideToast();hideNotice()'); } }
    await p.run(`wordsBack=null`); await clear();

    // The keyboard of a phone takes the lower half. The title, the box and its buttons stay above it, whatever is written.
    const sight = async (where, ...ids) => assert.deepEqual(await p.run(`${JSON.stringify(ids)}.filter(q=>{const e=document.querySelector(q),r=e.getBoundingClientRect();return !e.checkVisibility({visibilityProperty:true})||r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight||r.height<20;})`), [], where);
    for (const [whole, small] of [[[390, 844], [390, 420]], [[360, 640], [360, 340]], [[844, 390], [844, 220]]]) for (const words of ['', '一隻紅狐狸', long]) {
      const where = `the keyboard at ${small} with ${words.length} characters`; await p.phone(...whole); await p.run('prompt.blur()'); await sleep(80); await p.run(`putWords(${JSON.stringify(words)},null)`); assert.equal(await p.run('document.activeElement===prompt'), false, 'it does not open by itself'); await hand.press((await hand.box('#prompt')).slice(0, 2)); await p.until('document.activeElement===prompt'); await p.phone(...small); await sleep(150);
      assert.deepEqual(await p.run(`[document.querySelector('#desktop').classList.contains('typing'),${shown('#homeLow')},${shown('#moreOpen')}]`), [true, false, false], where); await sight(where, '#prompt', '#addImage', '#setOpen', '#homeArt', '#submit'); await tidy(where); assert.ok(await p.run(`(()=>{const s=getComputedStyle(prompt),cut=s.clipPath.startsWith('inset(')?parseFloat(s.clipPath.slice(6)):0;return prompt.getBoundingClientRect().top+cut-form.getBoundingClientRect().top-parseFloat(getComputedStyle(form,'::before').top)})()`) >= 7, 'the words stay inside the card, also when they are scrolled: ' + where); assert.deepEqual([...await p.run(OVERLAPS), ...await p.run(SMALL)], [], where); assert.ok(await p.run(`innerHeight-document.querySelector('#form').getBoundingClientRect().bottom`) <= 9, 'directly above it'); await look(`keyboard-${small.join('x')}-${words.length}`);
      await p.phone(...whole); await sleep(120); assert.deepEqual(await p.run(`[document.querySelector('#desktop').classList.contains('typing'),${shown('#homeLow')},document.activeElement===prompt]`), [false, true, true], 'it goes, and all is back, also while the cursor is still there'); if (!words) await same('after the keyboard', [whole]);
    }
    await p.phone(640, 260); await sleep(120); await sight('a very low window', '#prompt', '#addImage', '#setOpen', '#homeArt', '#submit'); await tidy('a very low window'); await p.run(`wordsBack=null`); await clear();

    // The settings: a sheet from below on a phone, and below the box on a computer. Every page in it has the same place.
    for (const size of SIZES) {
      const where = 'the settings at ' + size, wide = size[0] > 1000; await at(size); const count = await p.run('data.jobs.length'); await p.click('#setOpen'); await p.until(shown('#setBox')); await tidy(where); assert.deepEqual([...await p.run(OVERLAPS), ...(wide ? [] : await p.run(SMALL))], [], where); await look('settings-' + size[0]); // On a computer a mouse presses, and a note is as small there as everywhere.
      assert.equal(await p.run(`(r=>r.left>=0&&r.top>=${wide ? 0 : 47}&&r.right<=innerWidth&&r.bottom<=innerHeight)(document.querySelector('#setBox').getBoundingClientRect())`), true, where); if (!wide) await sight(where, '#setGo');
      for (const id of ['artMenu', 'writeMenu', 'exampleMenu']) { await p.click(`#${id}>summary`); await p.until(`document.querySelector('#${id}').open`); await tidy(id + ' at ' + size); assert.equal(await p.run(`(r=>r.left>=0&&r.top>=${wide ? 0 : 47}&&r.right<=innerWidth&&r.bottom<=innerHeight)(document.querySelector('#${id}>.sheet').getBoundingClientRect())`), true, id + ' at ' + size); assert.deepEqual(await p.run(OVERLAPS), [], id + ' at ' + size); await look(`${id}-${size[0]}`); await p.click(`#${id} .sheet-back`); await p.until(`!document.querySelector('#${id}').open&&${shown('#setBox')}`, 'back to the settings'); }
      if (wide) await p.press(20, 400); else await hand.press([20, 24]); await p.until(`!${shown('#setBox')}`, 'a press beside it'); assert.deepEqual(await p.run(`[${on},data.jobs.length]`), [true, count]);
    }
    // The shape, the number and the start: three presses.
    await p.phone(390, 844); await p.click('#prompt'); await p.type('#prompt', '兩艘小船'); await p.run('prompt.blur()'); await p.click('#setOpen'); assert.equal(await p.run(text('#setGo')), '開始畫'); await p.click('#shapeQuick [data-pick="3:4"]'); await p.click('#countMenu [data-count="2"]'); assert.match(await p.run(text('#setWords')), /^直式 · 2 張$/); await p.click('#setGo'); await p.until(finished(42)); assert.deepEqual(await p.run(`[data.jobs[0].options.aspect,data.jobs[1].options.aspect,data.jobs[0].reference_url??'']`), ['3:4', '3:4', '']);
    await home(); await p.run('prompt.blur()'); await p.click('#setOpen'); await p.click('#shapeQuick [data-pick="16:9"]'); await p.click('#countMenu [data-count="1"]'); assert.equal(await p.run(text('#setGo')), '好', 'without words it only closes'); await p.click('#setGo'); assert.deepEqual(await p.run(`[${shown('#setBox')},${on},data.jobs.length]`), [false, true, 42]);
    // The styles directly. Whatever closes them leads to home, and not to the settings.
    for (const size of [[390, 844], [1366, 768]]) {
      await at(size); await p.click('#homeArt'); await p.until(`document.querySelector('#artMenu').open`); await tidy('the styles at ' + size); await p.click('#artMenu .sheet-back'); await p.until(`!${shown('#setBox')}&&!document.querySelector('#artMenu').open`, 'its arrow');
      await p.click('#homeArt'); await p.key('Escape', 27); await p.until(`!${shown('#setBox')}`, 'Escape'); await p.click('#homeArt'); if (size[0] > 1000) await p.press(20, 400); else await hand.press([20, 24]); await p.until(`!${shown('#setBox')}`, 'a press beside it'); assert.equal(await p.run(on), true);
      await p.click('#homeArt'); await p.click('#artLooks .look:nth-child(3)'); await p.until(`!${shown('#setBox')}`, 'a style closes them'); assert.equal(await p.run(`${text('#homeArt')}===artNow().name`), true); await same('a style', []); await p.click('#homeArt'); await p.click(`#artMenu .look:has([value=""])`); await p.until(`!${shown('#setBox')}`); assert.equal(await p.run(text('#homeArt')), '畫風');
    }
    // It joins the line: home stays, and says so.
    await control({steps_delay: .5}); await send('一座橋'); await p.until(`!!data.active&&!${on}`); await home(); await send('一座塔'); await p.until(`(data.line??[]).length===1`); assert.deepEqual(await p.run(`[${on},prompt.value,document.querySelector('#toast').hidden]`), [true, '', false]); await control({steps_delay: .01}); await p.until(finished(44)); assert.equal(await p.run(on), true, 'and nothing opens by itself');
    // What did not work is told by the island, and has no square.
    await control({mode: 'cut'}); await send('一顆星'); await p.until(`data.jobs[0].status==='failed'&&!data.active`); await control({mode: 'ok'}); assert.equal(await p.run(`studio.box('new').text`), '一顆星', 'the words are back'); await home(); assert.equal(await p.run(`${kinds}.includes('run')`), false); await clear();
    // Only folders: the last picture is in there, and so are all of them.
    const ids = await p.run(`data.jobs.filter(j=>j.result).map(j=>j.id)`); await post('folders', {name: '全部', ids}); await p.until(`${kinds}.every(k=>!k)`, 'nothing is outside'); await same('only folders', [[390, 844], [1366, 768]]); await p.click('#homeAll'); await p.until(shown('#history'), 'the library has them'); await p.click('#historyClose'); assert.equal(await p.run(on), true); await p.click('#homeOn'); await p.until(`studio.current()===${JSON.stringify(ids[0])}`);
  },
  // The ways between home, all pictures, one picture and a photo of one's own. The way back of the browser, Escape and a pull lead one step back, 畫新的 leads home, and what was written stays where it belongs.
  // The four signs of home: the gallery, the conversation, the trainings and the settings. Each one does what its button in the menu does.
  async signs() {
    const SIZES = [[320, 568], [360, 640], [390, 844], [740, 330], [844, 390], [650, 900], [768, 1024], [1366, 768], [1440, 900]], sign = id => `#homeWays>[data-way=${id}]`, all = ['historyToggle', 'talkOpen', 'wayTrain', 'settingsOpen'];
    const at = async ([w, h]) => { if (w > 1000) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); await sleep(120); }, look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `signs-${name}.png`)); } };
    const where = `[...document.querySelectorAll('#homeWays>button')].filter(e=>e.checkVisibility()).map(e=>(r=>[r.left,r.top,r.width,r.height].map(Math.round).join())(e.getBoundingClientRect()))`, letters = to => p.run(`document.documentElement.style.setProperty('text-size-adjust','${to}');document.documentElement.style.setProperty('-webkit-text-size-adjust','${to}')`);
    const clear = async what => { await tidy(what); assert.deepEqual([...await p.run(OVERLAPS), ...await p.run(SMALL)], [], what); };
    await p.until(`${where}.length===4`, 'the conversation knows its models'); const said = await p.run(`[...document.querySelectorAll('#homeWays>button')].map(e=>[e.dataset.way,e.getAttribute('aria-label'),e.title,document.getElementById(e.dataset.way).querySelector('span').textContent])`); assert.deepEqual(said.map(x => x[0]), all); for (const [id, ...names] of said) assert.equal(new Set(names).size, 1, id + ' has the name of the menu');
    const words = '深夜的老街下著雨，石板路映著兩側木造房子的暖黃燈光。'.repeat(20);
    for (const some of ['nothing', 'pictures']) {
      if (some === 'pictures') for (const what of ['a red fox', 'a stone bridge', 'a paper boat', 'a tall tower', 'a green apple', 'a yellow bus']) { if (!await p.run('studio.home()')) await p.click('#newPicture'); await make(what); }
      if (!await p.run('studio.home()')) await p.click('#newPicture');
      for (const size of SIZES) {
        await at(size); const name = `${some}-${size.join('x')}`, there = await p.run(where); assert.equal(there.length, 4, name); await p.until(`document.querySelector('#islePill').checkVisibility({visibilityProperty:true})`, 'the island is there at ' + name); await clear(name); await look(name);
        // The sign stands on the edge of the page like the words below it, and nothing moves it.
        const [mark, title, more] = await p.run(`[document.querySelector('#homeWays svg').getBoundingClientRect().left,document.querySelector('#homeLow').getBoundingClientRect().left,innerWidth-document.querySelector('#moreOpen').getBoundingClientRect().right]`); if (size[0] < 500) assert.ok(Math.abs(mark - title) <= 3, `${name}: the sign at ${mark}, the page at ${title}`); assert.ok(mark >= 10 && more >= 10);
        await p.run(`putWords(${JSON.stringify(words)},null)`); await clear(name + ' with a long text'); assert.deepEqual(await p.run(where), there, name); await p.run(`toast('已移到垃圾桶。',true)`); await clear(name + ' with a message'); assert.deepEqual(await p.run(where), there, name); await p.run(`hideToast();putWords('',null);wordsBack=null;save()`);
        await p.click('#setOpen'); await p.until(shown('#setBox')); await sleep(60); assert.deepEqual(await p.run(`(b=>[...document.querySelectorAll('#homeWays>button')].filter(e=>{const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return x>b.left&&x<b.right&&y>b.top&&y<b.bottom&&e.contains(document.elementFromPoint(x,y));}).length)(document.querySelector('#setBox').getBoundingClientRect())`), 0, name + ': the settings lie over them'); await p.key('Escape', 27); await p.run('document.activeElement.blur()');
        await letters('130%'); await p.until(`isleRow.offsetWidth<=islePill.offsetWidth+1`, 'the pill is as wide as its larger words, ' + name); await clear(name + ' with large letters'); assert.deepEqual(await p.run(where), there, name); await look(name + '-130'); await letters('');
      }
    }
    // Each one opens its page, and home is there again when that is closed.
    for (const size of [[390, 844], [844, 390], [1440, 900]]) {
      await at(size); const on = size.join('x');
      await p.click(sign('historyToggle')); await p.until(shown('#history'), 'the gallery at ' + on); if (size[0] > 1000) { assert.equal(await p.run(`document.querySelector('${sign('historyToggle')}').getAttribute('aria-expanded')`), 'true'); } await p.click('#historyClose'); await p.until(`!${shown('#history')}`);
      await p.click(sign('talkOpen')); await p.until(shown('#talk'), 'the conversation at ' + on); await p.click('#talkClose'); await p.until(`!${shown('#talk')}`);
      await p.click(sign('wayTrain')); await p.until(shown('#trainName'), 'a training at ' + on); await p.click('#trainClose'); await p.until(`!document.querySelector('dialog[open]')`);
      await p.click(sign('settingsOpen')); await p.until(`document.querySelector('#settingsDialog').open`, 'the settings at ' + on); await p.key('Escape', 27); await p.until(`!document.querySelector('dialog[open]')`); assert.equal(await p.run('studio.home()'), true, on);
    }
    // They are only on home, and away while somebody writes with the keyboard of a phone.
    await p.click('#homeAll'); assert.deepEqual(await p.run(where), []); await p.click('#newPicture'); await p.run(`document.querySelector('#talkOpen').hidden=true`); await sleep(50); assert.equal((await p.run(where)).length, 3, 'without a model for it there is no conversation'); await p.run(`document.querySelector('#talkOpen').hidden=false`);
    await at([390, 844]); await fingersOf(p).press((await fingersOf(p).box('#prompt')).slice(0, 2)); await p.until('document.activeElement===prompt'); await p.phone(390, 420); await sleep(150); assert.deepEqual(await p.run(where), []); await clear('the keyboard is open'); await p.phone(390, 844); await sleep(150); assert.equal((await p.run(where)).length, 4);
  },
  async ways() {
    const hand = fingersOf(p), on = 'studio.home()', wall = `document.querySelector('#desktop').classList.contains('wall')`, place = `[history.state.at,history.state.n??0].join(' ')`, open = `document.querySelector('#desktop').classList.contains('making')`;
    const post = async (what, body) => { const r = await fetch(HERE + 'api/' + what, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-NoctQ-Board': '1', Origin: HERE.slice(0, -1)}, body: JSON.stringify(body)}); assert.equal(r.status, 200); return r.json(); };
    const is = async (wanted, why) => { await p.until(`${place}===${JSON.stringify(wanted)}`, `${why ?? ''} ${wanted}`, 5000).catch(async () => assert.equal(await p.run(place), wanted, why)); const [at] = wanted.split(' '); await p.until(`studio.place()?.at===${JSON.stringify(at)}&&${on}===${at === 'home'}`, `${wanted} is shown`, 5000); };
    const back = async (wanted, why) => { await p.run('setTimeout(()=>history.back())'); await is(wanted, why); }, home = async () => { await p.click('#newPicture'); await is('home 0', '畫新的 leads home'); }, all = async () => { await p.click('#homeAll'); await is('wall 1'); };
    const again = async () => { await p.run(`window.before=1`); await p.send('Page.reload'); await p.until(`window.before===undefined&&document.readyState==='complete'&&!!studio&&lastBoardRead>0`, 'the page is loaded again'); };
    const tile = n => `#reel .tile-slot:nth-child(${n}) .tile`, now = n => `studio.current()===data.jobs[${n}].id`, clear = () => p.run(`putWords('',null);wordsBack=null;studio.lay({text:'',back:null});save()`);
    // Home is the first step. One more back leaves the page.
    assert.equal(await p.run(place), 'home 0'); await p.run('setTimeout(()=>history.back())'); await p.until(`location.href==='about:blank'`, 'home leaves the page'); await p.go(HOME); assert.equal(await p.run(place), 'home 0');

    // One to five pictures have no wall: all pictures is the newest one with a row of the others, and one step from home.
    await make('a red fox'); await is('one 1', 'sent from home'); await back('home 0', 'and back'); await p.click('#homeAll'); await is('wall 1'); assert.deepEqual(await p.run(`[${wall},${now(0)}]`), [false, true]); await back('home 0');
    await make('a stone bridge'); await home(); await make('a tall tower'); await p.click('#reel .tile-slot:nth-child(2) .tile'); await p.until(now(1)); await is('one 1', 'the same step'); await home(); await p.click('#homeAll'); await p.click('#reel .tile-slot:nth-child(3) .tile'); await is('one 1', 'few pictures are one step'); await back('home 0');
    for (const what of ['a paper boat', 'a green apple', 'a yellow bus', 'a blue kite']) { await p.click('#prompt'); await make(what); await home(); }

    // Every row of the table: a press, and the way back from there.
    await all(); assert.equal(await p.run(wall), true); await back('home 0'); await all(); await p.key('Escape', 27); await is('home 0', 'Escape on the wall');
    await p.key('Escape', 27); await sleep(150); assert.equal(await p.run(place), 'home 0', 'Escape does nothing on home');
    await p.click('#homeRow>.sq:nth-child(3)'); await is('one 1'); assert.deepEqual(await p.run(`[${now(2)},${open}]`), [true, false]); await p.key('Escape', 27); await is('home 0', 'Escape at a picture');
    await p.click('#homeOn'); await is('one 1'); assert.deepEqual(await p.run(`[${now(0)},${open},document.activeElement.id]`), [true, true, 'prompt'], 'on with the last one'); await p.key('Escape', 27); await is('one 1', 'the panel first'); assert.equal(await p.run(open), false); await p.key('Escape', 27); await is('home 0', 'then home');
    await all(); await p.click(tile(2)); await is('one 2'); await back('wall 1'); await p.click(tile(3)); await is('one 2'); await p.key('ArrowRight', 39); await p.until(now(4)); await p.key('ArrowRight', 39); await p.until(now(5)); await is('one 2', 'on to others is the same step'); await back('wall 1', 'where the first one was opened from'); await back('home 0');
    await all(); await p.click(tile(2)); await p.click('#toWall'); await is('wall 1', '全部 is one step back'); await back('home 0'); await p.click('#homeRow>.sq:nth-child(2)'); await is('one 1'); await p.click('#toWall'); await is('wall 1', 'from home it takes its place'); await p.click(tile(2)); await is('one 2'); await p.click('#home'); await is('wall 1', 'the same in the menu'); await p.click(tile(2)); await is('one 2'); await home();
    await p.run('history.forward()'); await is('wall 1', 'and forward again'); await p.run('history.forward()'); await is('one 2'); await p.click('#canvasEdit'); await p.until(open); await p.click('#modeNew'); await is('home 0', 'also with the panel open'); await clear();
    // From the library, and what lies over a picture closes with the step.
    await p.click('#historyToggle'); await p.until(shown('#history')); await p.click('#jobs .job:nth-child(2) .preview'); await is('one 1', 'a picture of the library'); assert.equal(await p.run(shown('#history')), false); await p.click('#canvasInfo'); await p.until(shown('#info')); await back('home 0', 'the panel at the side goes along'); assert.equal(await p.run(shown('#info')), false);
    // A photo of one's own.
    await p.type('#prompt', '改成水彩'); await p.file('#file1', [path.join(folder, 'photo.png')]); await is('photo 1'); assert.deepEqual(await p.run(`[prompt.value,${open},!!slots[0]?.file]`), ['改成水彩', true, true], 'the words go along to it'); await tidy('a photo'); await p.run('hideToast()'); await home(); assert.deepEqual(await p.run(`[prompt.value,${text('#homeOn')}]`), ['', '接著寫改成水彩']); await p.click('#homeOn'); await is('photo 1'); assert.deepEqual(await p.run(`[prompt.value,!!slots[0]?.file,${open}]`), ['改成水彩', true, true]); await p.click('#rm1'); await is('home 0', 'without it the words are for a new one'); assert.equal(await p.run('prompt.value'), '改成水彩'); await clear();
    // The trash: the one beside it comes at the same step.
    await p.click('#homeRow>.sq:nth-child(2)'); await is('one 1'); const gone = await p.run('studio.current()'); await p.click('#canvasDrop'); await p.until(`!data.jobs.some(j=>j.id==='${gone}')`); await is('one 1'); await p.click('#undoArchive'); await p.until(`data.jobs.some(j=>j.id==='${gone}')`); await home();

    // The corner: 畫新的 and the round button have one place on every page, and the round one also on home.
    const corner = `['#newPicture','#moreOpen'].map(q=>(r=>[r.left,r.top,r.right,r.bottom].map(Math.round).join())(document.querySelector(q).getBoundingClientRect()))`, shapes = {};
    for (const shape of ['9:16', '1:1']) { await p.pick('#aspect', shape); await make('shape ' + shape); shapes[shape] = await p.run('studio.current()'); await home(); } await p.pick('#aspect', '16:9'); shapes['16:9'] = await p.run(`data.jobs.find(j=>j.result.size.join()==='1920,1080').id`);
    await p.click('#homeOn'); await p.type('#prompt', '這句還沒送出，要改的是天空的顏色'); await p.click('#backToLook'); await home();
    for (const [w, h] of [[320, 568], [360, 640], [390, 844], [844, 390], [768, 1024], [1366, 768], [1440, 900]]) {
      if (w > 1000) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); await sleep(120); const more = (await p.run(corner))[1]; await all(); await sleep(100); const there = await p.run(corner); assert.equal(there[1], more, `⋯ at ${w}`); assert.equal(await p.run(shown('#newPicture')), true); await tidy('the wall at ' + w); assert.deepEqual(await p.run(OVERLAPS), [], 'the wall at ' + w);
      for (const id of Object.values(shapes)) { await p.run(`studio.show(data.jobs.find(j=>j.id==='${id}'))`); await sleep(120); assert.deepEqual(await p.run(corner), there, `the corner at ${w} with a picture`); assert.deepEqual([...await p.run(OVERLAPS)], [], 'a picture at ' + w); }
      // While a picture is changed the way home is there as well, also beside a long text, and nothing lies on it.
      const free = `(e=>{const r=e.getBoundingClientRect(),in_=(x,y)=>e.contains(document.elementFromPoint(r.left+r.width*x,r.top+r.height*y));return [Math.round(r.width),Math.round(r.height),in_(.5,.5)&&in_(.5,.06)&&in_(.5,.94)&&in_(.06,.5)&&in_(.94,.5)]})(document.querySelector('#newPicture'))`; assert.deepEqual(await p.run(free), [44, 44, true], 'the way home at ' + w);
      const kept = await p.run('prompt.value'); await p.click('#canvasEdit'); await p.type('#prompt', '把天空改成傍晚的顏色，雲再多一點，'.repeat(40)); await sleep(150); assert.deepEqual(await p.run(free), [44, 44, true], 'beside a long text at ' + w); assert.equal((await p.run(corner))[0], there[0], 'and it did not move'); assert.deepEqual(await p.run(OVERLAPS), [], 'the panel at ' + w); await p.type('#prompt', kept); await p.click('#backToLook'); await home();
    }
    await p.click('#homeOn'); await p.click('#backToLook'); await p.click('#newPicture'); await is('home 0', 'with a sentence that waits'); await clear();

    // Loaded again is the same place, and opened anew is home. What was typed is kept.
    await p.size(1366, 768); await p.type('#prompt', '一座島'); await p.run('save()'); await again(); await is('home 0'); assert.equal(await p.run('prompt.value'), '一座島'); await all(); await p.size(700, 500); await sleep(200); await p.run(`document.querySelector('#desktop').scrollTop=1e5`); await sleep(500); const far = await p.run(`document.querySelector('#desktop').scrollTop`); assert.ok(far > 60, 'the wall is scrolled ' + far); await again(); await is('wall 1', 'the wall'); await p.until(`Math.abs(document.querySelector('#desktop').scrollTop-${far})<6`, 'as far as it was scrolled'); await p.size(1366, 768); await back('home 0', 'and its way back is still there');
    await all(); await p.click(tile(3)); await is('one 2'); const third = await p.run('studio.current()'); await p.run(`document.querySelector('#testSeed').value='77'`); await p.click('#historyToggle'); await p.until(shown('#history')); await sleep(350); const flash = await p.send('Page.addScriptToEvaluateOnNewDocument', {source: `window.places=new Set();(function f(){const d=document.querySelector('#desktop');if(d)places.add(d.checkVisibility({visibilityProperty:true})?d.dataset.view+(d.classList.contains('coming')?' coming':''):'nothing');requestAnimationFrame(f);})()`});
    await again(); await is('one 2', 'the picture'); assert.deepEqual(await p.run(`[studio.current()==='${third}',${shown('#history')},document.querySelector('#testSeed').value,places.has('home')]`), [true, true, '77', false], 'with the library over it, and home was never seen before it'); await p.click('#historyClose'); await p.run(`document.querySelector('#testSeed').value=''`); await back('wall 1'); await back('home 0');
    await all(); await p.click(tile(2)); await is('one 2'); await sleep(300); await p.go(HOME); await is('home 0', 'opened anew'); assert.deepEqual(await p.run(`[prompt.value,[...places].filter(v=>v.startsWith('stage')).join()]`), ['一座島', ''], 'with what was typed, and no picture was seen before it'); await p.send('Page.removeScriptToEvaluateOnNewDocument', flash);
    // The picture is gone meanwhile.
    await p.click('#homeRow>.sq:nth-child(2)'); await is('one 1'); await sleep(300); await p.run(`history.replaceState({...history.state,id:'f'.repeat(32)},'')`); await again(); await is('home 0', 'it was opened from home'); await clear();

    // Two sentences wait, one for a new picture and one for a change. They never mix.
    const both = `[prompt.value,studio.box().text]`, word = text('#barWords');
    await p.type('#prompt', '一隻貓'); await p.click('#homeRow>.sq:nth-child(2)'); await is('one 1'); const cat = await p.run('studio.current()'); assert.deepEqual(await p.run(both), ['', '一隻貓']); assert.deepEqual(await p.run(`[document.querySelector('#newPicture').classList.contains('waits'),document.querySelector('#newPicture').getAttribute('aria-label')]`), [true, '回主頁，有一句還沒送出']); await p.click('#canvasEdit'); await p.type('#prompt', '改成藍色'); await p.click('#backToLook'); await home();
    assert.deepEqual(await p.run(`[${both},${text('#homeOn')},!!slots[0]]`), [['一隻貓', '改成藍色'], '接著寫改成藍色', false]); await all(); assert.deepEqual(await p.run(`[${both},${word}]`), [['改成藍色', '一隻貓'], '改成藍色']); await again(); await is('wall 1'); await p.until(`previous?.id==='${cat}'`, 'it knows its picture'); assert.deepEqual(await p.run(both), ['改成藍色', '一隻貓'], 'after loading again'); await p.go(HOME); await p.until(`studio.box().previous?.id==='${cat}'`); assert.deepEqual(await p.run(both), ['一隻貓', '改成藍色'], 'and opened anew');
    await p.click('#homeOn'); await is('one 1'); assert.deepEqual(await p.run(`[studio.current()==='${cat}',previous?.id==='${cat}',prompt.value,${open}]`), [true, true, '改成藍色', true]);
    // The switch takes the words along to home only when nothing waits there. Else both stay where they are, and one press takes the other one.
    assert.equal(await p.run(`document.querySelector('#modeNew').classList.contains('waits')`), true, 'the switch says that words wait on the other side');
    await p.click('#modeNew'); await is('home 0'); assert.deepEqual(await p.run(both), ['一隻貓', '改成藍色']); await p.click('#homeOn'); await is('one 1'); assert.deepEqual(await p.run(both), ['改成藍色', '一隻貓'], 'both are where they were');
    // A new one is sent, and the change waits on.
    await p.click('#backToLook'); await home(); await send(''); await p.until(`!${on}`); await is('one 1'); await p.until(`data.jobs[0].status==='done'&&!data.active&&!isBusy()`); assert.deepEqual(await p.run(`[data.jobs[0].prompt.includes('一隻貓')||data.jobs[0].options.typed==='一隻貓',!!data.jobs[0].reference_url,${both}]`), [true, false, ['改成藍色', '']]); await p.click('#canvasEdit'); assert.equal(await p.run(`studio.current()!=='${cat}'&&prompt.value===''`), true, 'the bar speaks of the picture on the screen'); await p.click('#apartBack'); assert.equal(await p.run(`studio.current()==='${cat}'`), true, 'and one press leads to the picture of the sentence'); await p.click('#submit'); await p.until(`data.jobs[0].status==='done'&&data.jobs[0].options.previous==='${cat}'&&!data.active&&!isBusy()`); await is('one 1');
    // What is brought back goes to the box of its own kind.
    await p.run(`studio.show(data.jobs.find(j=>j.options.previous))`); await p.run(`studio.reuse(data.jobs.find(j=>j.options.typed==='一隻貓'||j.prompt.includes('一隻貓')))`); await is('home 0', 'a new picture'); assert.equal(await p.run('prompt.value'), '一隻貓'); await p.run(`studio.reuse(data.jobs.find(j=>j.options.previous))`); await is('one 1', 'a change'); assert.deepEqual(await p.run(both), ['改成藍色', '一隻貓']); await clear();
    // Stopped: its words are in the box again, and who looks at something else stays there.
    await home(); await control({steps_delay: .6}); await send('一匹馬'); await p.until(`!!data.active&&data.jobs[0].step>0`); await p.click('#emergencyStop'); await p.until(`!data.active&&data.jobs[0].status==='failed'`); await is('home 0', 'the one that is looked at'); assert.equal(await p.run('prompt.value'), '一匹馬');
    await send(''); await p.until(`!!data.active&&data.jobs[0].step>0`); await home(); await all(); await p.click('#emergencyStop'); await p.until(`!data.active&&data.jobs[0].status==='failed'`); await sleep(200); await is('wall 1', 'somebody who is elsewhere'); assert.deepEqual(await p.run(both), ['', '一匹馬']); await control({steps_delay: .01}); await home(); await clear();
    // A draft of an older version has one sentence. With a picture it is a change, else a new one.
    const old = await p.run(`JSON.stringify((({aside,writer,...x})=>x)(JSON.parse(localStorage.getItem(storage))))`);
    for (const [draft, wanted] of [[{prompt: '改成夜晚', previous: cat}, ['', '改成夜晚']], [{prompt: '一片海', previous: null}, ['一片海', '']], [{prompt: '改成雪地', previous: 'f'.repeat(32)}, ['改成雪地', '']]]) { await p.run(`localStorage.setItem(storage,${JSON.stringify(JSON.stringify({...JSON.parse(old), ...draft}))})`); await p.go(HOME); await is('home 0'); await p.until(`${both}.join('|')===${JSON.stringify(wanted.join('|'))}`, 'an old draft: ' + draft.prompt); }
    await clear();

    // With a finger: a pull leads one step back, and loads the page again on home. The keyboard comes only for a press on the box or on 畫新的.
    await p.phone(390, 844); await p.go(HOME); const sign = text('#pullSign'), pull = async (from, say, by = 260) => { await hand.touch('touchStart', from); for (let i = 1; i <= 8; i++) await hand.touch('touchMove', [from[0], from[1] + by * i / 8]); await hand.frame(); assert.equal(await p.run(`document.querySelector('#pullSign').hidden?'':${sign}`), say); await hand.touch('touchEnd'); };
    assert.equal(await p.run('document.activeElement===prompt'), false, 'opened, and the keyboard stays away'); await p.run('window.before=1'); await pull([195, 120], '', 50); await sleep(200); assert.equal(await p.run('window.before'), 1, 'a short pull does nothing'); await p.run(`putWords('一座山',null)`);
    await pull([195, 120], '放開就重新載入'); await p.until(`window.before===undefined&&!!studio&&lastBoardRead>0`, 'home loads again'); await is('home 0'); assert.equal(await p.run('prompt.value'), '一座山'); await p.run('window.before=1'); await pull([100, 580], '放開就重新載入'); await p.until(`window.before===undefined&&!!studio&&lastBoardRead>0`, 'also from the box');
    await p.run('window.before=1'); await all(); await pull([195, 200], '放開就回主頁'); await is('home 0', 'the wall'); assert.equal(await p.run('document.activeElement===prompt'), false); await all(); await hand.press((await hand.box('#reel .tile-slot:nth-child(n+2) .tile:has(img)')).slice(0, 2)); await is('one 2'); await sleep(300); await pull([195, 90], '放開就回全部圖片'); await is('wall 1', 'a picture'); await back('home 0'); await p.click('#homeRow>.sq:nth-child(1)'); await is('one 1'); await sleep(300); await pull([195, 90], '放開就回主頁'); await is('home 0'); assert.equal(await p.run('window.before'), 1, 'and nothing was loaded again');
    for (const [button, box] of [['#setOpen', '#setBox'], ['#moreOpen', '#moreBox'], ['#homeArt', '#artMenu>.sheet']]) { await p.click(button); await p.until(shown(box)); const [x, y, , high] = await hand.box(box); await hand.push([x, y - high / 2 + 12], [x, y - high / 2 + 330]); await p.until(`!${shown(box)}`, 'a pull closes ' + box); assert.deepEqual(await p.run(`[${on},window.before,${shown('#setBox')}]`), [true, 1, false]); }
    await p.click('#homeRow>.sq:nth-child(1)'); await is('one 1'); await hand.press((await hand.box('#newPicture')).slice(0, 2)); await is('home 0'); assert.equal(await p.run('document.activeElement===prompt'), false, 'the way home does not open the keyboard');
    // The first press on the button sends, also with the keyboard open.
    await p.phone(390, 420); await sleep(150); const count = await p.run('data.recent??data.jobs.length'); await hand.press((await hand.box('#submit')).slice(0, 2)); await p.until(`(data.recent??data.jobs.length)>${count}`, 'one press sends'); await p.until(`!data.active&&!isBusy()`);
  },
  // All pictures: a wall of them, the newest one large with its words, and a bar that means the same everywhere.
  async wall() {
    const onWall = `document.querySelector('#desktop').classList.contains('wall')`, said = text('#aboutWords'), at = n => `studio.current()===data.jobs[${n}].id`, tiles = `document.querySelectorAll('#reel .tile').length`;
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `wall-${name}.png`)); }, state = `[${onWall},${at(0)},${said}]`;
    const post = async (what, body) => { const r = await fetch(HERE + 'api/' + what, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-NoctQ-Board': '1', Origin: HERE.slice(0, -1)}, body: JSON.stringify(body)}); assert.equal(r.status, 200); return r.json(); };
    // Nothing is there yet: a sample lends its sentence and its style with one press.
    await p.click('#homeAll'); await p.until(`document.querySelectorAll('#samples button').length>9`, 'the samples'); await tidy('the first visit'); await look('first'); await phones('the first visit');
    await p.click('#samples button:nth-of-type(2)'); assert.deepEqual(await p.run(`[prompt.value.length>5,artNow()?.name===document.querySelector('#samples button:nth-of-type(2) span').textContent,document.activeElement.id,${shown('#form')}]`), [true, true, 'prompt', true]);
    const words = await p.run('prompt.value'); await make(''); assert.deepEqual(await p.run(`[${state},${shown('#reel')},${shown('#samples')}]`), [[false, true, words], false, false], 'one picture is a view of its own'); await tidy('one picture'); await phones('one picture');
    for (const what of ['a red fox', 'a stone bridge', 'a paper boat', 'a tall tower', 'a green apple']) await make(what);
    await pictures(); await p.until(`${tiles}===5`, 'the wall'); assert.deepEqual(await p.run(state), [true, true, 'a green apple'], 'the newest one is the current one, with its words'); await tidy('the wall'); await look('wall'); await phones('the wall');
    for (const [w, h, most] of [[390, 844, 7], [1366, 768, 7]]) {
      await p.size(w, h); await sleep(200);
      const press = await p.run(`[...document.querySelectorAll('button,a,summary,select,input,textarea')].filter(e=>!e.closest('#reel')&&e.checkVisibility({visibilityProperty:true,opacityProperty:true})&&(r=>r.width>4&&r.top<innerHeight&&r.bottom>0)(e.getBoundingClientRect())).map(e=>e.id||e.className)`);
      assert.ok(press.length <= most, `beside the pictures there are ${press.length} things to press at ${w}: ${press}`);
      assert.equal(await p.run(`(a=>a.bottom<=document.querySelector('#nextRow').getBoundingClientRect().top)(document.querySelector('#aboutWords').getBoundingClientRect())`), true, 'its words are on the first screen');
    }
    // A sentence keeps the picture that it was written for, on the wall and after a reload. Only the switch turns it.
    const third = await p.run('data.jobs[2].id'), waits = `[${text('#barWords')},${shown('#barOn')},document.querySelector('#barPicture').src.includes('${third}')]`, meant = `[studio.current()==='${third}',previous?.id==='${third}',!!slots[0],prompt.value]`;
    await p.click('#reel .tile-slot:nth-child(2) .tile'); await p.until(`!${onWall}&&studio.current()==='${third}'`, 'a picture opens'); await p.click('#canvasEdit'); await p.type('#prompt', 'make it blue'); await p.click('#backToLook'); await p.click('#toWall'); await p.until(onWall);
    assert.deepEqual(await p.run(`[${at(0)},${waits}]`), [true, ['make it blue', true, true]], 'the bar shows what it is for'); await tidy('a sentence that waits'); await look('draft');
    await pictures(); await p.until(`${onWall}&&${shown('#barOn')}`); assert.deepEqual(await p.run(waits), ['make it blue', true, true], 'also after a reload'); await p.click('#canvasEdit'); assert.deepEqual(await p.run(meant), [true, true, true, 'make it blue']);
    await p.click('#modeNew'); assert.deepEqual(await p.run(`[!!slots[0],prompt.value,studio.home()]`), [false, 'make it blue', true], 'the switch makes it a new picture'); assert.equal(await p.run(text('#undoLabel')), '回去改這張'); await p.click('#undoArchive'); assert.deepEqual(await p.run(meant), [true, true, true, 'make it blue'], 'and back');
    await p.click('#submit'); await p.until(finished(7)); assert.equal(await p.run('data.jobs[0].options.previous'), third);
    // The right half of the bar is a new picture, wherever one is.
    await p.click('#newPicture'); assert.deepEqual(await p.run(`[!!slots[0],studio.home(),document.activeElement.id]`), [false, true, 'prompt']); await make('a yellow bus');
    // On a phone a group is spread out sideways, and the pictures scroll below the bar.
    await p.phone(390, 844); await pictures(); await p.until(shown('#reel .tile-slot.stacked .tile'), 'the picture and its change are one tile');
    const touch = (type, ...points) => p.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y], id) => ({x, y, id}))});
    await p.run(`document.querySelector('#reel .tile-slot.stacked .tile').scrollIntoView({block:'center'})`); await sleep(150); const a = await p.run(`(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector('#reel .tile-slot.stacked .tile').getBoundingClientRect())`), to = a[0] > 195 ? -1 : 1;
    await touch('touchStart', a); for (const d of [15, 30, 45, 60]) await touch('touchMove', [a[0] + to * d, a[1]]); await touch('touchEnd'); await p.until(shown('#fan'), 'it is spread out'); await look('spread'); await p.key('Escape', 27); assert.equal(await p.run(shown('#fan')), false);
    await p.phone(360, 520); await p.run(`document.querySelector('#desktop').scrollTop=1e5`); await p.until(shown('#reelAll'), 'further down one can search'); await tidy('further down'); await p.click('#reelAll'); assert.deepEqual(await p.run(`[${shown('#history')},document.activeElement.id]`), [true, 'historyClose'], 'without the keyboard'); await p.click('#historyClose'); await p.touch(false); await p.size(1366, 768);
    // A folder is a sign with its name. What lies in it is on the wall no more.
    const gone = await p.run('data.jobs[3].id'); await post('folders', {name: '旅行', ids: [gone]}); await p.until(shown('#folderRow button:nth-child(2)'), 'the row of folders');
    assert.deepEqual(await p.run(`[${text('#folderRow')},document.querySelectorAll('#folderRow img').length,document.querySelectorAll('#reel .tile[data-id="${gone}"],#reel img[src*="${gone}"]').length]`), ['圖庫旅行', 0, 0]); await tidy('a folder'); await look('folder'); await phones('a folder on the wall');
    await p.click('#folderRow button:nth-child(2)'); await p.until(`document.querySelectorAll('#jobs .job').length===1`, 'the folder opens'); await p.click('#historyClose');
    // Of a series one stays, and the others can come back.
    await p.click('#newPicture'); await p.click('#setOpen'); await p.run(`{const x=document.querySelector('#candidateCount');x.value='3';x.dispatchEvent(new Event('input',{bubbles:true}));x.dispatchEvent(new Event('change',{bubbles:true}));}`); await make('three birds', 3); await tidy('a series');
    const count = await p.run('data.trash_count'); await p.click('#canvasSet button:nth-child(2)'); await p.click('text=只留這張'); await p.until(`data.trash_count===${count + 2}`, 'the others go to the trash'); await p.click('#undoArchive'); await p.until(`data.trash_count===${count}`, 'and come back');
  },
  // A wide window: the picture has its side for itself, whatever is written, waited for or said. And the pictures of one press stand side by side until one is chosen.
  async column() {
    const lies = e => `(r=>[r.x,r.y,r.width,r.height].map(Math.round).join())(document.querySelector('${e}').getBoundingClientRect())`, picture = lies('#canvasPhoto'), row = lies('#canvasToolbar'), bar = lies('#nextRow .bar');
    // What lies at the middle of each of these belongs to it, and the message touches none of them.
    const free = ids => `(()=>{const t=document.querySelector('#toast').getBoundingClientRect();return ${JSON.stringify(ids)}.filter(id=>{const e=document.querySelector(id),r=e.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return !e.contains(hit)||r.top<t.bottom&&r.bottom>t.top&&r.left<t.right&&r.right>t.left;})})()`;
    const line = '清晨的老街剛下過雨，石板路面映著兩側木造店家的暖黃燈光。一位穿深藍色風衣的女子撐著透明雨傘走在畫面右側。', named = ['#canvasEdit', '#newPicture', '#moreOpen', '#canvasAgain', '#canvasStar', '#canvasPhoto'];
    await make('a red fox');
    for (const [w, h] of [[1440, 900], [1100, 700]]) {
      await p.size(w, h); await sleep(200); const at = await p.run(picture);
      for (const words of ['make it blue', line.repeat(5), line.repeat(20)]) {
        await p.click('#canvasEdit'); await p.run('prompt.select()'); await p.type('#prompt', words); await sleep(100);
        assert.equal(await p.run(picture), at, `the picture stays with ${words.length} characters at ${w}`); assert.equal(await p.run(`document.querySelector('#form').getBoundingClientRect().left>=document.querySelector('#canvasSurface').getBoundingClientRect().right&&(r=>r.bottom<=innerHeight&&r.right<=innerWidth)(document.querySelector('#submit').getBoundingClientRect())`), true, 'the box is beside it'); await tidy(`${words.length} characters at ${w}`);
        await p.click('#backToLook'); assert.equal(await p.run(picture), at, 'and afterwards');
      }
    }
    await p.click('#canvasEdit'); await p.click('#promptClear'); await p.click('#backToLook');
    // A message lies above the bar and above the row of the picture. All of them can be pressed meanwhile.
    for (const [w, h] of [[1440, 900], [390, 844], [360, 640], [844, 390]]) { w < 900 ? await p.phone(w, h) : await p.size(w, h); await sleep(200); await p.run(`toast('已移到垃圾桶。',true)`); await sleep(100); assert.deepEqual(await p.run(free(named)), [], `the message at ${w}x${h}`); await p.run('hideToast()'); }
    // The row and the bar stand at the same place, whatever the shape of the picture is.
    await p.phone(390, 844); await sleep(400); const places = [await p.run(row), await p.run(bar)]; await p.click('#newPicture'); await p.click('#setOpen'); await p.click('#shapeQuick [data-pick=more]'); await p.click('text=9:16'); await make('a tall tower'); assert.deepEqual([await p.run(row), await p.run(bar)], places, 'an upright picture'); await tidy('an upright picture');
    // Four at once: four places of one size from the first moment on. The first ones are looked at while the others are drawn.
    await p.touch(false); await p.size(1366, 768); await control({steps_delay: .03}); await p.click('#newPicture'); await p.click('#setOpen'); await p.click('#shapeQuick [data-pick="16:9"]'); await p.click('#countMenu [data-count="4"]'); await p.click('#setOpen'); await send('four little boats');
    const cells = `[...document.querySelectorAll('#canvasSet .cell')]`, sizes = `(()=>{const r=${cells}.map(c=>c.getBoundingClientRect());return [r.length,new Set(r.map(x=>Math.round(x.width)+'x'+Math.round(x.height))).size,r.map(x=>[x.x,x.y].map(Math.round).join()).join(' ')]})()`, kinds = `${cells}.map(c=>c.className.slice(5))`;
    await p.until(`${cells}.length===4&&!!document.querySelector('#canvasSet .drawing')`, 'a place for each'); const four = await p.run(sizes); assert.deepEqual(four.slice(0, 2), [4, 1], 'all of one size'); await tidy('four are drawn');
    await p.until(`document.querySelectorAll('#canvasSet .ready img').length>0`, 'the first one'); assert.deepEqual(await p.run(sizes), four, 'nothing moves'); await p.until(finished(6)); await p.until(`${kinds}.join()==='ready,ready,ready,ready'`); assert.deepEqual(await p.run(sizes), four, 'nothing moved'); await tidy('four are done'); await phones('four pictures');
    assert.equal(await p.run(shown('#canvasEdit')), false, 'which one would it be'); await p.click('#canvasSet button:nth-child(2)'); await p.until(`${cells}.length===0||document.querySelector('#canvasSet').hidden`); const batch = 'data.last_batch.ids';
    assert.deepEqual(await p.run(`[studio.current()===${batch}[1],${shown('#canvasEdit')}]`), [true, true], 'one is chosen'); await tidy('one of four'); await p.click('.mate.whole'); await p.until(shown('#canvasSet'), 'all of them again'); assert.deepEqual(await p.run(sizes), four);
    // The next sentence is written on home, and the series is there again one step back.
    await p.click('#newPicture'); await p.type('#prompt', 'a green kite'); await p.click('#homeRow>.sq'); await p.until(`${shown('#canvasPhoto')}&&!studio.home()`); await p.click('.mate.whole'); await p.until(shown('#canvasSet')); await control({steps_delay: .01});
  },
  // The pictures of one press while they are drawn: at most four cells, each with its number, whole and as large as they can be. The same on the canvas, on the page of the island and among all pictures.
  // This one has the wide pictures, and four2 the upright ones with the wall, the failures and the changes of a photo.
  async four(second = false) {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(120); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `four-${name}.png`)); } };
    const at = async ([w, h]) => { if (w > 900) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); await sleep(150); };
    const cells = box => p.run(`[...document.querySelectorAll('${box} .cell')].map(c=>{const r=c.getBoundingClientRect(),i=c.querySelector('img:not([hidden])');return {n:c.querySelector('.cell-number').textContent,kind:c.className.slice(5),x:r.x,y:r.y,w:r.width,h:r.height,said:c.innerText.replace(/\\s+/g,' '),src:i?new URL(i.src).pathname:'',cut:!!i?.naturalWidth&&getComputedStyle(i).objectFit!=='contain'&&Math.abs(i.naturalWidth/i.naturalHeight/(r.width/r.height)-1)>.05||r.bottom>c.parentElement.parentElement.getBoundingClientRect().bottom+1};})`);
    const more = box => p.run(`(b=>b?.checkVisibility()?b.getAttribute('aria-label').match(/\\d+/)[0]:'')(document.querySelector('${box} .four-more'))`);
    // The words of a cell of the island are all to be seen: not cut by its edge, and not under its number or the button that counts the others.
    const hidden = () => p.run(`[...document.querySelectorAll('#islePic .waits')].filter(c=>{const s=c.querySelector('span');if(getComputedStyle(s).opacity==='0')return false;const t=document.createRange();t.selectNodeContents(s);const w=t.getBoundingClientRect(),r=c.getBoundingClientRect(),m=document.querySelector('#islePic .four-more'),on=b=>w.right>b.left&&w.left<b.right&&w.bottom>b.top&&w.top<b.bottom;return w.bottom>r.bottom-2||on(c.querySelector('.cell-number').getBoundingClientRect())||m.checkVisibility()&&on(m.getBoundingClientRect());}).map(c=>c.innerText.replace(/\\s+/g,' '))`);
    const kinds = async (box, want, rest, where) => { const all = await cells(box); assert.deepEqual([all.map(c => c.n + ' ' + c.kind), await more(box === '#canvasSet' ? '#canvasSurface' : '#islePic')], [want, rest], where); return all; };
    // All of one size and in the shape of the picture, on the screen, and none on another one.
    const lies = (all, ratio, where, [w, h]) => {
      for (const c of all) { assert.ok(Math.abs(c.w / c.h / ratio - 1) < .06 && c.w === all[0].w && c.h === all[0].h, `${where}: cell ${c.n} is ${c.w}x${c.h}`); assert.ok(c.x >= -1 && c.y >= 0 && c.x + c.w <= w + 1 && c.y + c.h <= h, `${where}: cell ${c.n} leaves the screen`); assert.equal(c.cut, false, where + ': whole'); }
      for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) assert.ok(a.x + a.w <= b.x + 1 || b.x + b.w <= a.x + 1 || a.y + a.h <= b.y + 1 || b.y + b.h <= a.y + 1, `${where}: ${a.n} and ${b.n} apart`);
    };
    const begin = async (count, aspect, words) => { await control({mode: 'ok', steps_delay: .02, shaped: true}); if (!await p.run('studio.home()')) await p.click('#newPicture'); await p.pick('#aspect', aspect); await p.run(`quantity.value='${count}';quantity.oninput()`); await send(words); };
    const until = async n => { await p.until(`data.batch?.ids.length===${n}&&data.jobs.find(j=>j.id===data.active)?.step>8`, 'number ' + n, 60000); await control({steps_delay: 4}); await p.until(`!!document.querySelector('.drawing img:not([hidden])')`, 'its step picture'); await p.run('hideToast()'); };
    const done = async () => { await control({mode: 'ok', steps_delay: .004}); await p.until(`!data.active&&!data.batch&&!isBusy()`, 'the series is done', 60000); };
    const PLACES = [[390, 844], [412, 760], [844, 390], [1440, 900]], word = `document.documentElement.style.setProperty('text-size-adjust','130%')`, plain = `document.documentElement.style.removeProperty('text-size-adjust')`;
    await p.run(`{window.loads=[];new PerformanceObserver(l=>loads.push(...l.getEntries().map(e=>[new URL(e.name).pathname+new URL(e.name).search,e.transferSize]))).observe({type:'resource'});}`);
    const [aspect, ratio, name] = second ? ['9:16', 9 / 16, 'upright'] : ['16:9', 16 / 9, 'wide'];
    for (const count of [2, 3, 4, 6]) {
      await at([390, 844]); await begin(count, aspect, `${count} ${name} kites`); await until(2);
      const want = ['1 ready', '2 drawing', '3 waits', '4 waits'].slice(0, count), rest = count > 4 ? String(count - 4) : '';
      for (const size of PLACES) {
        const where = `${count} ${name} at ${size.join('x')}`; await at(size); const all = await kinds('#canvasSet', want, rest, where); lies(all, ratio, where, size);
        assert.match(all[1].src, /^\/api\/preview\//, 'the one that is drawn grows'); assert.match(all[0].src, /^\/api\/thumb\//, 'the finished one is there, and small'); await tidy(where); await look(`${name}-${count}-${size[0]}`);
        // Text at 130 %: the cells stay, and every word has its room.
        if (size[0] < 500) { await p.run(word); await sleep(120); assert.deepEqual(await p.run(OVERLAPS), [], where + ' with large letters'); assert.deepEqual((await cells('#canvasSet')).map(c => [c.w, c.h]), all.map(c => [c.w, c.h]), where + ' with large letters'); if (count > 3) await look(`${name}-${count}-${size[0]}-large-text`); await p.run(plain); await sleep(80); }
        if (count === 4 || count === 6 || size[0] === 390) {
          await isle.open(); const on = await kinds('#islePic', want, rest, where + ', on the island'); lies(on, ratio, where + ', on the island', size); assert.deepEqual(await hidden(), [], where + ', on the island'); await tidy(where + ', on the island'); await look(`${name}-${count}-${size[0]}-island`);
          if (size[0] === 390) assert.deepEqual(await p.run(OVERLAPS), [], where + ', on the island'); await isle.shut();
        }
      }
      if (count === 6) {
        // The first three stay, and the fourth cell goes along with the work.
        await at([390, 844]); const was = await cells('#canvasSet'); await control({steps_delay: .02}); await until(5); const now = await kinds('#canvasSet', ['1 ready', '2 ready', '3 ready', '5 drawing'], '2', 'the fifth one'); assert.deepEqual(now.map(c => [c.x, c.y, c.w, c.h]), was.map(c => [c.x, c.y, c.w, c.h]), 'nothing moved'); await tidy('the fifth one'); await look(`${name}-6-later`);
        // One that is not begun has its words too, also from the strip.
        await isle.open(); await p.click('#isleSeries .i-tile[data-at="5"]'); await p.until(`readDialog.open&&/^第 6 張/.test(${text('#readTitle')})&&!!${text('#readText')}`, 'a tile that waits'); await p.key('Escape', 27); await p.until('!readDialog.open'); await isle.shut();
        // The smallest phone: the cells of the island have room for the number, and it does not touch the button.
        await at([320, 568]); await isle.open(); lies(await cells('#islePic'), ratio, 'the island at 320', [320, 568]); await look(`${name}-6-320-island`);
        assert.deepEqual(await p.run(`(b=>[...document.querySelectorAll('#islePic .cell-number')].filter(n=>{const r=n.getBoundingClientRect();return r.right>b.left&&r.left<b.right&&r.bottom>b.top&&r.top<b.bottom;}).map(n=>n.textContent))(document.querySelector('#islePic .four-more').getBoundingClientRect())`), [], 'the number is free'); await isle.shut(); await at([390, 844]);
      }
      if (count === 4 && name === 'wide') {
        // A press opens a picture, and the way back leads to all of them. The one that is drawn stays the same one when it is done.
        await at([390, 844]); await p.click('#canvasSet .cell:nth-child(1)'); await p.until(`studio.current()===data.batch.ids[0]&&${shown('#canvasPhoto')}`, 'the first one'); assert.equal(await p.run(`document.querySelector('#toWall').innerText.trim()`), '這 4 張'); await p.click('#toWall'); await p.until(shown('#canvasSet'), 'all of them again');
        await p.click('#canvasSet .cell:nth-child(2)'); await p.until(`${shown('#canvasWaiting')}&&!${shown('#canvasSet')}`, 'the one that is drawn, large'); await tidy('one of them'); await p.click('#canvasWaiting'); await p.until(shown('#isleSheet'), 'its details'); await p.click('#isleFoot [data-act=show]'); await p.until(shown('#canvasSet'), 'from the island to all of them');
        await p.click('#canvasSet .cell:nth-child(2)'); const second = await p.run('data.active'); await control({steps_delay: .02}); await until(3); assert.equal(await p.run('studio.current()'), second, 'it stays'); await p.click('#toWall'); await p.until(shown('#canvasSet'));
        // The cells of the island lead there too, and the page that is loaded again shows all of them.
        await isle.open(); await p.click('#islePic .cell:nth-child(1)'); await p.until(`readDialog.open&&${text('#readTitle')}==='第 1 張，共 4 張'&&!!${text('#readText')}`, 'its words'); await tidy('the words of one of four');
        assert.match(await p.run(`document.querySelector('#readPicture').getAttribute('src')`), /^\/api\/thumb\//, 'with its picture');
        await p.click('#readNext'); await p.click('#readNext'); assert.match(await p.run(text('#readTitle')), /^第 3 張/); await p.until(`document.querySelector('#readPicture').getAttribute('src').startsWith('/api/preview/')&&document.querySelector('#readPicture').naturalWidth>0&&${text('#readNow figcaption')}==='正在畫'`, 'what is there so far'); await tidy('the words of one that is drawn'); await look('read-now');
        // One that still waits has its words too. A press on a picture makes it large, two fingers more so, and the way back leads to the words.
        await p.click('#readNext'); assert.deepEqual(await p.run(`[${text('#readText')},/^等待中/.test(${text('#readKind')}),${shown('#readPictures')},document.querySelector('#readCopy').disabled]`), ['4 wide kites', true, false, false], 'one that waits'); await tidy('the words of one that waits'); await look('read-waits');
        await p.key('Escape', 27); await p.until('!readDialog.open'); if (!await p.run(shown('#isleSheet'))) await isle.open(); await p.click('#islePic .cell:nth-child(4)'); await p.until(`readDialog.open&&/^第 4 張/.test(${text('#readTitle')})`, 'a cell that waits can be pressed');
        for (let n = 0; n < 3; n++) await p.click('#readPrev'); await p.click('#readNow button'); await p.until(`imagePreview.open&&!imagePreviewPhoto.hidden&&imagePreviewPhoto.naturalWidth>0`, 'large'); await p.key('Escape', 27); await p.until('!imagePreview.open&&readDialog.open', 'back to the words');
        const pinch = async () => { const [x, y] = await p.run(`(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector('#readPicture').getBoundingClientRect())`), touch = (type, ...at) => p.send('Input.dispatchTouchEvent', {type, touchPoints: at.map(([x, y], id) => ({x, y, id}))}); await touch('touchStart', [x - 15, y], [x + 15, y]); for (let i = 1; i <= 8; i++) await touch('touchMove', [x - 15 - i * 10, y], [x + 15 + i * 10, y]); await touch('touchEnd'); };
        await pinch(); await p.until(`imagePreview.open&&new DOMMatrix(getComputedStyle(imagePreviewPhoto).transform).a>1.5`, 'two fingers enlarge it'); await p.key('Escape', 27); await p.until('!imagePreview.open&&readDialog.open');
        await p.click('#readShow'); await p.until(`!readDialog.open&&!${shown('#isleSheet')}&&studio.current()===data.batch.ids[0]&&!${shown('#canvasSet')}`, 'from the island to the first one'); await p.click('#toWall'); await p.until(shown('#canvasSet'));
        await sleep(400); await p.run('window.before=1;location.reload()').catch(() => { }); await p.until(`window.before===undefined&&typeof studio!=='undefined'&&${shown('#canvasSet')}`, 'after a reload'); await kinds('#canvasSet', ['1 ready', '2 ready', '3 drawing', '4 waits'], '', 'after a reload');
        await p.run(`{window.loads=[];new PerformanceObserver(l=>loads.push(...l.getEntries().map(e=>[new URL(e.name).pathname+new URL(e.name).search,e.transferSize]))).observe({type:'resource'});}`);
      }
      await done();
      if (count === 6) {
        // Done, the last one is in the fourth cell. The button on it leads to all six, and so does the way back from one of them.
        await kinds('#canvasSet', ['1 ready', '2 ready', '3 ready', '6 ready'], '2', 'six are done'); await tidy('six are done'); await p.click('#setMore'); await p.until(`document.querySelectorAll('#canvasSet .ready').length===6`, 'all six'); assert.equal(await more('#canvasSurface'), ''); await look(`${name}-6-all`); await p.click('#canvasSet .cell:nth-child(5)'); await p.until(`studio.current()===data.last_batch.ids[4]`); await p.click('#toWall'); await p.until(`${shown('#canvasSet')}&&document.querySelectorAll('#canvasSet .ready').length===6`, 'all six again');
        await at([1440, 900]); await tidy('all six on a wide screen'); assert.deepEqual((await cells('#canvasSet')).map(c => c.n), ['1', '2', '3', '4', '5', '6']);
      }
    }
    // Nothing is fetched twice, and nothing in its full size.
    const twice = await p.run(`(()=>{const n={};for(const [u,size] of loads)if(/^\\/api\\/preview\\//.test(u)&&size>0)n[u]=(n[u]??0)+1;return Object.entries(n).filter(x=>x[1]>1).map(x=>x.join(' '))})()`); assert.deepEqual(twice, [], 'every step picture once');
    if (!second) return;
    // Among all pictures the large place shows them, and home says which one it is.
    // The pictures of one sentence are one group, and the wall begins with six groups.
    await at([390, 844]); for (const words of ['two more', 'and two']) { const before = await p.run(`data.jobs.filter(j=>j.status==='done').length`); await begin(2, '16:9', words); await p.until(finished(before + 2), words, 60000); await done(); }
    await begin(3, '16:9', 'three boats'); await until(2); await p.click('#newPicture'); await p.until('studio.home()'); await p.run(`document.querySelector('#toast').hidden||hideToast()`); assert.match(await p.run(text('#homeRow .run')), /^2 \/ 3/); await tidy('home meanwhile'); await look('home-390'); await p.click('#homeAll'); await p.until('studio.onWall()', 'the wall');
    for (const size of PLACES) { await at(size); await sleep(150); const all = await kinds('#canvasSet', ['1 ready', '2 drawing', '3 waits'], '', 'on the wall'); lies(all, 16 / 9, 'on the wall at ' + size, size); await tidy('on the wall at ' + size); await look(`wall-3-${size[0]}`); }
    await at([390, 844]); await p.click('#canvasSet .cell:nth-child(1)'); await p.until(`studio.current()===data.batch.ids[0]&&!studio.onWall()`); await p.click('#toWall'); await p.until(`${shown('#canvasSet')}&&!studio.onWall()`, 'the three first'); await p.click('#toWall'); await p.until('studio.onWall()'); await done();
    // One that failed says so, and so does one that was stopped. A press leads to the reason. With motion too.
    await p.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'no-preference'}]});
    await begin(4, '3:4', 'four lamps'); await until(2); await control({mode: 'oom', steps_delay: .02}); await p.until(`!data.active&&!data.batch&&data.jobs[0].status==='failed'`, 'the third one fails, and the batch goes on', 40000);
    let all = await cells('#canvasSet'); if (all.length !== 4) { await sleep(500); all = await cells('#canvasSet'); } assert.deepEqual(all.map(c => c.n + ' ' + c.kind), ['1 ready', '2 ready', '3 lost', '4 lost'], 'the last one is tried too'); assert.match(all[2].said, /沒畫成/); await p.run('hideToast()'); await sleep(300); lies(await cells('#canvasSet'), .75, 'one failed', [390, 844]); await tidy('one failed'); await look('failed-390'); await at([1440, 900]); await look('failed-1440'); await at([390, 844]);
    // The island says why, at its head and with the words of the one that failed.
    await isle.open(); assert.match(await p.run(`document.querySelector('#isleSub').checkVisibility()&&${text('#isleSub')}`), /顯存不足/, 'the reason at the head'); assert.equal(await p.run(text('#isleWay .bad .i-n')), '繪製', 'the step that broke'); await p.click('#islePic .lost'); await p.until(`readDialog.open&&/^沒畫成：顯存不足/.test(${text('#readKind')})`, 'the reason beside the words'); await tidy('the words of one that failed'); await look('read-failed'); await p.key('Escape', 27); await p.until('!readDialog.open'); await isle.shut();
    await p.click('#canvasSet .cell:nth-child(1)'); await p.until(`studio.current()===data.last_batch.ids[0]`); await p.click('#toWall'); await p.until(shown('#canvasSet')); assert.equal((await cells('#canvasSet')).length, 4, 'it is there afterwards too'); await p.click('#canvasSet .lost'); await p.until(shown('#canvasRetry'), 'the way to try again'); await tidy('why it failed'); assert.equal(await p.run(`[...document.querySelectorAll('.batch-strip button')].some(b=>b.textContent==='只留這張'&&b.checkVisibility())`), false, 'without a picture there is nothing to keep');
    await begin(4, '1:1', 'four bells'); await until(2); await p.click('#emergencyStop'); await p.until(`!data.active&&data.jobs[0].status==='failed'`, 'it stops'); await p.click('#newPicture').catch(() => { }); await p.run('studio.gather(data.jobs[0])'); await p.until(shown('#canvasSet')); all = await cells('#canvasSet'); assert.deepEqual(all.map(c => c.n + ' ' + c.kind), ['1 ready', '2 lost']); assert.match(all[1].said, /已停止/); await sleep(300); lies(await cells('#canvasSet'), 1, 'one was stopped', [390, 844]); await tidy('one was stopped'); await look('stopped-390');
    // Another picture after it is the news. The series that was stopped does not stand in its way.
    await sleep(4200); await begin(1, '1:1', 'one bell'); await p.until(`!data.active&&data.jobs[0].status==='done'&&${isle.says}==='畫好了'`, 'the new one is told', 20000); await p.run('studio.show(data.jobs[0])'); await sleep(2500); assert.notEqual(await p.run(isle.says), '停了');
    assert.equal(await p.run(`document.getAnimations().filter(a=>a.effect?.target?.closest?.('#canvasSet')).length`), 0, 'nothing in the cells moves by itself'); await p.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
    // Several changes of one's own photo: the photo stands beside them on the island, and it can be looked at.
    await control({mode: 'ok', steps_delay: .02}); await at([1440, 900]); await p.click('#newPicture'); await p.type('#prompt', ''); await p.file('#file1', [path.join(folder, 'photo.png')]); await p.until('!!slots[0]'); await p.run(`quantity.value='4';quantity.oninput()`); await send('make it blue'); await until(2);
    for (const size of [[390, 844], [1440, 900]]) { await at(size); lies(await kinds('#canvasSet', ['1 ready', '2 drawing', '3 waits', '4 waits'], '', 'changes of a photo'), .75, 'changes of a photo', size); await tidy('changes of a photo'); await look(`photo-${size[0]}`); await isle.open(); await tidy('changes of a photo, on the island'); await look(`photo-${size[0]}-island`); await p.click('#islePic .i-base'); await p.until(shown('#islePic .i-before'), 'the photo'); await p.click('#islePic .i-base'); await isle.shut(); }
    await p.click('#canvasSet .cell:nth-child(1)'); await p.until(`studio.current()===data.batch.ids[0]&&!${shown('#canvasSet')}`, 'the first change alone'); await sleep(300); await tidy('the first change of a photo'); await done();
  },
  async four2() { await flows.four(true); },
  async create() {
    assert.equal(await p.run(`document.querySelector('#desktop').dataset.view`), 'home');
    assert.equal(await p.run(`document.querySelector('#submit').disabled`), true, 'nothing to send yet');
    await tidy('start');
    await control({steps_delay: .06});
    await p.type('#prompt', '一隻紅狐狸站在樹林裡');
    await tidy('typed');
    await p.key('Enter', 13, 2);
    await p.until(shown('#canvasWaiting'), 'the waiting frame');
    await p.until(`/\\d+ ?\\/ ?25/.test(${text('#isleStep')})&&${shown('#isleStep')}`, 'steps are counted');
    assert.equal(await p.run(shown('#emergencyStop')), true);
    assert.equal(await p.run(`document.querySelector('#islePill').contains(document.querySelector('#emergencyStop'))`), true, 'stop is beside the progress');
    assert.match(await p.run(text('#canvasAsked')), /紅狐狸/);
    await tidy('waiting');
    await control({steps_delay: .4});
    await p.click('#canvasWaiting'); await p.until(shown('#isleSheet'), 'the sheet opens the page of what is drawn'); await isle.press('info');
    assert.match(await p.run(text('#infoPrompt')), /紅狐狸/); await p.until(`!${shown('#isleSheet')}`);
    await tidy('details while it draws');
    await p.run(`document.querySelector('#infoMore').open=true`);
    await p.click('text=本次 ComfyUI 設定');
    await p.until(shown('#graphFields'), 'the workflow can be read while the picture is drawn');
    assert.equal(await p.run(`!!data.active`), true, 'the picture is still drawn');
    await tidy('workflow while it draws');
    await p.key('Escape', 27);
    await p.until(`!document.querySelector('dialog[open]')`);
    await p.click('#infoClose');
    await control({steps_delay: .01});
    await p.until(finished(1));
    await p.until(shown('#canvasPhoto'), 'the result replaces the waiting frame');
    await p.until(`!${shown('#canvasWaiting')}`, 'the waiting frame goes away');
    assert.match(await p.run(text('#canvasSize')), /1920 × 1080/);
    assert.equal(await p.run(shown('#canvasCompare')), false, 'a new picture has nothing to compare with');
    assert.match(await p.run(`document.querySelector('#canvasSave').href`), /\/image\/[a-f0-9]{32}/);
    assert.equal(await p.run(shown('#reel')), false, 'one picture has no row of others');
    await tidy('result');
    await p.click('#canvasInfo');
    assert.match(await p.run(text('#infoPrompt')), /紅狐狸/);
    assert.match(await p.run(text('#infoDeep')), /種子\d+/); assert.equal(await p.run(`document.querySelector('#infoSent').open`), false, 'the words of the user come first'); await p.click('#infoPromptLabel');
    assert.equal(await p.run(`${text('#infoDeep')}.includes('不要出現'+data.jobs[0].result.negative)&&data.jobs[0].result.negative.length>9`), true, 'the negative prompt is shown');
    assert.equal(await p.run(text('#infoTyped')), '一隻紅狐狸站在樹林裡', 'the words of the user stay visible');
    await tidy('info'); await phones('info');
    await p.click('#infoWords'); await p.click('#wordsList>section:nth-child(2) .words-put');
    assert.equal(await p.run(`document.querySelector('#prompt').value===data.jobs[0].prompt`), true, 'the full description can be edited');
    await p.type('#prompt', ' ');
    // The shared copy has the same pixels and no prompt.
    assert.deepEqual(await p.run(`(async()=>{const url=document.querySelector('#infoExtra a').href,read=async u=>{const b=await(await fetch(u)).arrayBuffer();return new TextDecoder('latin1').decode(b).includes('KSampler')};return [await read(url),await read(url.split('?')[0])]})()`), [false, true]);
    await p.key('Escape', 27);
    assert.equal(await p.run(shown('#info')), false, 'Escape closes the panel');
    await p.click('#canvasLarge');
    await p.until(shown('#imagePreviewPhoto'), 'the large picture');
    await tidy('large');
    await p.key('Escape', 27);
    await p.until(`!document.querySelector('dialog[open]')`);
    await p.click('#home');
    await p.until(`!studio.making()&&studio.current()===data.jobs[0].id&&${shown('#canvasPhoto')}&&${shown('#about')}`, 'all pictures begin with the newest one');
  },
  async line() {
    const line = `JSON.stringify((data.line??[]).map(x=>x.text))`, box = `document.querySelector('#prompt').value`;
    // One and the same time: with an empty box, with words in it, and while the longer text is still to be written.
    const pace = `document.querySelector('#wayBox .sum .w')?.textContent??''`; await p.until(`/約 .+秒/.test(${pace})`, 'the time before a word is typed'); const empty = await p.run(pace);
    await p.type('#prompt', 'a harbour'); await sleep(500);
    assert.equal(await p.run(pace), empty);
    await p.type('#prompt', '');
    assert.equal(await p.run(`(o=>kindOf({options:{...o,expand:true}})===kindOf({options:{...o,expanded:true}})&&kindOf({options:o})!==kindOf({options:{...o,expand:true}}))({preset:'quality',detail:'full'})`), true);
    assert.match(await p.run(`document.querySelector('#prompt').placeholder`), /寫一句話/);
    await control({steps_delay: 1.5}); // It is still drawn while the list is read and changed.
    await send('first harbour');
    await p.until(shown('#canvasWaiting'), 'the first one is drawn');
    for (const words of ['second harbour', 'third harbour', 'fourth harbour']) {
      await p.type('#prompt', words);
      await p.until(`${text('#submit')}==='加入排隊'&&!document.querySelector('#submit').disabled`, 'the button says that it waits');
      await p.click('#submit');
      await p.until(`${line}.includes('${words}')`, words + ' waits');
    }
    assert.equal(await p.run(box), '', 'the box is free for the next idea');
    await p.type('#prompt', 'fifth harbour'); await p.until(`${text('#submit')}==='加入排隊'&&!document.querySelector('#submit').disabled`, 'one more'); await p.click('#submit'); await p.until(`${line}.includes('fifth harbour')`, 'it waits too');
    // The answer comes after the list has forgotten the job. The words are back all the same.
    await p.run(`(()=>{const real=window.fetch;window.fetch=async(u,...r)=>{const answer=await real(u,...r);if(String(u)==='/api/unqueue'){window.fetch=real;const gone=JSON.parse(r[0].body).ids[0];while(data.jobs.some(j=>j.id===gone&&j.status==='waiting')){await poll();await new Promise(done=>setTimeout(done,50));}}return answer;};})()`);
    await p.run(`void leaveLine([data.line.find(x=>x.text==='fifth harbour').id])`); await p.until(`${box}==='fifth harbour'&&/已取消，提示詞已放回輸入框/.test(${text('#toastText')})`, 'its words are back in the box'); await p.type('#prompt', '');
    await p.until(`${text('#isleMore')}==='+3'&&${shown('#isleMore')}`, 'the island counts them'); assert.match(await p.run(`document.querySelector('#runtimeOpen').getAttribute('aria-label')`), /3 件在排隊/);
    assert.deepEqual(await p.run(`[studio.home(),document.querySelectorAll('#homeRow>.run').length]`), [true, 1], 'home stays, and shows the running job'); await tidy('three wait, at home'); await p.click('#homeRow>.run');
    assert.equal(await p.run(`document.querySelector('#canvasWaiting').checkVisibility()&&${text('#canvasAsked')}`), 'first harbour', 'one press leads to it');
    await tidy('three wait'); await isle.open(); await tidy('three wait, on the page of the island');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#isleRows [data-act=cancel]')].map(b=>[b.getAttribute('aria-label'),/下一件/.test(b.closest('.i-row').textContent)])`), [['取消：second harbour', true], ['取消：third harbour', false], ['取消：fourth harbour', false]], 'what waits, and which one is next');
    // The list shows all of it, and any one of them can be taken out.
    const rows = `JSON.stringify([...document.querySelectorAll('#queueList li b')].map(x=>x.textContent))`, leave = words => `[...document.querySelectorAll('#queueList button')].find(b=>b.getAttribute('aria-label')==='取消：${words}')`;
    await p.click('#lineOpen');
    await p.until(`${rows}===JSON.stringify(['first harbour','second harbour','third harbour','fourth harbour'])`, 'what is drawn and what waits');
    assert.equal(await p.run(text('#queueNote')), '排隊 3 件。');
    await tidy('the list of what waits');
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'queue.png'));
    await p.run(`${leave('third harbour')}.click()`);
    await p.until(`${line}===JSON.stringify(['second harbour','fourth harbour'])`, 'the one in the middle leaves');
    await p.until(`${rows}===JSON.stringify(['first harbour','second harbour','fourth harbour'])`, 'and it is gone from the list');
    // Pictures of a training wait in the same list. Its answers are put here, because a real one needs minutes.
    await p.run(`(async()=>{const put=(what,body)=>fetch('/api/training/'+encodeURIComponent('水彩')+'/'+what,{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(body)});
      const c=document.createElement('canvas');c.width=640;c.height=480;await put('create',{});for(const [f,colour] of [['a.png','#c66'],['b.png','#6c6'],['c.png','#66c']]){const x=c.getContext('2d');x.fillStyle=colour;x.fillRect(0,0,640,480);await put('picture',{file:f,data:c.toDataURL().split(',')[1]});}window.drawn3=true;})()`);
    await p.until(`window.drawn3`, 'three pictures are there');
    await p.run(`(()=>{const real=window.fetch;window.gone=[];window.back=()=>{window.fetch=real;};const waits=[{place:1,step:'describe',file:'b.png'},{place:2,step:'cut',file:'c.png'}];
      window.fetch=(url,options)=>{if(url==='/api/training')return Promise.resolve(Response.json({styles:[],running:'水彩',run:{name:'水彩',step:'describe',file:'a.png',text:'',done:1,total:3,key:'k',stopping:false,waits:waits.filter(w=>!window.gone.includes(w.place))}}));
        if(url.endsWith('/unqueue')&&url.startsWith('/api/training/')){const b=JSON.parse(options.body);if(b.key==='k')window.gone.push(...b.places);return Promise.resolve(Response.json({}));}return real(url,options);};})()`);
    await p.until(`${rows}===JSON.stringify(['first harbour','a.png','b.png','c.png','second harbour','fourth harbour'])&&[...document.querySelectorAll('#queueList img')].every(x=>x.naturalWidth>0)`, 'the training is in the list too, with its pictures');
    await tidy('the list with a training'); await weights('the list of what waits');
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'queue-training.png'));
    await p.size(390, 844); await tidy('the list on a phone');
    if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(200); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'queue-phone.png')); }
    await p.size(1366, 768);
    // Another part of the page can add its own work.
    await p.run(`window.otherRows=[1];queue.join(()=>otherRows.map(n=>({id:'talk'+n,title:'a question',sub:'對話',word:'取消',act:async()=>{otherRows=[];}})))`);
    await p.until(`${rows}.includes('a question')`, 'work of another kind'); await p.run(`${leave('a question')}.click()`);
    await p.until(`!${rows}.includes('a question')&&!otherRows.length`, 'it leaves in its own way');
    await p.run(`${leave('b.png')}.click()`);
    await p.until(`${rows}===JSON.stringify(['first harbour','a.png','c.png','second harbour','fourth harbour'])`, 'one picture of it leaves');
    assert.equal(await p.run(`JSON.stringify(gone)`), '[1]');
    await p.run(`back()`);
    await p.until(`${rows}===JSON.stringify(['first harbour','second harbour','fourth harbour'])`);
    await p.click('#queueDialog .image-preview-close');
    await p.until(`!document.querySelector('#queueDialog').open`);
    await p.type('#prompt', 'third harbour'); await p.click('#submit');
    await p.until(`${line}===JSON.stringify(['second harbour','fourth harbour','third harbour'])`, 'it can come back');
    await isle.open(); await p.click('#lineOpen'); await p.until(`!${shown('#isleSheet')}`); await p.run(`${leave('fourth harbour')}.click()`);
    await p.until(`${line}===JSON.stringify(['second harbour','third harbour'])`); await p.click('#queueDialog .image-preview-close');
    await p.type('#prompt', 'fourth harbour'); await p.click('#submit');
    await p.until(`${line}===JSON.stringify(['second harbour','third harbour','fourth harbour'])`);
    await isle.open(); await isle.press('cancel', await p.run(`data.line.at(-1).id`));
    await p.until(`${line}===JSON.stringify(['second harbour','third harbour'])`, 'the last one leaves');
    await p.until(`${box}==='fourth harbour'`, 'its words are back'); assert.equal(await p.run(shown('#isleSheet')), true, 'the page stays open'); await isle.shut();
    await p.type('#prompt', '');
    // A stop ends one job. The next one starts and takes the canvas.
    await p.click('#emergencyStop');
    await p.until(`document.querySelector('#homeRow>.run')?.title==='second harbour'`, 'the next one is in its square');
    assert.equal(await p.run(box), 'first harbour', 'the stopped words are back');
    await p.until(`/停了.*接著畫下一件/.test(${isle.told})`, 'and it is told');
    await p.type('#prompt', ''); await p.click('#homeRow>.run'); await p.until(`${text('#canvasAsked')}==='second harbour'`, 'the next one is on the canvas');
    await p.click('#historyToggle');
    await p.until(`[...document.querySelectorAll('#jobs .actions button')].some(b=>b.textContent==='取消排隊')`, 'a waiting job is in the library');
    await p.until(`studio.current()===data.jobs.find(j=>asked(j)==='second harbour')?.id`, 'the canvas follows the next one');
    assert.equal(await p.run(shown('#history')), true, 'the library stays open meanwhile');
    await tidy('library with a waiting job');
    await p.click('#historyClose');
    await control({steps_delay: .01});
    await p.until(finished(2), 'the rest is drawn');
    await p.until(`${text('#isleMore')}===''`);
    // The later picture is not on the canvas. The island offers it.
    await p.until(`${isle.says}==='畫好了'&&${shown('#isleSay')}`, 'the island says that it is done'); await isle.open(); assert.match(await p.run(text('#isleAsked')), /third harbour/);
    await p.click('#isleFoot [data-act=show]');
    await p.until(`${text('#saidWords')}==='third harbour'`, 'the later picture is on the canvas');
    // The same settings again, as often as wanted.
    await control({steps_delay: .2});
    await p.click('#canvasAgain');
    await p.until(`!!data.active&&!sending`, 'one more'); // The answer to the click puts the new job on the canvas.
    await p.run(`studio.show(data.jobs.find(j=>j.result))`);
    const still = await p.run(room);
    await p.click('#canvasAgain');
    await p.until(`data.line?.length===1`, 'and another one waits');
    await p.until(`${text('#isleMore')}==='+1'`); assert.equal(await p.run(room), still, 'the queue leaves the picture alone');
    await p.run(`studio.show(data.jobs.filter(j=>j.result)[1])`);
    await control({steps_delay: .01});
    await p.until(finished(4), 'both are drawn');
    await p.until(`${isle.says}==='畫好了'&&${shown('#islePill')}`, 'the page says so'); assert.equal(await p.run(room), still, 'the message leaves it alone');
    await tidy('news beside the picture');
    assert.equal(await p.run(`new Set(data.jobs.filter(j=>j.result).slice(0,3).map(j=>j.result.seed)).size`), 3, 'each has its own seed');
    // Words come back by key and by a click.
    await p.run(`document.querySelector('#prompt').focus()`);
    await p.key('ArrowUp', 38);
    assert.equal(await p.run(box), 'third harbour', 'arrow up brings the last words back');
    await p.type('#prompt', 'something else');
    await p.key('ArrowUp', 38);
    assert.equal(await p.run(box), 'something else', 'words in the box stay');
    await p.run('hideNotice()'); await p.click('#backToLook'); await p.click('#aboutWords'); await p.click('#aboutUse');
    assert.equal(await p.run(box), await p.run(text('#aboutWords')), 'a click on the words does the same');
    // From picture to picture without a look for the button. The words were for a new one, so the switch turns them.
    await p.click('#modeEdit');
    await p.until(`!!slots[0]&&${shown('#modePicture')}`, 'the picture is the base');
    assert.equal(await p.run(shown('#canvasEdit')), false);
    await make('make it blue');
    assert.equal(await p.run(`previous.id===data.jobs[0].id&&document.querySelector('#barPicture').getAttribute('src')===(data.jobs[0].result.thumb_url||data.jobs[0].result.url)&&!${shown('#baseUse')}`), true, 'the bar changes the newest picture now');
    await tidy('go on');
    await make('make it green');
    await p.click('#newPicture');
    assert.deepEqual(await p.run(`[slots[0],${shown('#modePicture')},studio.home()]`), [null, false, true], 'the next words draw a new picture, and they have a page of their own');
    await tidy('new picture'); await p.click('#homeRow>.sq');
    assert.equal(await p.run(shown('#canvasPhoto')), true, 'the picture is still there');
  },
  // The island: what goes on, in one glance, and the page of it that grows out of it. On phones, on a phone on its side, and on a desktop.
  async island() {
    const sizes = [[390, 844], [320, 568], [844, 390], [1440, 900]], sheet = shown('#isleSheet'), closed = `!${sheet}`, pill = shown('#islePill'), hand = fingersOf(p);
    const at = async ([w, h]) => { if (w > 900) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); await sleep(120); };
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(150); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `island-${name}.png`)); } };
    const frame = `(r=>r.width/r.height)(document.querySelector('.i-frame').getBoundingClientRect())`, wide = `Math.round(document.querySelector('#islePill').getBoundingClientRect().width)`;
    // Closed it lies on nothing that somebody needs, and open all of it is on the screen, with its buttons.
    const free = async where => assert.deepEqual(await p.run(`(()=>{const out=[],r=document.querySelector('#islePill').getBoundingClientRect();if(r.left<0||r.right>innerWidth||r.top<0||r.height<40)out.push('it is at '+[r.left,r.top,r.right,r.bottom]);
      for(const e of document.querySelectorAll((${isle.rest}?'#canvasPhoto,':'')+'[data-keep]:not([data-keep=soft]),.topbar button,.topbar summary')){if(!e.checkVisibility())continue;const k=e.getBoundingClientRect();if(Math.min(r.right,k.right)-Math.max(r.left,k.left)>1&&Math.min(r.bottom,k.bottom)-Math.max(r.top,k.top)>1)out.push('it covers '+(e.id||e.className));}return out;})()`), [], where);
    const inside = async where => assert.deepEqual(await p.run(`(()=>{const out=[],w=innerWidth,h=innerHeight,r=document.querySelector('#isleSheet').getBoundingClientRect();if(r.left<0||r.right>w||r.top<0||r.bottom>h)out.push('the page is at '+[r.left,r.top,r.right,r.bottom]+' in '+[w,h]);
      for(const b of document.querySelectorAll('#isleFoot button,#isleShut')){const k=b.getBoundingClientRect();if(k.bottom>h||k.right>w||k.height<44||k.width<44)out.push((b.textContent||b.id)+' '+[k.width,k.height,k.bottom]);}return out;})()`), [], where);
    const everywhere = async (name, check = async () => { }) => {
      for (const size of sizes) {
        const where = `${name} at ${size.join('x')}`; await at(size); await p.until(pill, where); await free(where); await tidy(where); await look(`${name}-${size[0]}`);
        await isle.open(); await inside(where); await tidy(where + ', open'); await check(where, size); await look(`${name}-open-${size[0]}`);
        if (size[0] === 390) { await phones(where + ', open'); await at(size); }
        await isle.shut();
      }
    };
    const shape = (w, h) => async where => assert.ok(Math.abs(await p.run(frame) / (w / h) - 1) < .02, `${where}: the frame has the shape of the picture, ${await p.run(frame)}`);
    await p.phone(390, 844); assert.equal(await p.run(isle.rest), true, 'nothing goes on, so it says no more than the card');

    // From the first moment on the frame is there in its shape, and nothing below it moves until the picture is done.
    await control({steps_delay: .22}); await p.pick('#aspect', '3:4'); await send('一隻白貓坐在窗邊'); await p.until(`!${isle.rest}&&!!data.active`);
    await isle.open(); await shape(1248, 1664)('before the first step'); assert.equal(await p.run(shown('.i-now')), false); assert.match(await p.run(text('.i-cap')), /^3:4 直式1248 × 1664$/);
    await p.run(`(()=>{window.places=new Set();window.stages=new Set();window.watching=true;(function f(){if(!watching)return;if(data.active&&!document.querySelector('#isleSheet').hidden){places.add(['.i-frame','.i-cap','#isleWay','#isleWhat','#isleFoot'].map(q=>{const r=document.querySelector(q).getBoundingClientRect();return [r.left,r.top,r.width].map(Math.round);}).join());stages.add(document.querySelector('#isleWay .now')?.dataset.key);}requestAnimationFrame(f);})();})()`);
    await p.until(`${shown('.i-now')}&&data.jobs[0].step>6`, 'the picture so far'); await tidy('it is drawn');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#isleWay li')].map(e=>e.className.trim()+' '+e.querySelector('.i-n').textContent).filter(t=>!/核對|重畫/.test(t))`), ['done 等待顯卡', 'done 載入模型', 'done 補寫細節', 'now 繪製', 'next 收尾']);
    assert.match(await p.run(text('#isleWay .now')), /^繪製\d+ 秒\d+ \/ 25 步\d+%$/); assert.match(await p.run(text('#isleWay [data-key=write] .i-t')), /^\d+ 秒$/, 'what the page saw has its time');
    assert.match(await p.run(text('#isleSub')), /^繪製中已用 \d+ 秒/); assert.match(await p.run(text('#isleBig')), /^(剩 .+秒|快好了)$/);
    // The end comes into the same page: the picture in the same frame, and other buttons. Nothing closes.
    await p.until(`!data.active&&${text('#isleBig')}==='畫好了'`, 'it is done'); await p.run(`watching=false`); assert.equal(await p.run(sheet), true, 'the page stays'); await shape(1248, 1664)('when it is done');
    await p.until(`/\\/(image|api\\/thumb)\\//.test(document.querySelector('.i-now').src)`, 'the finished picture'); assert.deepEqual(await p.run(`[places.size,stages.has('write')&&stages.has('draw')]`), [1, true], 'nothing jumped: ' + await p.run(`[...places].join(' | ')`));
    assert.equal(await p.run(text('#isleFoot')), '看這張圖'); await tidy('done'); await look('done-open-390'); await p.click('#isleFoot [data-act=show]'); await p.until(`${closed}&&studio.current()===data.jobs[0].id`); await p.until(isle.rest, 'what was seen is no news');

    // Every way in and out. On a phone the finger rests on the same place.
    await control({steps_delay: .2}); await p.pick('#aspect', '16:9'); await p.click('#newPicture'); await send('海邊的小屋'); await p.until(`data.jobs[0].step>1&&!!data.active`); await control({steps_delay: 1.5});
    const press = async q => { await hand.press(await hand.box(q)); };
    await press('#runtimeOpen'); await p.until(sheet, 'a press opens it'); await p.until(`!document.querySelector('.i-fly')`); assert.equal(await p.run(`document.querySelector('#isleSheet').contains(document.activeElement)`), true, 'the focus goes along'); await shape(1920, 1080)('a wide one');
    await press('#isleShut'); await p.until(closed, 'the arrow'); assert.equal(await p.run(`document.activeElement.id`), 'runtimeOpen', 'the focus is back');
    await isle.open(); await isle.shut();
    await isle.open(); const foot = await p.run(`document.querySelector('#isleSheet').getBoundingClientRect().bottom`), head = await hand.box('#isleHead'); await hand.push([head[0], head[1]], [head[0], head[1] - 20], true); await sleep(250); if (await p.run(sheet)) { await hand.push([150, foot - 30], [150, foot - 170]); } await p.until(closed, 'a push upwards');
    await p.run(`{const Real=CloseWatcher;window.CloseWatcher=class extends Real{constructor(...a){super(...a);window.watcher=this;}};}`); await isle.open(); await p.until('!!window.watcher'); await p.run(`watcher.requestClose()`); await p.until(closed, 'the way back of the phone'); assert.equal(await p.run(`!!data.active`), true, 'closing ends nothing');
    // The keyboard: Enter opens it, Tab stays in it.
    await at([1440, 900]); await isle.open(); const drawn = await p.run(`studio.current()`); const [lx, ly] = await hand.box('#newPicture'); const below = await p.run(`(e=>e?.id||e?.className)(document.elementFromPoint(${lx},${ly}))`); await p.press(lx, ly); await p.until(closed, `a press beside it, at ${[lx, ly].map(Math.round)} on ${below}`); assert.deepEqual(await p.run(`[studio.current(),studio.making()]`), [drawn, false], 'and it presses nothing below');
    await p.run(`document.querySelector('#runtimeOpen').focus()`); await p.key('Enter', 13); await p.send('Input.dispatchKeyEvent', {type: 'char', text: '\r'}); await p.until(sheet, 'Enter'); for (let i = 0; i < 12; i++) await p.key('Tab', 9); assert.equal(await p.run(`document.querySelector('#isleSheet').contains(document.activeElement)`), true); await isle.shut();
    // Its page keeps the place where somebody reads while the numbers go on, and what was unfolded stays so.
    await at([320, 568]); await isle.open(); await isle.press('sent'); await p.run(`document.querySelector('#isleScroll').scrollTop=90`); const [place, step] = await p.run(`[document.querySelector('#isleScroll').scrollTop,data.jobs[0].step]`); assert.ok(place > 40, 'there is something to scroll');
    await p.until(`data.jobs[0].step>=${step + 3}`, 'it goes on'); assert.deepEqual(await p.run(`[document.querySelector('#isleScroll').scrollTop,document.querySelector('.i-sent').checkVisibility()]`), [place, true]); await isle.shut();
    await control({steps_delay: 9});
    // Beside an open keyboard only the picture is left, and whoever writes keeps the caret.
    await p.phone(390, 844); await p.click('#prompt'); await p.phone(390, 420); await p.run(`(e=>{e.value='雨後的街道';e.dispatchEvent(new Event('input',{bubbles:true}));e.setSelectionRange(2,2);})(document.querySelector('#prompt'))`); await p.until(`!${shown('#isleSay')}`, 'it is small while somebody writes'); await free('while somebody writes'); await look('writing-390');
    const caret = `[document.activeElement.id,document.querySelector('#prompt').selectionStart]`; await press('#runtimeOpen'); await p.until(sheet); assert.deepEqual(await p.run(caret), ['prompt', 2]); await look('writing-open-390'); await press('#isleShut'); await p.until(closed); assert.deepEqual(await p.run(caret), ['prompt', 2]); await p.type('#prompt', '');
    await p.run(`document.activeElement.blur()`); await at([1440, 900]);
    // One press stops, and the second one hits nothing else.
    assert.equal(await p.run(`!!data.active&&${shown('#emergencyStop')}`), true); const [canvas, x, y] = await p.run(`(r=>[studio.current(),r.x+r.width/2,r.y+r.height/2])(document.querySelector('#emergencyStop').getBoundingClientRect())`); await p.press(x, y); await p.press(x, y); await sleep(150); await p.press(x, y);
    await p.until(`!data.active&&data.jobs[0].status==='failed'&&${isle.says}==='停了'`, 'it stops'); assert.deepEqual(await p.run(`[!document.querySelector('dialog[open]'),${sheet},document.querySelector('#history').hidden,data.jobs.length]`), [true, false, true, 2]); await tidy('stopped');
    await control({steps_delay: .01}); await p.until(isle.rest, 'a stop is no news for long', 8000);
    await at([390, 844]); await control({steps_delay: .2}); await send('海邊的小屋'); await p.until(`data.jobs[0].step>1&&!!data.active`); await control({steps_delay: 1.5}); await isle.open(); const [sx, sy] = await hand.box('#isleFoot [data-act=stop]'); for (const wait of [30, 120, 0]) { await hand.press([sx, sy]); await sleep(wait); }
    await p.until(`!data.active&&${text('#isleBig')}==='停了'`, 'it stops from its page too'); assert.deepEqual(await p.run(`[${sheet},data.jobs.length]`), [true, 3]); await p.until(`${text('#isleFoot')}==='回到輸入框'`); assert.match(await p.run(text('#isleWay .halt')), /停在第 \d+ \/ 25 步/); await tidy('stopped, on its page'); await look('stopped-open-390'); await isle.shut(); await p.type('#prompt', '');

    // Work of all kinds at once: a series, two that wait, and a training. The earlier pictures go, so that the strip has room.
    await p.run(`changeArchive(data.jobs.map(j=>j.id),true).then(()=>poll())`); await p.until(`!data.jobs.length`); await p.run('hideToast()');
    await p.run(`(()=>{const real=window.fetch;window.fetch=async(u,...r)=>{const way=String(u).split('?')[0];if(way==='/api/training'&&window.list)return Response.json({runs:[],running:'',run:null,last:null,...list});if(way==='/api/training-progress'&&window.far)return Response.json(far);return real(u,...r);};
      window.list={running:'水墨',run:{name:'水墨',step:'train',text:'',done:400,total:1000,stopping:false}};window.far={going:true,step:'train',phase:'train',done:420,total:1000,left:3900,after:0,loss:[420,.064],curve:Array.from({length:42},(_,i)=>[i*10+10,.06+.1*Math.exp(-i/9)])};document.querySelector('#trainDialog').dispatchEvent(new Event('close'));})()`);
    await p.until(`/小時/.test(${isle.says})`, 'the training alone'); await everywhere('training', async where => { const said = await p.run(text('#isleSheet')); for (const part of [/剩 1 小時 5 分/, /訓練「水墨」/, /誤差 0\.064/, /420 \/ 1000 步42%/]) assert.match(said, part, where); });
    await at([1440, 900]); await control({steps_delay: .12}); await p.run(`quantity.value='4';quantity.oninput()`); await send('四盞燈籠'); await p.until(`data.batch?.ids.length===2&&data.jobs[0].step>2`, 'the second one'); await control({steps_delay: 2.5});
    for (const words of ['雨後的街道', '山上的小屋']) { await p.run(`quantity.value='1';quantity.oninput()`); await send(words); await p.until(`${text('#prompt')}===''`).catch(() => { }); } await p.until(`data.line?.length===2`, 'two wait');
    await p.until(`${shown('#isleSigns .i-ring')}&&${text('#isleOf')}==='2/4'&&${text('#isleMore')}==='+2'`, 'all of it is on the desktop'); await p.run('hideToast()');
    const crowded = `[...document.querySelectorAll('#islePic .waits')].filter(c=>{const n=c.querySelector('.cell-number').getBoundingClientRect(),s=c.querySelector('span'),t=document.createRange();t.selectNodeContents(s);const w=t.getBoundingClientRect();return getComputedStyle(s).opacity!=='0'&&w.right>n.left&&w.left<n.right&&w.bottom>n.top&&w.top<n.bottom;}).map(c=>c.innerText)`;
    await everywhere('busy', async (where, [w]) => {
      assert.match(await p.run(text('#isleSeries')), /第 2 張，共 4 張全部剩/); assert.deepEqual(await p.run(`[...document.querySelectorAll('#islePic .cell')].map(t=>t.classList[1])`), ['ready', 'drawing', 'waits', 'waits'], where);
      assert.ok(await p.run(`[...document.querySelectorAll('#islePic .cell')].every(t=>{const r=t.getBoundingClientRect();return r.width>=56&&r.height>=30&&Math.abs(r.width/r.height/(16/9)-1)<.05;})`), 'every cell has the shape of its picture'); assert.deepEqual(await p.run(crowded), [], where + ': the number stands free');
      assert.deepEqual(await p.run(`[...document.querySelectorAll('#isleRows .i-title')].map(e=>e.textContent.replace(/\\d+%/,'n%'))`).then(rows => rows.slice(0, 3)), ['雨後的街道', '山上的小屋', '訓練「水墨」'], where);
      assert.equal(await p.run(text('#isleFoot')), '停止整組畫完這張就停'); if (w === 1440) await weights('the page of the island');
    });
    // A turned phone is low, but without a keyboard the words have room while the caret is in the box.
    await at([844, 390]); await p.run(`document.querySelector('#prompt').focus()`); await sleep(100); assert.deepEqual(await p.run(`[document.activeElement.id,${shown('#isleSay')},${shown('#emergencyStop')}]`), ['prompt', true, true]); await p.run(`document.activeElement.blur()`);
    // One that waits is taken out, and one that is there already is shown.
    await at([390, 844]); await isle.open(); await isle.press('cancel', await p.run(`data.line[0].id`)); await p.until(`data.line.length===1&&data.line[0].text==='山上的小屋'&&document.querySelectorAll('#isleRows [data-act=cancel]').length===1`, 'it leaves the line'); assert.equal(await p.run(sheet), true);
    await p.click('#islePic .cell.ready'); await p.until('readDialog.open', 'its words'); await p.click('#readShow'); await p.until(`!readDialog.open&&${closed}&&studio.current()===data.batch.ids[0]`, 'the first one of the series'); await p.type('#prompt', '');
    await isle.open(); await p.click('#isleRows [data-key=train] .i-hit'); await p.until(`document.querySelector('#trainDialog').open&&${closed}`, 'the window of the training'); await shut();
    await isle.open(); await p.click('#lineOpen'); await p.until(`document.querySelector('#queueDialog').open&&${closed}`, 'the list of what waits'); await p.click('#queueDialog .image-preview-close');
    // Closed its width stands still while it counts.
    await control({steps_delay: .15}); await p.run(`{window.wide=new Set();window.counting=setInterval(()=>{if(data.batch?.current===data.jobs[0].id&&/^剩 \\d+ 秒$/.test(document.querySelector('#isleSay').textContent))wide.add(${wide});},50);}`);
    await p.until(`!data.active&&!data.line?.length`, 'all of it is done', 60000); await p.run(`clearInterval(counting)`); assert.ok(await p.run(`wide.size`) <= 2, 'its width stands still: ' + await p.run(`[...wide].join()`));
    await p.until(`/畫好了/.test(${isle.says})`); await isle.open(); assert.equal(await p.run(text('#isleBig')), '畫好了'); assert.match(await p.run(text('#isleRows')), /水墨/); await look('series-done-390');
    // The series ended while another picture waited. That is told too, and a press opens its pictures.
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#isleNeeds .i-title')].map(e=>e.textContent)`), ['畫好了：四盞燈籠']); await p.click('#isleNeeds .i-hit'); await p.until(`${closed}&&document.querySelectorAll('.batch-dialog[open] .batch-card').length===4`, 'all four of them'); await p.key('Escape', 27); await p.until(`!document.querySelector('.batch-dialog[open]')`);

    // One that failed while something else is looked at. It stays until somebody saw it.
    await p.run(`changeArchive(data.jobs.slice(2).map(j=>j.id),true).then(()=>poll())`); await p.until(`data.jobs.length===2`, 'fewer pictures, so that the strip has room');
    await p.run(`window.list={running:'',run:null,last:{name:'水墨',step:'train',failed:false}};window.far={going:false};for(const j of data.jobs)if(j.result){studio.show(j);break;}`); await control({mode: 'oom'}); await p.type('#prompt', '會失敗的一張'); await p.click('#submit'); await p.until(`!sending&&data.jobs[0].prompt.startsWith('會失敗')`); await p.run(`studio.show(data.jobs.find(j=>j.result))`);
    await p.until(`!data.active&&data.jobs[0].status==='failed'&&${isle.says}==='沒畫成'`, 'it failed'); await sleep(4500); await p.run(`studio.show(data.jobs.find(j=>j.result))`); await p.until(`!${isle.rest}`, 'and it stays');
    await everywhere('failed', async where => { assert.match(await p.run(text('#isleHead')), /沒畫成.*顯存/, where + ': ' + await p.run(text('#isleSheet'))); assert.deepEqual(await p.run(`[...document.querySelectorAll('#isleFoot button')].map(b=>b.textContent)`), ['放回去再試', '知道了']); });
    await at([390, 844]); await isle.open(); await isle.press('seen'); await p.until(closed); await p.until(`${isle.says}!=='沒畫成'`, 'it was seen'); await control({mode: 'ok', steps_delay: .02});
    // The training ended meanwhile. That is news until its window was open.
    await p.run(`window.list&&document.querySelector('#trainDialog').dispatchEvent(new Event('close'))`); await p.until(`/練好了/.test(${isle.says})&&${pill}`, 'the training is over'); await isle.open(); await isle.press('train'); await p.until(`document.querySelector('#trainDialog').open`); await shut(); await p.until(isle.rest, 'nothing is left');

    // A picture that is changed shows the one it began with, in the shape of the result.
    await p.run(`studio.show(data.jobs.find(j=>j.result))`); await p.click('#canvasEdit'); await p.click('#modeEdit'); await control({steps_delay: .4}); await send('把天空改成橘色'); await p.until(`!!data.active&&data.jobs[0].step>2`);
    await isle.open(); assert.equal(await p.run(shown('.i-before')), false); await press('.i-base'); await p.until(shown('.i-before'), 'the base is a press away'); await press('.i-base'); await p.until(`!${shown('.i-before')}`);
    const [bx, by] = await hand.box('.i-frame'); await hand.touch('touchStart', [bx, by]); await p.until(shown('.i-before'), 'and under a finger that rests'); await hand.touch('touchEnd'); await p.until(`!${shown('.i-before')}`); assert.equal(await p.run(sheet), true, 'letting go is no press');
    const guess = await p.run(`island.shape(data.jobs[0])`); await control({steps_delay: .01}); await p.until(`!data.active`); assert.deepEqual(await p.run(`data.jobs[0].result.size`), [guess.w, guess.h], 'the size that was said is the size that came'); await isle.shut();
  },
  // The card: a small sign at the top while nothing runs, a ring beside the work, and one block on the page of the island. The figures are made up here, so that every computer has the same.
  async card() {
    const sizes = [[390, 844], [360, 640], [844, 390], [1440, 900]], sheet = shown('#isleSheet'), hand = fingersOf(p);
    const at = async ([w, h]) => { if (w > 900) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); await sleep(120); };
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(150); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `card-${name}.png`)); } };
    const gpu = {name: 'NVIDIA GeForce RTX 5080', util: 3, used_mib: 1630, total_mib: 16300, temp_c: 41}, free = {gpu, memory: {free_mib: 40960, total_mib: 65536, low: false}, queue: {running: 0, pending: 0, models: []}, loaded: [], lease: {state: 'free', waiting: []}, outside: null};
    const other = {...free, gpu: {...gpu, util: 88, used_mib: 14344}, lease: {state: 'busy', environment: 'main', mine: false, task: 'image', label: '生圖', model: 'Qwen4', use: null, seconds: 57, waiting: []}}, drawing = {...free, gpu: {...gpu, util: 98, used_mib: 14670}, queue: {running: 1, pending: 0, models: []}, lease: {...other.lease, environment: 'test', mine: true}};
    const kept = {...free, memory: {free_mib: 28000, total_mib: 130800, low: false}, gpu: {...gpu, used_mib: 13040}, lease: {...other.lease, state: 'warm', environment: 'test', mine: true, task: 'warm'}}, crowded = {...free, gpu: {...gpu, used_mib: 13040}, outside: {model: 'guest:7b', mib: 9800}}, silent = {...free, gpu: null, memory: null, queue: null, lease: null};
    const given = async (value, says) => { await p.run(`window.card=${JSON.stringify(value)}`); const seen = value?.gpu?.used_mib ?? null; await p.until(`(metricsNext=0,void refreshHardware(),(hardware?.gpu?.used_mib??null)===${seen}&&JSON.stringify(hardware?.lease??null)===JSON.stringify(card.lease??null))`, 'the page has read the card'); if (says) await p.until(`${isle.says}===${JSON.stringify(says)}`, 'it says ' + says); };
    await p.run(`(()=>{const real=window.fetch;window.card=${JSON.stringify(free)};window.reads=0;window.wanted=[];window.fetch=async(u,...r)=>{const way=String(u).split('?')[0];
      if(way==='/api/gpu-status'){reads++;if(card==='gone')throw TypeError('Failed to fetch');return Response.json({...card,sampled_at:new Date().toISOString()});}
      if(way==='/api/gpu-release'){wanted.push(r[0].body);return Response.json({ok:true,message:'已釋出'});}
      if(way==='/api/training'&&window.list)return Response.json({runs:[],running:'',run:null,last:null,...list});if(way==='/api/training-progress'&&window.far)return Response.json(far);return real(u,...r);};})()`);

    // The sign lies in a line of its own: whatever is on the page, no picture, no button and no word is below it.
    const lone = async where => assert.deepEqual(await p.run(`(()=>{const out=[],pill=document.querySelector('#islePill'),r=pill.getBoundingClientRect();if(!pill.checkVisibility({visibilityProperty:true}))return ['it is not there'];if(r.left<0||r.right>innerWidth||r.top<0||r.bottom>64||r.height<40||r.width<44)out.push('it is at '+[r.left,r.top,r.right,r.bottom]);
      if(matchMedia('(pointer:coarse)').matches&&r.height<44)out.push('it is '+r.height+' high');if(document.querySelector('#isle').getAnimations({subtree:true}).some(a=>a.animationName!=='breathe'))out.push('it moves');
      for(let x=r.left+1;x<r.right;x+=6)for(let y=r.top+1;y<r.bottom;y+=6)for(const e of document.elementsFromPoint(x,y))if(!e.closest('#isle')&&e.matches('img,video,canvas,button,a,input,textarea,select,summary,h1,h2,h3,p,b,span'))out.push('below it is '+(e.id||e.className||e.nodeName));return [...new Set(out)];})()`), [], where);
    const everywhere = async name => { for (const size of sizes) { const where = `${name} at ${size.join('x')}`; await at(size); assert.equal(await p.run(isle.rest), true, where); await lone(where); await tidy(where); await look(`${name}-${size.join('x')}`); } };
    const wall = async () => { await p.run(`(b=>b.checkVisibility()&&b.click())(document.querySelector('#toWall'))`); await p.until(`document.querySelector('#desktop').classList.contains('wall')`, 'all the pictures'); await sleep(300); };
    await given(free, '顯卡空閒'); await everywhere('first'); await phones('the sign'); await at([390, 844]);
    await control({steps_delay: 0}); for (const words of ['一隻白貓坐在窗邊', '海邊的小屋', '四盞燈籠', '山上的小屋', '雨後的街道', '一片葉子']) await make(words); await p.run('hideToast()'); await p.until(isle.rest); await p.run(`studio.show(data.jobs[0])`); await everywhere('picture');
    await p.click('#newPicture'); await everywhere('writing'); await p.type('#prompt', ''); await p.click('#backToLook'); await at([390, 844]); await wall(); await everywhere('wall'); await at([1440, 900]); await p.click('#historyToggle'); await sleep(300); await lone('beside the library'); await p.click('#historyClose');

    // What it says, to the eye and to whoever listens. The ring is the memory in use.
    const ring = `(c=>Math.round(100*(1-parseFloat(c.style.strokeDashoffset||getComputedStyle(c).strokeDashoffset)/parseFloat(getComputedStyle(c).strokeDasharray))))(document.querySelector('#isleMark circle+circle'))`, tone = `document.querySelector('#isle').dataset.tone`;
    // The light of the card says that it answers. [its colour, the name of the animation, whether its strength changes]
    const moves = on => p.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: on ? 'no-preference' : 'reduce'}]});
    const light = `[...document.querySelectorAll('#islePill .i-ring.live')].filter(e=>e.checkVisibility()).flatMap(e=>{const a=e.getAnimations({subtree:true})[0],s=getComputedStyle(e,'::before'),how=e.matches('.calm')?'calm':'work';if(!a)return [how,'still',s.opacity>.5];a.pause();a.currentTime=0;const from=+s.opacity;a.currentTime=a.effect.getTiming().duration-50;const to=+s.opacity;a.play();return [how,a.animationName,to-from>.5];})`;
    for (const [name, value, says, share, colour] of [['free', free, '顯卡空閒', 10, 'run'], ['kept', kept, '模型還留著', 80, 'run'], ['other and crowded', {...other, outside: crowded.outside}, '顯存被佔用', 88, 'need'], ['worked hard by nobody who says so', {...free, gpu: {...gpu, util: 97}}, '顯卡使用中', 10, 'run'], ['still at work', {...free, gpu: {...gpu, util: 45}}, '顯卡使用中', 10, 'run'], ['free again', free, '顯卡空閒', 10, 'run'], ['a little work', {...free, gpu: {...gpu, util: 45}}, '顯卡空閒', 10, 'run'], ['other', other, '顯卡使用中', 88, 'run'], ['crowded', crowded, '顯存被佔用', 80, 'need'], ['silent', silent, '顯卡未回報', 0, 'run']]) {
      await given(value, says); await at([390, 844]); assert.equal(await p.run(isle.rest), true, name); assert.deepEqual([await p.run(ring), await p.run(tone)], [share, colour], name); assert.equal(await p.run(`document.querySelector('#runtimeOpen').getAttribute('aria-label')`), says + '，打開詳細'); await moves(true); assert.deepEqual(await p.run(light), says === '顯卡使用中' ? ['work', 'breathe', true] : ['顯卡空閒', '模型還留著'].includes(says) ? ['calm', 'breathe', true] : [], 'the light, ' + name); await moves(false); await lone(name); await tidy(name); await look(name.replaceAll(' ', '-') + '-390x844');
    }
    // One reading that gets lost changes nothing. After 25 seconds without one nobody knows any more.
    await given(other, '顯卡使用中'); assert.deepEqual(await p.run(light), ['work', 'still', true], 'without motion it only shines'); await moves(true); await p.run(`document.documentElement.classList.add('motion-off')`); assert.deepEqual(await p.run(light), ['work', 'still', true]); await p.run(`document.documentElement.classList.remove('motion-off')`); await moves(false);
    await isle.open(); await p.run(`{window.card='gone';window.words=new Set();window.watching=setInterval(()=>words.add(document.querySelector('#isleBig').textContent+' '+document.querySelector('#gpuReadout').textContent),30);}`); const lost = await p.run('reads'); await p.until(`reads>=${lost + 3}`, 'it asks again every second', 5000);
    assert.deepEqual(await p.run(`(clearInterval(watching),[...words])`), ['顯卡使用中 88%']); await isle.shut(); await p.run(`{hardware.at-=26000;metricsNext=0;void refreshHardware();}`); await p.until(`${isle.says}==='顯卡未回報'`, 'the last one is too old');

    // Its page has the whole card in one block, on the screen without scrolling, in every state and shape. A button is as large as a finger.
    const block = async (where, more = []) => { assert.deepEqual(await p.run(`(()=>{const out=[],s=document.querySelector('#isleScroll');if(s.scrollTop)out.push('it is scrolled');
      for(const q of ['#hardwareLabel','#gpuReadout','#vramReadout','#ramReadout',...${JSON.stringify(more)}]){const e=document.querySelector(q),b=e.closest('#isleLeft,#isleScroll').getBoundingClientRect();if(!e.checkVisibility()||!e.textContent){out.push(q+' is not there');continue;}const r=e.getBoundingClientRect();if(r.top<b.top-1||r.bottom>Math.min(b.bottom,innerHeight)+1||r.left<0||r.right>innerWidth)out.push(q+' is cut off');const [x,y]=[r.x+r.width/2,r.y+r.height/2];if(!e.contains(document.elementFromPoint(x,y)))out.push(q+' is covered');if(e.nodeName==='BUTTON'&&(r.height<44||r.width<44))out.push(q+' is '+[r.width,r.height]);}
      const c=document.querySelector('#isleCard').getBoundingClientRect(),way=document.querySelector('#isleWay').getBoundingClientRect();if(way.width&&way.left<c.right&&way.left>c.left+40&&way.bottom>c.top&&way.top<c.bottom)out.push('the steps touch the card');for(const e of document.querySelectorAll('#isleCard *'))if(e.checkVisibility()&&e.getBoundingClientRect().right>c.right-11)out.push((e.id||e.className||e.nodeName)+' sticks out of the card');
      const sub=document.querySelector('#isleSub');if(sub.checkVisibility()&&!sub.textContent)out.push('an empty line below the title');return out;})()`), [], where); await tidy(where); };
    const open = async (name, more) => { for (const size of [...sizes, [320, 568], [300, 640]]) { const where = `the page, ${name}, at ${size.join('x')}`; await at(size); await isle.open(); await block(where, more); await look(`${name}-open-${size.join('x')}`); await isle.shut(); } await at([390, 844]); };
    const figures = `['#gpuReadout','#vramReadout','#ramReadout'].map(q=>document.querySelector(q).textContent)`, bars = `['gpuBar','vramBar','ramBar'].map(id=>document.getElementById(id)).map(b=>b.hidden?null:Math.round(b.value*100))`;
    await given(silent, '顯卡未回報'); await open('silent', ['#leaseLine']); assert.deepEqual(await p.run(`[${figures},${bars}]`), [['未回報', '未回報', '未回報'], [null, null, null]], 'no figure is made up'); assert.equal(await p.run(text('#leaseLine')), '沒有回報誰在用顯卡');
    await given(other, '顯卡使用中'); await open('other', ['#leaseLine', '#leaseModel']); assert.deepEqual(await p.run(`[${figures},${bars}]`), [['88%', '14.0 / 15.9 GB', '24.0 / 64.0 GB'], [88, 88, 38]]); assert.match(await p.run(text('#leaseLine')), /^顯卡由「main」環境使用中（生圖，已 \d+ 秒）$/);
    await given(kept, '模型還留著'); await open('kept', ['#leaseLine', '#leaseModel', '#gpuRelease']); assert.equal(await p.run(text('#leaseModel')), '模型：Qwen4');
    // The two buttons ask for what they say.
    await isle.open(); await hand.press(await hand.box('#gpuRelease')); await p.until(`wanted.length===1`); assert.deepEqual(await p.run(`wanted`), ['{}'], 'our model leaves'); await isle.shut();
    // Whoever presses with the keyboard stays in the card when the button goes away.
    await given(kept); await isle.open(); await p.run(`document.querySelector('#gpuRelease').focus()`); await p.run(`window.card=${JSON.stringify(free)}`); await p.until(`!${shown('#gpuRelease')}`); assert.equal(await p.run(`document.activeElement.id`), 'isleCard'); await isle.shut(); await given(kept);
    await given(crowded, '顯存被佔用'); await open('crowded', ['#outsideLine', '#outsideFree']); await isle.open(); assert.match(await p.run(text('#outsideLine')), /^另一個 Ollama（guest:7b）佔用 9\.6 GB 顯存。/); await hand.press(await hand.box('#outsideFree')); await p.until(`wanted.length===2`); assert.deepEqual(JSON.parse(await p.run(`wanted[1]`)), {outside: true}, 'the other one is asked to leave'); await isle.shut();
    // What is seldom asked for is folded, and the row in 更多 leads to the same page.
    await given({...free, loaded: ['basalt:9b']}, '模型還留著'); await p.click('#wayCard'); await p.until(sheet, 'the same page'); await p.until(`!document.querySelector('.i-fly')`); assert.equal(await p.run(shown('#comfyHome')), false); await isle.press('rare'); await block('folded out', ['#leaseModel', '#runtimeQueue', '#runtimeLoaded', '#ramLeft', '#runtimeTime', '#comfyHome']);
    assert.deepEqual(await p.run(`[${text('#leaseModel')},${text('#runtimeQueue')},${text('#runtimeLoaded')},document.querySelector('[data-act=rare]').ariaExpanded]`), ['還留著的模型：basalt:9b', '本工作台目前沒有工作', '語言模型留在顯存：basalt:9b', 'true']); await phones('the page of the card'); await at([390, 844]); await weights('the page of the card'); await look('rare-390x844'); await isle.shut(); await p.key('Escape', 27); await isle.open(); assert.equal(await p.run(shown('#comfyHome')), false, 'it is folded again the next time'); await isle.press('rare'); await p.until(shown('#comfyHome')); await isle.press('rare'); await p.until(`!${shown('#comfyHome')}`, 'and a second press folds it'); await isle.shut();

    // Nothing on the page moves when something begins or ends, on the phone and on the desktop.
    const places = `JSON.stringify([scrollY,...[...document.querySelectorAll('#desktop :is(img,button,.bar)')].filter(e=>e.checkVisibility()).map(e=>{const r=e.getBoundingClientRect();return [r.left,r.top,r.width].map(Math.round);})])`;
    for (const size of [[390, 844], [1440, 900]]) for (const view of ['picture', 'wall']) {
      await at(size); if (view === 'wall') await wall(); else await p.run(`studio.show(data.jobs[0])`); await given(free, '顯卡空閒'); await sleep(500); const still = await p.run(places);
      await p.run(`window.list={running:'水墨',run:{name:'水墨',step:'train',text:'',done:400,total:1000,stopping:false}};window.far={going:true,step:'train',phase:'train',done:420,total:1000,left:3900,after:0,loss:[420,.064],curve:[]};document.querySelector('#trainDialog').dispatchEvent(new Event('close'))`); await given({...other, lease: {...other.lease, mine: true, task: 'train', label: '訓練畫風'}});
      await p.until(`!${isle.rest}&&/小時/.test(${isle.says})`, 'a training begins'); await sleep(300); assert.equal(await p.run(places), still, `nothing moves, ${view} at ${size.join('x')}`); assert.equal(await p.run(shown('#isleGpu')), true, 'the ring of the card stays beside the work'); assert.deepEqual(await p.run(light), ['work', 'still', true], 'its light shines beside the work'); await look(`training-${view}-${size.join('x')}`);
      await p.run(`window.list={};window.far={going:false};document.querySelector('#trainDialog').dispatchEvent(new Event('close'))`); await given(free, '顯卡空閒'); assert.equal(await p.run(places), still, 'and nothing when it ends');
    }

    // While a picture is drawn the card is there too, whatever its shape, and so is the stage that runs, with its bar and its steps. Something that crowds the card takes room from neither.
    const running = async where => assert.deepEqual(await p.run(`(()=>{const e=document.querySelector('#isleWay .now'),r=e.getBoundingClientRect(),b=document.querySelector('#isleScroll').getBoundingClientRect();return [!!e.querySelector('.i-bar'),r.top>=b.top-1,r.bottom<=b.bottom+1].concat(r.bottom<=b.bottom+1?[]:[r.bottom,b.bottom]);})()`), [true, true, true], where);
    const both = async (name, more) => { for (const size of [...sizes, [360, 740], [412, 780], [320, 568], [300, 640]]) { const where = `the page, ${name}, at ${size.join('x')}`; await at(size); await isle.open(); await p.until(shown('#isleWay .now .i-bar')); await block(where, more); await running(where); await look(`${name}-open-${size.join('x')}`); await isle.shut(); } await at([390, 844]); };
    const crowds = async () => {
      assert.deepEqual(await p.run(`[${shown('#isleGpu .i-ring.need')},document.querySelector('#runtimeOpen').getAttribute('aria-label').includes('顯存被佔用')]`), [true, true], 'the ring is a full disc now');
      await p.run(`studio.show(data.jobs.find(j=>j.result))`); await p.run(`{const z=document.querySelector('#canvasZoom');z.value=[...z.options].find(o=>o.value!=='fit').value;z.dispatchEvent(new Event('change'));}`); await p.until(`document.querySelector('#islePill').classList.contains('lone')`, 'somebody looks closely');
      assert.deepEqual(await p.run(`[${shown('#isleGpu')},getComputedStyle(document.querySelector('#islePill'),'::after').content]`), [false, '""'], 'a dot says it there'); await look('zoomed-crowded-390x844'); await p.run(`{const z=document.querySelector('#canvasZoom');z.value='fit';z.dispatchEvent(new Event('change'));}`); await p.run(`studio.show(data.jobs[0])`); await p.until(shown('#isleGpu'));
    };
    for (const shape of ['16:9', '1:1', '3:4', '9:16']) {
      await at([390, 844]); await control({steps_delay: .15}); await p.click('#newPicture'); await p.pick('#aspect', shape); await given(drawing); await send('雨後的街道'); await p.until(`!!data.active&&data.jobs[0].step>2`, 'it is drawn'); await control({steps_delay: 2.5});
      await both('drawn-' + shape.replace(':', 'x'), ['#leaseLine', '#leaseModel']); if (shape === '16:9' || shape === '3:4') { await given({...drawing, outside: crowded.outside}); await both('drawn-crowded-' + shape.replace(':', 'x'), ['#leaseLine', '#outsideLine', '#outsideFree']); if (shape === '16:9') await crowds(); await given(drawing); } await isle.open(); assert.deepEqual(await p.run(`[${figures},${shown('#gpuRelease')}]`), [['98%', '14.3 / 15.9 GB', '24.0 / 64.0 GB'], false], 'no button to release it under a picture that is drawn'); await isle.shut();
      await control({steps_delay: .01}); await p.until(`!data.active`, 'it is done', 20000);
    }

    // Work that begins under the finger: its picture comes to where the button was, and that press opens nothing.
    await at([390, 844]); await p.run(`studio.show(data.jobs[0])`); await p.until(isle.rest, 'what was seen is no news'); await p.click('#newPicture'); await p.pick('#aspect', '16:9'); await given(kept, '模型還留著'); await isle.open(); const spot = await hand.box('#gpuRelease'); await control({steps_delay: .5});
    await p.run(`{const b=document.querySelector('#prompt');b.value='一片葉子';b.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#submit').click();}`); await p.until(`!${isle.rest}&&${shown('.i-frame')}`, 'it begins'); assert.equal(await p.run(`(document.elementFromPoint(${spot[0]},${spot[1]})?.closest('[data-act]')?.dataset.act)`), 'show'); await hand.press(spot); await sleep(300); assert.equal(await p.run(sheet), true, 'the page stays'); await sleep(500); await hand.press(spot); await p.until(`!${sheet}`, 'later it is a press on the picture'); await control({steps_delay: .01}); await p.until(`!data.active`, 'it is done', 20000);

    // It asks once a second while its page is open, seldom while it is shut, and never while nobody can see the page.
    await given(free); await at([1440, 900]); await p.run(`for(const e of document.querySelectorAll('#isle'))e.dataset.seen='';`); await p.until(`!data.active`); const count = async s => { const was = await p.run('reads'); await sleep(s * 1000); return await p.run('reads') - was; };
    await sleep(1500); const shutReads = await count(4); await isle.open(); const openReads = await count(4), hide = on => p.run(`Object.defineProperty(document,'hidden',{configurable:true,get:()=>${on}});document.dispatchEvent(new Event('visibilitychange'))`); await hide(true); await sleep(300); const hiddenReads = await count(3); await hide(false); await sleep(300); const again = await count(3); await isle.shut();
    assert.ok(shutReads <= 1 && openReads >= 3 && openReads <= 5 && hiddenReads === 0 && again >= 2, `${shutReads} readings while it is shut, ${openReads} while it is open, ${hiddenReads} while the tab is hidden, ${again} after that`);
  },
  async stop() {
    await control({steps_delay: .8});
    await send('a quiet harbour at dawn');
    await p.until(shown('#emergencyStop'));
    await p.until(`/\\d/.test(${text('#isleStep')})`);
    await p.click('#emergencyStop');
    await p.until(`!data.active&&data.jobs[0].status==='failed'`, 'the job stops');
    await p.until('studio.home()', 'where its words are'); await tidy('stopped'); await p.run('studio.show(data.jobs[0])'); assert.match(await p.run(text('#canvasStatus')), /停止|沒有成品/); await tidy('the one that was stopped'); await p.click('#newPicture');
    assert.equal(await p.run(`document.querySelector('#prompt').value`), 'a quiet harbour at dawn', 'the words are back in the box');
    await p.until(`${isle.says}==='停了'&&/已放回輸入框/.test(${isle.told})`, 'the page says so');
    // The list can be faster than the answer to the stop, and still name the ended job as the running one.
    await p.run(`(()=>{const real=window.fetch,late=()=>new Promise(ok=>{const t=setInterval(()=>{if(window.told&&!data.active){clearInterval(t);ok();}},20)});window.fetch=async(...a)=>{const r=await real(...a);if(a[0]==='/api/stop'){await late();return r}if(a[0]!=='/api/jobs'||a[1]?.method||!r.ok||window.told)return r;const b=await r.clone().json();if(b.jobs[0]?.status!=='failed'||b.jobs.length<2)return r;window.told=true;b.active=b.jobs[0].id;return new Response(JSON.stringify(b))}})()`);
    await p.until(isle.rest, 'and it is quiet again');
    await send('');
    await p.until(shown('#emergencyStop'));
    assert.equal(await p.run(`document.querySelector('#prompt').value`), '', 'the box is free again');
    await p.click('#emergencyStop');
    await p.until(`window.told&&!data.active&&data.jobs.length===2&&data.jobs[0].status==='failed'`, 'the late job stops');
    await p.until(`document.querySelector('#prompt').value==='a quiet harbour at dawn'`, 'the words are back late');
    await p.until(`/已放回輸入框/.test(${isle.told})`, 'the page says so late');
    // Something new in the box stays there.
    await send('');
    await p.until(shown('#emergencyStop'));
    await p.type('#prompt', 'a new idea');
    await p.click('#emergencyStop');
    await p.until(`!data.active&&data.jobs.length===3&&data.jobs[0].status==='failed'`, 'the third job stops');
    assert.equal(await p.run(`document.querySelector('#prompt').value`), 'a new idea');
    await control({steps_delay: .01, mode: 'oom'});
    await send('a quiet harbour at dawn');
    await p.until(`!data.active&&data.jobs.length===4&&data.jobs[0].status==='failed'`, 'the job fails');
    await p.until(`/顯存/.test(${text('#canvasStatus')})`, 'the reason is on the canvas');
    await tidy('failed');
    assert.equal(await p.run(shown('#notice')), false, 'one failure, one message'); await p.until(`${isle.says}==='沒畫成'`);
    assert.deepEqual(await p.run(`[studio.box('new').text,document.querySelector('#newPicture').classList.contains('waits')]`), ['a quiet harbour at dawn', true], 'the words are back after a failure too, and the way home says that they wait there');
    await p.until(`/你寫的字留在主畫面/.test(${text('#toastText')})`, 'the page says so');
    await control({mode: 'ok'});
    await p.click('#canvasRetry');
    await p.until(`document.querySelector('#prompt').value==='a quiet harbour at dawn'`, 'the canvas gives the settings back');
    await p.type('#prompt', 'something else');
    await p.click('#historyToggle');
    await p.run(`document.querySelector('#jobs .job').scrollIntoView()`);
    await p.click('#jobs .job .actions button');
    await p.until(`document.querySelector('#prompt').value==='a quiet harbour at dawn'`, 'the settings come back');
    await tidy('restored');
    await make('');
    // A failure gives back only what is still missing. These jobs draw for a second and then leave a broken file.
    const box = `document.querySelector('#prompt').value`, chosen = `[${box},art.key,document.querySelector('#candidateCount').value]`, look = await p.run(`'s:'+looks[0].id`);
    const wear = key => p.run(`setArt({key:'${key}',values:{}})`), fails = async meanwhile => {
      await p.until(`data.active&&${box}===''`, 'it is on its way'); const id = await p.run('data.active'); await meanwhile();
      await p.until(`!data.active&&data.jobs[0].status==='failed'&&data.jobs.some(j=>j.id==='${id}'&&j.status==='failed')`, 'it fails'); if (!await p.run('studio.home()')) await p.click('#newPicture'); // where its words are
    };
    await control({mode: 'cut', steps_delay: .05});
    await send('a stone bridge'); await fails(() => p.type('#prompt', 'typed meanwhile'));
    assert.equal(await p.run(box), 'typed meanwhile', 'new words stay');
    await wear(look); await send('a stone bridge'); await fails(() => wear(''));
    assert.deepEqual(await p.run(chosen), ['a stone bridge', '', '1'], 'a style that was changed meanwhile stays');
    await wear(look); await p.pick('#candidateCount', '3'); await p.run('quantity.oninput()'); await send(''); await fails(async () => { });
    assert.deepEqual(await p.run(chosen), ['a stone bridge', look, '3'], 'untouched, all of it comes back');
    assert.deepEqual(await p.run(`[data.last_batch.failed,data.jobs.filter(j=>j.batch===data.last_batch.id).length]`), [3, 3], 'every one of them was tried');
    await tidy('a batch that failed');
  },
  async edit() {
    await make('a red fox in a forest');
    await p.click('#canvasEdit');
    await p.until(`!!slots[0]&&${shown('#modePicture')}`, 'the picture is attached');
    assert.equal(await p.run(shown('#circleOpen')), true, 'a part of it can be chosen'); await tidy('written');
    await p.click('#addImage'); await p.until(shown('#thumb1')); assert.equal(await p.run(shown('#regionPanel')), true);
    await tidy('attached');
    await make('Turn the season into winter', 1);
    await p.until(`!document.querySelector('#canvasCompare').hidden`, 'compare is offered');
    await p.click('#viewBase');
    assert.equal(await p.run(`document.querySelector('#viewBase').getAttribute('aria-pressed')`), 'true');
    await p.until(`document.querySelector('#canvasPhoto').src.includes('/reference/')&&${shown('#canvasPhoto')}`);
    await p.click('#viewResult');
    await tidy('edited');
    await p.click('#canvasCompare');
    await p.until(`document.querySelector('#compareDialog').open&&document.querySelector('#compareAfter').naturalWidth>0`);
    await sleep(200);
    assert.equal(await p.run(shown('.v154-compare-controls')), true, 'a few pixels more or less, as the model rounds the size, still get the slider');
    await tidy('compare');
    await p.run(`new Promise(done=>{const a=document.querySelector('#compareAfter');a.onload=done;a.src=document.querySelector('#compareBefore').src})`);
    await p.until(shown('.v154-compare-controls'), 'pictures of one size get the slider');
    await p.key('Escape', 27); await p.until(`!document.querySelector('dialog[open]')`);
    // Held down, the picture shows what it was before. Let go, it is itself again, and nothing else happens.
    {const [x, y] = await p.run(`(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector('#canvasPhoto').getBoundingClientRect())`), mouse = type => p.send('Input.dispatchMouseEvent', {type, x, y, button: 'left', clickCount: 1}), before = shown('#beforePeek');
      assert.equal(await p.run(before), false); await mouse('mousePressed'); await p.until(`${before}&&document.querySelector('#beforePeek img').src.includes('/reference/')&&document.querySelector('#beforePeek img').naturalWidth>0`, 'the picture before'); await mouse('mouseReleased'); assert.deepEqual(await p.run(`[${before},!!document.querySelector('dialog[open]')]`), [false, false]);}
    // The result is attached now, so the next instruction needs no upload.
    assert.equal(await p.run(`!!slots[0]&&previous.id===data.jobs[0].id`), true);
    await control({writer: JSON.stringify({zh: '左側的柔光，低彩度，細細的顆粒。', en: 'Soft light from the left, a muted palette, fine film grain and calm, even contrast.'})}); await p.click('#addImage'); await p.click('#takeFirst label:has(#intentStyle)');
    await p.until(`document.querySelector('#intentStyle').checked&&!!adoptedStyle`, 'the look is read and taken over by itself'); assert.deepEqual(await p.run(`[${shown('#styleAnswer')},${shown('#adoptedStyle')}]`), [false, true]); await tidy('a look that was learnt'); await p.click('#removeStyle'); await control({writer: ''});
    await tidy('style only');
    // The hint names the buttons as they are written, in the place where they are.
    const steps = await p.run(`(()=>{const hint=document.querySelector('#intentHint'),summary=document.querySelector('#insight>summary');return [hint.textContent,summary.textContent,document.querySelector('#describe1').textContent,document.querySelector('#applyStyle').textContent,summary.getBoundingClientRect().bottom<=hint.getBoundingClientRect().top]})()`);
    assert.deepEqual([steps[0].match(/「[^」]+」/g), steps[4]], [steps.slice(2, 4).map(x => '「' + x + '」'), true], 'above the hint'); assert.ok(steps[0].includes('放大鏡（' + steps[1] + '）'), 'the sign and its name'); assert.match(steps[0], /上面/);
    await p.click('#rm1'); await p.until(`/先加入一張圖/.test(${text('#intentHint')})`, 'without a picture it asks for one'); await tidy('style only, no picture');
    await p.file('#file1', [path.join(folder, 'base.png')]); await p.until(shown('#thumb1'));
    await p.click('#takeFirst label:has(#intentEdit)');
    await p.click('#rm1');
    await p.until(`document.querySelector('#refGrid').hidden`, 'the attachment row goes away');
    // An edit that changed nothing: it is said once, below the picture and not on it.
    await p.run(`studio.show(data.jobs[0])`); await p.click('#canvasEdit'); await control({mode: 'same'}); await make('add a small flower'); await control({mode: 'ok'});
    await p.until(shown('#weakEdit'), 'the page compared the two pictures');
    assert.match(await p.run(text('#canvasChecks')), /看不出有改動/); assert.equal(await p.run(text('#weakEdit')), '請用「對照」確認改動。', 'only the way to see it is added');
    for (const [width, height] of [[1366, 768], [390, 844]]) {
      await p.size(width, height); await sleep(100);
      assert.deepEqual(await p.run(`(()=>{const r=document.querySelector('#canvasSurface').getBoundingClientRect(),on=[];for(let x=.05;x<1;x+=.1)for(let y=.05;y<1;y+=.1){const e=document.elementFromPoint(r.x+r.width*x,r.y+r.height*y);if(!e.closest('#canvasFrame,#toast,#islePill,#bigCount,#newPicture'))on.push(e.id||e.className);}return [r.height>100,...new Set(on)]})()`), [true], 'nothing lies on the picture at ' + width);
      await tidy('nothing changed at ' + width);
    }
    await phones('nothing changed'); await p.run(`studio.make(true);document.activeElement.blur()`); await phones('writing an edit'); await p.run(`studio.make(false)`);
    await p.size(1366, 768);
    // A picture without words and without a comparison: the line is there for this alone, and says all of it.
    await p.run(`(()=>{const j=data.jobs[0];Object.assign(j,{prompt:'',options:{...j.options,typed:'',follow:null}});j.result.checks=j.result.followed=null;studio.show(data.jobs[1]);studio.show(j);})()`);
    await p.until(shown('#weakEdit')); assert.equal(await p.run(text('#weakEdit')), '前後畫面差異很小，請用「對照」確認改動。');
  },
  // While a picture is edited, the base picture is the finished one on the canvas. Nothing else in the box changes.
  async base() {
    // Which picture is changed, which one is shown, and whether the small one in the bar is the same.
    const now = `[data.jobs.findIndex(j=>j.id===previous?.id),data.jobs.findIndex(j=>j.id===studio.current()),!!previous&&slots[0].url===previous.url&&document.querySelector('#thumb1').getAttribute('src').startsWith('/api/thumb/'+previous.id)]`;
    const is = async (n, why) => assert.deepEqual(await p.run(now), [n, n, true], why), tile = strip, edits = `!!slots[0]&&intent==='edit'`;
    for (const words of ['a red fox', 'a green teapot', 'a stone bridge']) await make(words);
    // A new picture has no base, whatever is looked at.
    await tile(1);
    assert.deepEqual(await p.run(`[slots[0],previous,${edits},${shown('#canvasEdit')}]`), [null, null, false, true], 'looking around starts no edit');
    await p.click('#canvasEdit'); await p.until(edits); await p.until(shown('#modePicture'));
    assert.equal(await p.run(`previous.id===data.jobs[1].id`), true);
    await tidy('an edit');
    // Everything else in the box stays: the second picture and its use, the style and the number.
    await p.click('#addImage'); assert.equal(await p.run(shown('#baseBox')), true); await p.file('#file2', [path.join(folder, 'small.png')]); await p.until(shown('#thumb2'));
    await p.pick('.v154-roles select', 'material'); await p.run(`setArt({key:'s:ink',values:{}})`); await p.pick('#candidateCount', '3'); await p.run('quantity.oninput()');
    const rest = `[prompt.value,slots[1].label,document.querySelector('.v154-roles select').value,art.key,quantity.value]`, before = await p.run(rest);
    assert.deepEqual(before, ['', 'small.png', 'material', 's:ink', '3']);
    await tile(0); await is(0, 'a small picture beside the canvas');
    await p.click('#historyToggle'); await p.until(`document.querySelectorAll('#jobs .job').length===3`);
    await p.click('#jobs .job:nth-child(3) .preview'); await is(2, 'a picture from the library');
    assert.deepEqual(await p.run(rest), before, 'the rest of the box stays'); assert.equal(await p.run(`document.querySelector('#baseUse').hidden&&!pinned()`), true);
    // Also while an analysis of the last base picture is there to be read: it says whose it is.
    await p.run(`styleText='soft light';reportSlot=0;document.querySelector('#styleHeading').textContent='底圖 · 風格分析';studio.refreshReport()`);
    await tile(1); await is(1); assert.deepEqual(await p.run(`[styleText,${text('#styleHeading')},!document.querySelector('#viewReport').hidden]`), ['soft light', '之前的底圖 · 風格分析', true]);
    // One that was only looked at and then thrown away is no base. The one before it is, and it is on the canvas.
    const [last, seen] = await p.run('[data.jobs[1].id,data.jobs[0].id]'); await tile(0); await is(0); await p.run(`void archiveNow(['${seen}'],true)`);
    await p.until(`data.jobs.length===2&&previous.id==='${last}'&&studio.current()===null`, 'the one before it is the base again'); assert.deepEqual(await p.run(rest), before);
    await p.click('#undoArchive'); await p.until('data.jobs.length===3'); await tile(1); await is(1);
    // A sentence keeps the picture it was written for, whatever is looked at. The bar always speaks of the picture on the screen.
    await p.type('#prompt', 'typed already'); await tile(0);
    assert.deepEqual(await p.run(`[previous.id==='${last}',studio.current()===data.jobs[0].id,${text('#barWords')},${shown('#barOn')}]`), [true, true, '想改哪裡？', false], 'the words stay with their picture');
    await tile(1); assert.deepEqual(await p.run(`[${text('#barWords')},${shown('#barOn')}]`), ['typed already', true]); await p.click('#canvasEdit'); await is(1, 'on with the sentence, in front of its own picture'); assert.equal(await p.run('prompt.value'), 'typed already');
    // By hand it can be meant for the other one.
    await tile(0); await p.click('#useHere'); await is(0, 'the sentence is for this one now'); assert.equal(await p.run('prompt.value'), 'typed already'); await p.type('#prompt', ''); await tile(1); await is(1, 'without words it goes along again');
    await p.click('#rm2'); await p.run(`setArt(NO_ART)`); await p.pick('#candidateCount', '1'); await p.run('quantity.oninput()');
    // A new version is the next base. What was sent keeps the picture it was sent with, also in the line.
    await make('add snow'); await is(0, 'the picture that was just drawn');
    assert.equal(await p.run(`data.jobs[0].options.previous===data.jobs[2].id`), true, 'it was made from the picture before');
    await p.click('#canvasVersions'); await p.until(`document.querySelectorAll('.batch-dialog[open] .batch-card').length===2`);
    await p.click('.batch-card:not([aria-current]) .batch-open'); await is(2, 'an earlier version');
    const [snow, bridge, teapot, fox] = await p.run('data.jobs.map(j=>j.id)'), from = words => p.run(`data.jobs.find(j=>(j.options.typed??j.prompt)==='${words}').options.previous`);
    await control({steps_delay: .15});
    await tile(1); await send('one'); await p.until(`data.jobs[0].id===data.active&&prompt.value===''`);
    await p.run(`studio.show(data.jobs.find(j=>j.id==='${fox}'))`); assert.equal(await p.run('previous.id'), fox, 'another picture while one is drawn');
    await send('two'); await p.until(`lineNow().length===1&&prompt.value===''`);
    await p.run(`studio.show(data.jobs.find(j=>j.id==='${teapot}'))`); await control({steps_delay: .01});
    await p.until(finished(6), 'both are drawn');
    assert.deepEqual([await from('one'), await from('two')], [bridge, fox], 'what was sent stays as it was');
    assert.deepEqual(await p.run('[previous.id,studio.current()]'), [teapot, teapot], 'a picture that is not on the canvas changes nothing');
    // A series starts from one picture. Its last one is the next base, not each one that passes.
    await control({steps_delay: .04}); await p.pick('#candidateCount', '3'); await p.run('quantity.oninput()');
    await p.run(`(()=>{window.bases=new Set();const real=setBase;setBase=(...a)=>{bases.add(a[0].id);real(...a);};})()`);
    await send('three'); await p.until(`${finished(9)}&&!candidates&&previous.id===data.jobs[0].id`, 'the series is done'); await control({steps_delay: .01});
    assert.deepEqual(await p.run(`[bases.size,data.jobs.slice(0,3).every(j=>j.options.previous==='${teapot}')]`), [1, true]);
    // Only the look is borrowed: that picture stays, as before.
    await p.click('#canvasSet button:last-child'); await control({writer: JSON.stringify({zh: '左側的柔光，低彩度，細細的顆粒。', en: 'Soft light from the left, a muted palette, fine film grain and calm, even contrast.'})}); if (await p.run(shown('#addImage'))) await p.click('#addImage'); await p.click('#takeFirst label:has(#intentStyle)'); await tile(4);
    assert.deepEqual(await p.run(`[previous.id===data.jobs[0].id,${edits},${shown('#canvasEdit')}]`), [true, false, true], 'the picture for the look stays'); await p.until('!reading'); await control({writer: ''});
    await p.run('prompt.focus()'); await p.click('#takeFirst label:has(#intentEdit)'); assert.deepEqual(await p.run(`[!document.querySelector('#baseUse').hidden,${text('#modeEdit')}.trim()]`), [true, '改別張'], 'back to an edit, the page says that the two are not the same');
    await p.click('#newPicture'); assert.deepEqual(await p.run(`[slots[0],previous,${edits}]`), [null, null, false], 'no base any more');
    await tile(2); await is(2, 'at a picture the words are about that one'); await p.click('#newPicture'); await make('a paper boat'); assert.equal(await p.run(`data.jobs[0].reference_url??data.jobs[0].options.previous??null`), null, 'and a new one has none');
  },
  // Changes add up, also for a photo of one's own.
  async chain() {
    const jobs = `data.jobs.map(j=>[(j.options.typed??j.prompt),data.jobs.findIndex(x=>x.id===j.options.previous)])`, on = `data.jobs.findIndex(j=>j.id===previous?.id)`;
    await p.file('#file1', [path.join(folder, 'base.png')]); await p.until(shown('#thumb1'));
    await make('one'); assert.equal(await p.run(on), 0); await make('two');
    assert.deepEqual(await p.run(jobs), [['two', 1], ['one', -1]], 'the second change keeps the first');
    // Words that are typed while it is drawn go on from what comes.
    await control({steps_delay: .15}); await send('three'); await p.until(`data.active&&prompt.value===''`); await p.type('#prompt', 'four'); await control({steps_delay: .01}); await p.until(finished(3));
    await p.until(`${on}===0&&prompt.value==='four'`, 'on from the finished one'); await make('four'); assert.deepEqual(await p.run(`data.jobs[0].options.previous===data.jobs[1].id`), true);
    // The first picture again. It was a file, and the page still has it. After a reload the workbench has it.
    await p.click('#deeds summary'); await p.until(shown('#fromRoot')); await tidy('what can be done with a changed picture'); await p.click('#fromRoot');
    await p.until(`slots[0]?.file?.name==='base.png'&&previous===null`, 'the file itself'); await make('five');
    assert.deepEqual(await p.run(`[data.jobs[0].options.previous??null,familyOf(data.jobs[0])===familyOf(data.jobs[4])]`), [null, true], 'and all of them stay one group');
    await pictures(); await p.run('studio.show(data.jobs[1])'); await p.click('#deeds summary'); await p.click('#fromRoot'); await p.until(`slots[0]?.file?.name==='原圖.png'`, 'the one that is kept'); await p.click('#undoArchive'); await p.until(`slots[0]?.file?.name!=='原圖.png'`, 'and back');
    // One that was drawn from words has no file. The page may not have loaded it yet.
    await p.click('#newPicture'); await make('a red fox'); assert.equal(await p.run("document.querySelector('#fromRoot').hidden"), true); await strip(0); await make('at night'); await make('with snow');
    const [snow, night, fox] = await p.run('data.jobs.slice(0,3).map(j=>j.id)');
    await p.run(`data={...data,jobs:data.jobs.filter(j=>j.id!=='${fox}')};studio.sync(data)`); await p.click('#deeds summary'); await p.click('#fromRoot'); await p.until(`previous?.id==='${fox}'`, 'the first one'); await p.run('listingTag=listingBody=null;void poll()'); await p.until('data.jobs.length===8'); await make('at noon');
    assert.deepEqual(await p.run(`[data.jobs[0].options.previous,data.jobs.length]`), [fox, 9]); assert.ok(snow && night);
    // A series from a photo goes on from its last picture.
    await p.click('#newPicture'); await p.file('#file1', [path.join(folder, 'small.png')]); await p.until(`slots[0]?.label==='small.png'`); await p.pick('#candidateCount', '2'); await p.run('quantity.oninput()');
    await send('twice'); await p.until(`${finished(11)}&&!candidates&&${on}===0`, 'the last one is the base');
    // A pin holds against new versions. A photo gets it with one press.
    await p.click('#newPicture'); await p.file('#file1', [path.join(folder, 'small.png')]); await p.until(`slots[0]?.label==='small.png'`); await p.click('#basePin'); assert.equal(await p.run(text('#basePinText')), '已固定');
    await make('kept'); assert.deepEqual(await p.run('[previous,slots[0].label]'), [null, 'small.png']); await p.click('#basePin');
    // A borrowed seed is used once. One that was typed stays.
    await strip(0); await p.click('#canvasInfo'); await p.click('text=套用同樣設定'); await p.until(`testSeed.value!==''&&!restoring`); await make('borrowed'); assert.equal(await p.run('testSeed.value'), '');
    await p.run(`testSeed.value='42';testSeed.oninput()`); await make('typed'); assert.equal(await p.run('testSeed.value'), '42'); await p.run(`testSeed.value='';testSeed.oninput()`);
    // Sentences that are sent one after another add up as well, although the pictures are still being drawn.
    const row = `[${shown('#afterRow')},${text('#afterSays')},${text('#afterFlip')}]`, before = await p.run('data.jobs.length'); await control({steps_delay: .3}); assert.equal(await p.run(shown('#afterRow')), false);
    await send('blue'); await p.until(`data.active&&prompt.value===''`); await p.click('#canvasEdit'); await p.type('#prompt', 'a hat'); assert.deepEqual(await p.run(row), [true, '接在上一句後面', '分開改']);
    for (const [w, h] of [[390, 844], [360, 640], [1366, 768]]) { await p.size(w, h); await sleep(100); await tidy('a sentence that waits for the one before, ' + w); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `after-${w}.png`)); }
    await p.click('#submit'); await p.until(`lineNow().length===1&&prompt.value===''`); await p.click('#canvasEdit'); await p.type('#prompt', 'a scarf'); await p.click('#afterFlip'); assert.deepEqual(await p.run(row), [true, '和上一句分開改', '接在後面']);
    await p.click('#submit'); await p.until('lineNow().length===2'); await control({steps_delay: .01}); await p.until(finished(before + 3));
    assert.deepEqual(await p.run(`(()=>{const at=n=>data.jobs.findIndex(j=>j.id===data.jobs[n].options.previous);return [at(2),at(1),at(0)]})()`), [3, 2, 3], 'the hat is on the blue one, the scarf is not'); assert.equal(await p.run(shown('#afterRow')), false);
  },
  // Every picture keeps its own sentence, and so does a new one.
  async ownwords() {
    const ids = () => p.run('data.jobs.map(j=>j.id)'), look = id => p.run(`studio.show(data.jobs.find(j=>j.id==='${id}'))`), bar = `[${text('#barWords')},${shown('#barOn')}]`, row = `[${shown('#apartRow')},${text('#apartSays')},${shown('#apartHere')},${shown('#apartBack')}]`;
    for (const words of ['a red fox', 'a green teapot', 'a stone bridge']) await make(words);
    const [bridge, teapot, fox] = await ids();
    await p.type('#prompt', 'a new boat'); await look(fox); await p.click('#canvasEdit'); await p.type('#prompt', 'in the snow'); await look(teapot);
    assert.deepEqual(await p.run(bar), ['想改哪裡？', false], 'this one has no words yet'); await p.click('#canvasEdit');
    assert.deepEqual(await p.run(`[prompt.value,previous.id,${row}]`), ['', teapot, [true, '剛才寫的「in the snow」', true, true]]);
    for (const [w, h] of [[390, 844], [360, 640], [1366, 768]]) { await p.size(w, h); await sleep(100); await tidy('words that wait for another picture, ' + w); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `apart-${w}.png`)); }
    await p.type('#prompt', 'with a handle'); assert.equal(await p.run(shown('#apartRow')), false, 'it makes room for the words'); await look(fox); assert.deepEqual(await p.run(bar), ['in the snow', true]); await look(teapot); assert.deepEqual(await p.run(bar), ['with a handle', true]);
    await pictures(); await look(fox); assert.deepEqual(await p.run(bar), ['in the snow', true], 'after a reload'); await p.click('#canvasEdit'); assert.deepEqual(await p.run('[prompt.value,previous.id]'), ['in the snow', fox]);
    await look(teapot); await p.click('#canvasEdit'); assert.deepEqual(await p.run('[prompt.value,previous.id]'), ['with a handle', teapot]);
    await p.click('#newPicture'); assert.equal(await p.run('prompt.value'), 'a new boat');
    // Written on the wrong side: the switch keeps both, and one press takes the other one.
    await p.click('#homeOn'); assert.equal(await p.run('prompt.value'), 'with a handle'); await p.click('#modeNew'); assert.equal(await p.run('prompt.value'), 'a new boat'); await p.click('#undoArchive'); assert.equal(await p.run('prompt.value'), 'with a handle'); await p.click('#promptBack'); assert.equal(await p.run('prompt.value'), 'a new boat');
    // Words for the fox go to the bridge.
    await look(bridge); await p.click('#canvasEdit'); await p.click('#apartHere'); assert.deepEqual(await p.run(`[prompt.value,previous.id,${shown('#apartRow')}]`), ['in the snow', bridge, false]); await p.click('#submit'); await p.until(finished(4)); assert.equal(await p.run('data.jobs[0].options.previous'), bridge);
    // A photo that was not sent has no picture anywhere. The way back stands in the panel, and on home.
    await p.click('#newPicture'); await p.file('#file1', [path.join(folder, 'small.png')]); await p.until(`slots[0]?.label==='small.png'`); await p.type('#prompt', 'warmer'); await look(fox); await p.click('#canvasEdit'); assert.deepEqual(await p.run(`[previous.id,prompt.value,${text('#apartBack')}]`), [fox, '', '回到我的照片']);
    await p.click('#apartBack'); assert.deepEqual(await p.run(`[slots[0].label,prompt.value,previous]`), ['small.png', 'warmer', null]); await make('warmer'); assert.equal(await p.run(`!!data.jobs[0].reference_url&&!data.jobs[0].options.previous`), true);
    // A circle stays with its picture too.
    await look(fox); await p.click('#canvasEdit'); await p.run(`regionFile=new File([new Uint8Array(9)],'m.png',{type:'image/png'});controls(true)`); await look(teapot); await p.click('#canvasEdit'); assert.equal(await p.run('!!regionFile'), false); await look(fox); await p.click('#canvasEdit'); assert.equal(await p.run('!!regionFile'), true);
  },
  // One line, one sheet with five rows, and the rest on one page. Whatever the program could do before is still there: each control is reached with real presses, and its old name leads to it.
  async homes() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(150); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `homes-${name}.png`)); } }, words = text('#setWords'), odd = `[...document.querySelectorAll('#setRow .chip')].filter(e=>e.checkVisibility()).map(e=>e.textContent)`;
    // Nothing touches the button that starts, and everything in the box begins at one line.
    const calm = async where => {
      await tidy(where); assert.deepEqual([...await p.run(OVERLAPS), ...await p.run(SMALL)], [], where);
      // One line of controls, 16 px below the words, and as far from the left side of the box as from the right one.
      const [middles, left, right, gap] = await p.run(`(()=>{const box=q=>document.querySelector(q).getBoundingClientRect(),row=['#addImage','#homeArt','#setOpen','#submit'].filter(q=>document.querySelector(q).checkVisibility()).map(box),form=box('#form');return [new Set(row.map(r=>Math.round((r.top+r.bottom)/2))).size,row[0].left-form.left,form.right-row.at(-1).right,Math.min(...row.map(r=>r.top))-box('#prompt').bottom];})()`);
      assert.equal(middles, 1, where + ': the controls are one line'); assert.ok(Math.abs(left - right) <= 1, `${where}: ${left} px at the left and ${right} at the right`); assert.ok(gap >= 11.5, `${where}: ${gap} px below the words`);
    };
    const large = value => p.run(`document.documentElement.style.setProperty('text-size-adjust','${value}')`);
    const sizes = [[390, 844], [412, 836, '130%'], [360, 640], [320, 568], [1366, 768]];
    await p.until(`looks.length>0`); await p.run(`lengths.new='400-600';lengthChanged()`);
    for (const [w, h, letters] of sizes) {
      const at = w + (letters ? ' with large letters' : ''), name = String(w); if (w > 1000) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); if (letters) await large(letters); await sleep(150);
      await calm('home at ' + at); assert.equal(await p.run(words), '橫式 · 1 張'); await look('line-' + name);
      await p.click('#setOpen'); await p.until(shown('#setBox')); await tidy('the rows at ' + at); assert.deepEqual([...await p.run(OVERLAPS), ...(w > 1000 ? [] : await p.run(SMALL))], [], at); await look('sheet-' + name);
      assert.deepEqual(await p.run(`[...document.querySelectorAll('#setBox>section,#setBox>details')].filter(e=>e.checkVisibility()).map(e=>e.querySelector('strong').textContent)`), ['形狀', '畫風', '補寫', '前後', '張數', '進階']);
      await p.click('#exampleMenu>summary'); await p.until(`document.querySelector('#exampleMenu').open`); await tidy('the page of the rest at ' + at); assert.deepEqual(await p.run(OVERLAPS), [], at); assert.notEqual(await p.run('document.activeElement.id'), 'findSetting', 'no keyboard by itself'); await look('rest-' + name);
      await p.key('Escape', 27); await p.key('Escape', 27); await p.until(`!${shown('#setBox')}`); if (letters) await large('');
    }
    // What the line says, and what hangs on it. A press on a × takes that one back.
    await p.phone(390, 844); await p.click('#setOpen'); await p.click('#shapeQuick [data-pick="3:4"]'); await p.click('#writeMenu>summary'); await p.click('#writeQuick [data-pick=off]'); await p.click('#writeBox .sheet-back'); await p.click('#countMenu [data-count="2"]'); assert.deepEqual(await p.run(`[${words},writesNow(),aspect.value,quantity.value]`), ['直式 · 2 張', false, '3:4', '2']);
    await p.click('#writeMenu>summary'); await p.click('#writeQuick button:nth-child(3)'); assert.deepEqual(await p.run('[writesNow(),lengths.new]'), [true, '800-1000']); await p.click('#writeQuick button:nth-child(2)'); assert.deepEqual(await p.run('[writesNow(),lengths.new]'), [true, '400-600']); assert.equal(await p.run(`document.querySelector('#writeSay').textContent`), '一般'); await p.click('#writeBox .sheet-back');
    await p.click('#shapeQuick [data-pick=more]'); await p.click('text=9:16'); assert.deepEqual(await p.run(`[${words},document.querySelector('#shapeQuick [data-pick=more]').getAttribute('aria-pressed')]`), ['9:16 · 2 張', 'true']); await tidy('all shapes'); await look('shapes');
    await p.click('#artMenu>summary'); await p.click('.look:has([value="s:ink"])'); await p.until(`${words}==='9:16 · 水墨畫 · 2 張'&&${shown('#setBox')}`); assert.equal(await p.run(`document.querySelector('#artLabel').textContent`), '水墨畫'); await p.click('#artMenu>summary'); await p.click('.look:has([value=""])'); await p.until(shown('#setBox')); assert.equal(await p.run('art.key'), ''); await p.click('#shapeQuick [data-pick="1:1"]');
    await p.click('#seed42'); await p.type('#negativeText', '文字、浮水印'); await p.pick('#preset', 'ultra'); await p.click('#backdropTile'); await p.key('Escape', 27); await p.key('Escape', 27); await calm('all that is unusual'); await look('odd');
    assert.deepEqual((await p.run(odd)).slice(1), ['種子 42 ×', '不要出現：文字、浮水印 ×', '無縫圖樣 ×'], 'each has its sign'); assert.equal(await p.run(`${odd}[0]===presets.ultra.label+' ×'`), true); await p.click('#setRow [data-odd=negative]'); assert.equal(await p.run('wantedNegative===null||wantedNegative===negativePrompt'), true); await p.click('#setRow [data-odd=quality]'); assert.equal(await p.run('wantedPreset'), 'quality');
    // For how long: a seed stays until its × is pressed, a background is for one picture. Both can be the other way.
    await p.run(`quantity.value='1';quantity.oninput()`); await make('藍色的波浪'); assert.deepEqual(await p.run(`[data.jobs[0].options.backdrop,data.jobs[0].options.seed,backdrop,testSeed.value]`), ['tile', 42, '', '42']); await p.click('#newPicture'); assert.deepEqual(await p.run(odd), ['種子 42 ×']);
    await p.click('#backdropTile'); await p.click('#backdropLasts [data-lasts="1"]'); await p.click('#seedLasts [data-lasts="0"]'); await p.key('Escape', 27); await p.key('Escape', 27); await make('綠色的波浪'); await p.click('#newPicture'); assert.deepEqual(await p.run(`[data.jobs[0].options.backdrop,backdrop,testSeed.value]`), ['tile', 'tile', '']);
    // All as usual, and back.
    await p.type('#prompt', '一艘船'); await p.click('#setOpen'); await p.click('#shapeQuick [data-pick="3:4"]'); await p.click('#setUsual'); assert.deepEqual(await p.run(`[${words},backdrop,prompt.value]`), ['橫式 · 1 張', '', '一艘船']); await p.click('#undoArchive'); assert.deepEqual(await p.run(`[${words},backdrop,prompt.value]`), ['直式 · 1 張', 'tile', '一艘船']); await p.click('#setUsual'); await p.key('Escape', 27); await p.run('hideToast()');
    // Old names and new ones find the place, and a press goes there.
    const find = async (word, name, where) => { await p.type('#findSetting', word); await p.until(shown('#findSaid')); assert.equal(await p.run(`[...document.querySelectorAll('.found-way>strong')].some(e=>e.textContent===${JSON.stringify(name)})`), true, word); if (word === '排除詞') { await tidy('something is looked for'); await look('find'); } await p.run(`[...document.querySelectorAll('.found-way')].find(b=>b.querySelector('strong').textContent===${JSON.stringify(name)}).click()`); await p.until(shown(where), word + ' leads to ' + where); while (await p.run(`!!document.querySelector('dialog[open]')`)) { await p.key('Escape', 27); await sleep(60); } };
    for (const [word, name, where] of [['排除詞', '不要出現', '#negativeText'], ['seed', '種子', '#testSeed'], ['去背', '背景', '#backdropBox'], ['比例', '形狀', '#shapeBox'], ['批次', '張數', '#countMenu'], ['LoRA', '畫風', '#artLooks'], ['字數', '補寫', '#writeLength'], ['自動補畫', '沒畫到就再畫一張', '#redrawCheck'], ['顯存', '模型', '#modelBox'], ['還原', '備份', '#backupBox'], ['Tailscale', '從手機連線', '#phoneBox']]) await find(word, name, where);
    await p.type('#findSetting', 'zzz'); await p.until(`/換一個說法/.test(${text('#findSaid')})`); await p.run(`document.querySelector('#exampleMenu').open=false`);
    // Each old control, and where it is now. The way there is found by real presses.
    const HOMES = {new: ['#prompt', '#setOpen', '#submit', '#shapes', '#ownRow input', '#countMenu [data-count="4"]', '#candidateCount', '#varyWords', '#artLooks', '#artOwn', '#styleOpen', '#artImport', '#trainOpen', '#writeDetails', '#writeLength', '#writePreview', '#preset', '#negativeText', '#testSeed', '#seed42', '#seedClear', '#backdropTile', '#example', '#realExample', '#setUsual', '#sizenote'],
      edit: ['#prompt', '#modeEdit', '#modeNew', '#circleOpen', '#pick2', '#regionPanel>summary', '#insight>summary', '#intentStyle', '#basePin', '#shapes', '#artMenu>summary', '#writeMenu>summary', '#countMenu', '#exampleMenu>summary', '#preset', '#testSeed', '#backdropBox'],
      picture: ['#canvasEdit', '#canvasAgain', '#canvasInfo', '#canvasSave', '#canvasStar', '#refineNow', '#cutoutNow', '#extendDeed', '#fromRoot', '#canvasCompare'],
      menu: ['#historyToggle', '#wayTrain', '#settingsOpen', '#wayPick', '#wayLine']};
    assert.equal(await p.run(`['#talkOpen','#sameAgain','#canvasDiagnose','[name=steps]'].every(q=>document.querySelector(q))`), true, 'these come with a model, or when something was missed'); const away = async () => { for (let n = 0; n < 4; n++) { await p.key('Escape', 27); await sleep(40); } }, lost = [];
    const walk = async (name, ids) => { for (const id of ids) { if (!await p.run(`!!document.querySelector(${JSON.stringify(id)})`)) { lost.push(name + ': ' + id + ' is gone'); continue; } if (name === 'a change' && await p.run('studio.home()')) await p.click('#homeOn'); await p.hover(id).catch(() => {}); await p.until(shown(id), '', 2500).catch(() => lost.push(name + ': no way to ' + id)); await away(); } };
    await away(); if (!await p.run('studio.home()')) await p.click('#newPicture'); await p.type('#prompt', '一隻狐狸在雪地裡'); await p.pick('#aspect', 'own'); await p.run(`quantity.value='4';quantity.oninput()`);
    for (const [w, h] of [[390, 844], [1366, 768]]) { if (w > 1000) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); await walk('a new picture at ' + w, HOMES.new); }
    await walk('the menu', HOMES.menu);
    await p.pick('#aspect', '16:9'); await p.run(`quantity.value='1';quantity.oninput()`); await make('一隻狐狸在雪地裡'); await p.click('#canvasEdit'); await make('加上圍巾');
    await walk('a picture', HOMES.picture);
    await p.phone(390, 844); await p.click('#canvasEdit'); await calm('a change'); assert.match(await p.run(words), /^改這張/); await look('edit-390'); await p.click('#setOpen'); await tidy('the rows of a change'); await look('edit-sheet-390'); await p.size(1366, 768); await tidy('the rows of a change on a computer'); await look('edit-sheet-1366');
    await walk('a change', HOMES.edit); assert.deepEqual(lost, []);
  },
  // What the sentence says itself, what will be added to it, and what a picture is for.
  async says() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(150); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `says-${name}.png`)); } }, words = text('#setWords'), adds = text('#addsSays'), said = `[...document.querySelectorAll('#setWords .said-so')].map(e=>e.textContent)`, last = 'data.jobs[0]';
    const large = value => p.run(`document.documentElement.style.setProperty('text-size-adjust','${value}')`), calm = async (where, small = true) => { await tidy(where); assert.deepEqual([...await p.run(OVERLAPS), ...(small ? await p.run(SMALL) : [])], [], where); };
    await p.until('looks.length>0'); await p.run(`lengths.new='400-600';lengthChanged()`); await p.phone(390, 844);
    // The words decide for this sentence, and the settings of the person stay as they are.
    await p.type('#prompt', '一隻狐狸在雪地裡，直式，水墨畫，給我兩張圖'); assert.deepEqual(await p.run(`[${words},${said},aspect.value,art.key,quantity.value]`), ['直式 · 水墨畫 · 2 張', ['直式', '水墨畫', '2 張'], '16:9', '', '1']);
    await p.until(`/^會補上/.test(${adds})`); await calm('the sentence says it'); await look('line-390');
    // A tap wins until the word is gone.
    await p.click('#setOpen'); await p.click('#shapeQuick [data-pick="1:1"]'); await p.key('Escape', 27); assert.deepEqual(await p.run(`[${words},${said}]`), ['方形 · 水墨畫 · 2 張', ['水墨畫', '2 張']]); await p.type('#prompt', '一隻狐狸，兩張圖'); assert.equal(await p.run(words), '方形 · 2 張'); await p.type('#prompt', '一隻狐狸，直式，兩張圖'); assert.equal(await p.run(words), '直式 · 2 張');
    await p.type('#prompt', '四張椅子，牆上有海報'); assert.deepEqual(await p.run(`[${words},${said}]`), ['方形 · 1 張', []], 'things are no settings');
    await p.type('#prompt', '一隻狐狸在雪地裡，直式，水墨畫，兩張圖'); await p.click('#submit'); await p.until(finished(2));
    assert.deepEqual(await p.run(`data.jobs.slice(0,2).map(j=>[j.options.aspect,j.options.style.name,j.options.typed,/^一隻狐狸在雪地裡，兩張圖/.test(j.prompt)])`), Array(2).fill(['3:4', '水墨畫', '一隻狐狸在雪地裡，直式，水墨畫，兩張圖', true]), 'the sentence is kept as it was typed, and the model gets it without the settings');
    // What will be added stands below the sentence. It can be read, changed, written in another way, or left out.
    await p.click('#newPicture'); await p.click('#setOpen'); await p.click('#shapeQuick [data-pick="16:9"]'); await p.key('Escape', 27); await p.type('#prompt', '一座燈塔，牆上寫著「晨光」'); await p.until(`/畫面上會寫：晨光 · 會補上：/.test(${adds})`, 'the added words'); assert.equal(await p.run('prompt.value'), '一座燈塔，牆上寫著「晨光」', 'the sentence stays as it is');
    await control({writer: '海風吹過草坡，天空是淡淡的橘色，遠方有兩艘小船。塔身的白漆有些剝落，石階旁長著一叢叢黃色的小花，光線從左後方照過來，在草地上拉出長長的影子。空氣裡帶著薄薄的水氣，海面反射著碎碎的光點，構圖把燈塔放在右側三分之一的位置，讓左邊留出寬闊的海面。'}); await p.click('#addsOpen'); await p.click('#addsOther'); await p.until(`/海風/.test(${text('#addsText')})`, 'other words'); await p.key('Escape', 27); await p.until(`!addsDialog.open`);
    for (const [w, h, letters] of [[390, 844], [412, 836, '130%'], [360, 740], [1366, 768]]) {
      if (w > 1000) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); if (letters) await large(letters); await sleep(150); await calm('what is added at ' + w, w < 1000); await look('adds-' + w); await p.click('#addsOpen'); await p.until(shown('#addsText')); await calm('all that is added at ' + w, w < 1000); assert.equal(await p.run(`(()=>{const f=document.querySelector('#homeTitle').getBoundingClientRect(),t=prompt.getBoundingClientRect(),a=document.querySelector('#addsRow').getBoundingClientRect();return t.top>=f.bottom&&t.bottom<=a.top+1})()`), true, 'the words stay in the box'); if (w < 1000) assert.ok(await p.run(`document.querySelector('#addsMore').clientHeight/innerHeight`) > .55, 'the words have most of the screen at ' + w); await look('adds-open-' + w); await p.key('Escape', 27); await p.until(`!addsDialog.open`); if (letters) await large('');
    }
    // Whoever wants to check it first sees it at once: the sign that it is written and its first words are in the box, also with the keyboard open and on low screens. From the page of all its words it is drawn with one press.
    for (const [w, h, typing, least] of [[412, 836, false, 2], [412, 500, true, 1], [412, 430, true, 1], [360, 640, false, 1], [320, 568, false, 1], [360, 360, true, 0], [844, 390, false, 0]]) {
      await p.phone(w, h); if (typing) await p.run(`prompt.focus()`); await sleep(250);
      const [head, lines, inside, press] = await p.run(`(()=>{const box=q=>document.querySelector(q).getBoundingClientRect(),h=box('#addsHead'),s=document.querySelector('#addsSays'),f=box('#form'),c=box('#addsOpen');return [document.querySelector('#addsHead').checkVisibility()&&document.querySelector('#addsHead').textContent,s.checkVisibility()?Math.round(s.clientHeight/parseFloat(getComputedStyle(s).lineHeight)):0,c.top>=f.top&&c.bottom<=Math.min(innerHeight,f.bottom),document.elementFromPoint((c.left+c.right)/2,(c.top+c.bottom)/2)?.closest('button')?.id];})()`);
      assert.match(head, /補寫好了/, `what was written is in sight at ${w}x${h}`); assert.ok(lines >= least, `${lines} lines of it at ${w}x${h}, ${least} are wanted`); assert.ok(inside, `inside of the box at ${w}x${h}`); assert.equal(press, 'addsOpen'); await tidy(`the card at ${w}x${h}`); await look(`card-${w}x${h}`); if (typing) await p.run('prompt.blur()');
    }
    await p.phone(390, 844); await p.click('#addsOpen'); await p.click('#addsPut'); await p.until(`/海風/.test(prompt.value)&&/「晨光」/.test(prompt.value)`, 'written anew, with the letters');
    assert.deepEqual(await p.run('[written.own,written.from]'), [0, '一座燈塔，牆上寫著「晨光」']); await p.click('#submit'); await p.until(finished(3)); assert.match(await p.run(`${last}.prompt`), /海風[\s\S]*晨光/); await control({writer: ''});
    await p.click('#newPicture'); await p.type('#prompt', '一座木橋'); await p.until(shown('#addsRow')); if (!await p.run(shown('#addsNone'))) await p.click('#addsOpen'); await p.click('#addsNone'); assert.deepEqual(await p.run(`[writesNow(),${shown('#addsRow')}]`), [false, false]); await p.click('#undoArchive'); assert.equal(await p.run('writesNow()'), true);
    // A picture that came along: one question.
    await control({writer: JSON.stringify({zh: '左側的柔光，低彩度，細細的顆粒。', en: 'Soft light from the left, a muted palette, fine film grain and calm, even contrast.'})}); await p.file('#file1', [path.join(folder, 'small.png')]); await p.until(shown('#takeRow')); await calm('what the picture is for'); await look('take-390'); assert.deepEqual(await p.run(`[...document.querySelectorAll('#takeFirst label,#takeWords')].map(e=>e.textContent)`), ['改這張', '學畫風', '寫成文字']);
    await p.click('#takeFirst label:has(#intentStyle)'); await p.until('!!adoptedStyle', 'the look is learnt'); await look('take-style-390'); await calm('the look was learnt'); await p.type('#prompt', '一隻貓'); assert.equal(await p.run(`document.querySelector('#submit').disabled`), false); await p.click('#takeFirst label:has(#intentEdit)');
    await p.click('#takeWords'); await p.until(shown('#styleAnswer'), 'the picture in words'); await p.click('#dismissStyle');
    await p.file('#file2', [path.join(folder, 'small.png')]); await p.until(shown('#takeSecond')); const role = `document.querySelector('.v154-roles select').value`, on = `document.querySelector('#takeSecond [aria-pressed=true]').textContent`;
    for (const [w, h, letters] of [[390, 844], [412, 836, '130%'], [360, 640], [1366, 768]]) { if (w > 1000) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); if (letters) await large(letters); await sleep(150); await calm('what the second is for at ' + w, w < 1000); await look('second-' + w); if (letters) await large(''); }
    assert.deepEqual(await p.run(`[${on},${role}]`), ['看句子', '']); await p.click('text=加進去'); assert.deepEqual(await p.run(`[${on},${role}]`), ['加進去', 'person']); await p.click('#takeSecond [data-pick=more]'); await p.until(shown('.v154-roles select')); await p.pick('.v154-roles select', 'color'); assert.equal(await p.run(on), '其他'); await tidy('all the ways'); await p.click('#takeSecond [data-pick=art]'); assert.deepEqual(await p.run(`[${on},${role},${shown('.v154-roles')}]`), ['學畫風', 'art', false]);
  },
  // The base picture that stays: by hand, because it is a file of one's own, or because work on it would be lost.
  async keep() {
    const on = `data.jobs.findIndex(j=>j.id===previous?.id)`, note = text('#baseNote'), tile = strip, sizes = [[390, 844], [360, 740], [1366, 768]];
    const differs = async (n, says, why) => assert.deepEqual(await p.run(`[${on},${note},${shown('#baseUse')},document.querySelector('#drop1').classList.contains('other')]`), [n, says, true, true], why);
    const same = async (n, why) => assert.deepEqual(await p.run(`[${on},${note},${shown('#baseUse')},document.querySelector('#drop1').classList.contains('other')]`), [n, '', false, false], why);
    const pin = () => p.run(`[document.querySelector('#basePin').getAttribute('aria-pressed'),${text('#basePinText')}]`), kept = ['true', '已固定'], free = ['false', '固定底圖'];
    const paint = async leave => {
      await p.click('#regionPanel summary'); await p.click('#drawOpen');
      await p.until(`document.querySelector('#drawDialog').open&&document.querySelector('#drawCanvas').width>0&&!document.querySelector('#drawApply').disabled`); await sleep(300);
      const box = await p.run(`(()=>{const r=document.querySelector('#drawCanvas').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()`);
      await p.drag([box[0] + box[2] * .4, box[1] + box[3] * .4], [box[0] + box[2] * .6, box[1] + box[3] * .6]); await p.until(`/可修改/.test(${text('#maskStats')})`, 'something is painted'); await p.click(leave); await p.until(`!document.querySelector('#drawDialog').open`);
      await p.run(`document.querySelector('#regionPanel').open=false`);
    };
    for (const words of ['a red fox', 'a green teapot']) await make(words);
    await p.click('#canvasEdit'); assert.deepEqual(await pin(), free);
    await p.click('#basePin'); await tile(1);
    assert.deepEqual(await pin(), kept); await differs(0, '和畫面的圖不同', 'it is kept, and the page says so');
    const row = `['#prompt','#submit'].map(e=>document.querySelector(e).getBoundingClientRect().bottom).join()`; await p.click('#canvasEdit'); const high = await p.run(row); await p.click('#backToLook');
    for (const [width, height] of sizes) { await p.size(width, height); await tidy('a base picture that is kept, ' + width); }
    // A reload keeps the choice.
    await pictures(); await p.click('#canvasEdit'); await p.until(shown('#thumb1')); assert.deepEqual([await pin(), await p.run(on)], [kept, 0]);
    await tile(1); await differs(0, '和畫面的圖不同');
    await p.click('#basePin'); assert.deepEqual(await pin(), free); await same(1, 'let go, it is the picture on the canvas at once');
    assert.equal(await p.run(row), high, 'the words and the button are where they were'); await tile(0); await same(0, 'and goes along again');
    // Take the one on the canvas once, without letting go.
    await p.click('#basePin'); await tile(1); await p.click('#baseUse'); await same(1); assert.deepEqual(await pin(), kept); await p.click('#basePin');
    // A file of one's own was chosen on purpose.
    const drop = `(()=>{const t=new DataTransfer();t.items.add(new File([Uint8Array.from(atob('${fs.readFileSync(path.join(folder, 'small.png')).toString('base64')}'),c=>c.charCodeAt(0))],'dropped.png',{type:'image/png'}));document.querySelector('#desktop').dispatchEvent(new DragEvent('drop',{dataTransfer:t,bubbles:true,cancelable:true}))})()`;
    for (const [bring, name] of [[() => p.file('#file1', [path.join(folder, 'base.png')]), 'base.png'], [() => p.run(drop), 'dropped.png']]) {
      await bring(); await p.until(`slots[0]?.label==='${name}'`); assert.deepEqual([await pin(), await p.run('pinned()')], [free, true], name + ' stays by itself while others are looked at');
      await tile(0); await differs(-1, '和畫面的圖不同'); assert.equal(await p.run('slots[0].label'), name);
    }
    await p.type('#prompt', 'make it blue'); await p.click('#baseUse'); await same(0); assert.deepEqual([await pin(), await p.run('prompt.value')], [free, 'make it blue']);
    await p.click('#undoArchive'); await p.until(`slots[0].label==='dropped.png'`, 'the file comes back'); assert.deepEqual(await pin(), free);
    await p.click('#basePin'); assert.deepEqual(await pin(), kept, 'one press keeps it for good'); await p.click('#basePin'); assert.equal(await p.run(`pinned()||slots[0].label!=='dropped.png'`), false, 'it is still the picture on the canvas');
    await p.type('#prompt', ''); await tile(1); await same(1, 'let go, it makes way like any other'); await p.click('#undoArchive'); await p.until(`slots[0].label==='dropped.png'`); assert.equal(await p.run('pin'), false, 'and comes back as it was');
    // The next change goes on with the new picture. One press goes back to the photograph, and another one keeps it for every change.
    await make('make it blue'); await same(0, 'on with the new version'); assert.deepEqual(await pin(), free);
    await p.click('#undoArchive'); await p.until(`slots[0].label==='dropped.png'`, 'back to the photograph'); await p.click('#basePin'); assert.deepEqual(await pin(), kept);
    await make('make it red'); await differs(-1, '和畫面的圖不同', 'kept on purpose, a new version does not take its place'); await p.click('#baseUse'); await same(0); await p.click('#basePin'); assert.deepEqual(await pin(), free);
    // An area belongs to one picture. It shows on the canvas, stays while other pictures are looked at, and only goes when the person says so.
    const clear = async () => { await p.click('#regionPanel summary'); await p.click('#regionClear'); await p.run(`document.querySelector('#regionPanel').open=false`); };
    await make('make it round'); await paint('#drawApply'); await p.until(shown('#canvasVeil'), 'the area lies on the picture'); assert.equal(await p.run('studio.current()===previous.id'), true);
    await p.run('hideToast()'); for (const [width, height] of [[390, 844], [1366, 768]]) { await p.size(width, height); await tidy('an area on the picture, ' + width);
      assert.deepEqual(await p.run(`[...document.querySelectorAll('#canvasToolbar :is(button,summary,a,select)')].filter(e=>e.checkVisibility()).filter(e=>{const r=e.getBoundingClientRect();return r.left<0||r.right>innerWidth}).map(e=>e.id||e.textContent)`), [], 'every tool of the picture is on the screen at ' + width);
    }
    await clear(); await tile(1); await paint('#drawApply');
    await p.type('#prompt', 'only here'); await tile(0); await differs(1, '有選區，先不換'); assert.deepEqual(await p.run(`[!!regionFile,${shown('#canvasVeil')}]`), [true, false]); assert.deepEqual(await pin(), free);
    await p.run('hideToast()'); for (const [width, height] of sizes) {
      await p.size(width, height); await p.run('studio.make(true)'); await sleep(60);
      if (width > 360) await tidy('an area on another picture, ' + width); // With words and an area, the box leaves a screen of 360 × 740 no room for the picture and its tools.
      assert.deepEqual(await p.run(`['basePin','baseUse'].map(id=>{const b=document.querySelector('#'+id),r=b.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&b.contains(document.elementFromPoint(r.x+4,r.y+r.height/2))&&b.contains(document.elementFromPoint(r.right-4,r.y+r.height/2))})`), [true, true], 'both can be pressed at ' + width);
    }
    await p.click('#baseUse'); await same(0); assert.deepEqual(await p.run('[!!regionFile,prompt.value]'), [false, 'only here']); assert.match(await p.run(text('#toastText')), /舊選區已移除/);
    await p.click('#undoArchive'); await p.until('!!regionFile', 'the area comes back'); assert.equal(await p.run(on), 1);
    await clear();
    // Painted, but not taken over yet.
    await paint('#drawClose'); assert.equal(await p.run('regionFile'), null); await tile(0); await differs(1, '有選區，先不換');
    await p.click('#canvasEdit'); await same(0, 'another picture is begun without it'); await tile(1); await p.click('#canvasEdit'); await same(1);
    await p.run(`document.querySelector('#regionPanel').open=true`); await p.click('#drawOpen'); await p.until(`/已帶回上次沒有套用的選區/.test(${text('#drawMessage')})`, 'it is still there'); await p.click('#drawClose'); await p.until(`!document.querySelector('#drawDialog').open`, 'the window of the area closes'); await p.run(`document.querySelector('#regionPanel').open=false`);
    await tile(0); await p.click('#useHere'); await same(0);
    // So does a wider format, until it is sent. Then the new picture is the base, and is not made wider again.
    await p.pick('#size', '1:1'); await tile(1); await differs(0, '要延伸，先不換'); assert.equal(await p.run('size.value'), '1:1');
    await tidy('a wider format on another picture'); await make('with more sky');
    assert.deepEqual(await p.run(`[data.jobs[0].options.extend,data.jobs[0].options.previous===data.jobs[1].id,size.value]`), ['1:1', true, '']); await same(0, 'sent, so nothing is lost');
    // When it fails after the person went on to another picture, the words come back. The format was meant for the other one.
    await control({mode: 'cut', steps_delay: .05}); await p.pick('#size', '16:9'); await send('with a wide sky'); await p.until(`data.active&&prompt.value===''`);
    await tile(2); await same(2); await p.until(`!data.active&&data.jobs[0].status==='failed'&&prompt.value==='with a wide sky'`, 'the words are back'); assert.deepEqual(await p.run(`[${on},size.value]`), [2, '']);
    // Not looked at another one: all of it comes back, and holds the picture again.
    await p.pick('#size', '1:1'); await send(''); await p.until(`data.active&&prompt.value===''`); await p.until(`!data.active&&data.jobs[0].status==='failed'&&prompt.value==='with a wide sky'`);
    assert.equal(await p.run('size.value'), '1:1'); const base = await p.run('previous.id'); await tile(2);
    assert.deepEqual(await p.run(`[previous.id,${note}]`), [base, '要延伸，先不換']);
  },
  // Whatever the canvas can do with a picture is one or two touches away in the large view too.
  async enlarged() {
    await p.phone(412, 836); await p.go(HOME); await make('a red fox'); const open = `document.querySelector('#imagePreview').open`, menu = `document.querySelector('#imagePreviewMenu').open`;
    const touched = async e => { const [x, y] = await p.run(`(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector(${JSON.stringify(e)}).getBoundingClientRect())`), at = [{x, y, id: 0}]; await p.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: at}); await p.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []}); await sleep(150); };
    const inside = q => p.run(`[...document.querySelectorAll(${JSON.stringify(q)})].filter(e=>e.checkVisibility()).filter(e=>{const r=e.getBoundingClientRect();return r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight;}).map(e=>e.id)`), large = async more => { await p.run(`document.querySelector('#canvasLarge').click()`); await p.until(open); await p.run(`document.querySelector('#imagePreview').classList.remove('bare')`); await sleep(200); if (more) { await touched('#imagePreviewMenu summary'); await p.until(menu); } };
    const seen = `[...document.querySelectorAll('#previewMoreList>:is(button,a)')].filter(e=>e.checkVisibility()).map(e=>e.id)`, look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `enlarged-${name}.png`)); } };
    for (const [w, h] of [[360, 640], [390, 844], [412, 836], [844, 390], [320, 568]]) {
      await p.phone(w, h); await sleep(150); await large(false); const where = `the large view at ${w}x${h}`;
      assert.deepEqual(await inside('#previewDeeds>*'), [], where); assert.deepEqual([...await p.run(OVERLAPS), ...await p.run(SMALL)], [], where); await tidy(where); await look(w);
      assert.deepEqual(await p.run(`[...document.querySelectorAll('#previewDeeds>*')].filter(e=>e.checkVisibility()).filter(e=>!e.querySelector('svg')||!e.getAttribute('aria-label')).map(e=>e.id)`), [], 'a sign with a name');
      await touched('#imagePreviewMenu summary'); await p.until(menu); assert.deepEqual(await p.run(seen), ['previewRefineDeed', 'previewAgain', 'previewCut', 'previewStyle', 'previewSame', 'previewInfo', 'previewTalk', 'previewDiagnose', 'imagePreviewOriginal'], where);
      assert.deepEqual(await p.run(SMALL), [], 'the menu of ' + where); if (h >= 640) await tidy('the menu of ' + where); await look(w + '-menu'); await p.run('imagePreview.close()'); await p.until(`!${open}`);
    }
    // Each one closes the view and does it with this picture.
    await p.phone(412, 836); const first = await p.run('data.jobs[0].id'), drawn = async (what, check) => { await p.until(`data.jobs[0].id!==${JSON.stringify(await p.run('window.before'))}&&!data.active&&data.jobs[0].status==='done'`, what); assert.equal(await p.run(open), false, what); assert.ok(await p.run(check), what); }, from = async id => { await p.run(`studio.show(data.jobs.find(j=>j.id===${JSON.stringify(id)}));window.before=data.jobs[0].id`); await sleep(150); };
    await from(first); await large(false); await touched('#previewRefine'); await drawn('it is made larger', `!!data.jobs[0].options.refine&&data.jobs[0].reference_from!==null`);
    await from(first); await large(false); await touched('#previewRedo'); await drawn('one more of it', `!data.jobs[0].options.refine&&JSON.stringify([data.jobs[0].result.size,data.jobs[0].options.backdrop??null])===JSON.stringify([data.jobs.find(j=>j.id===${JSON.stringify(first)}).result.size,null])`);
    await from(first); await large(true); await touched('#previewCut'); await drawn('only the subject', `!!data.jobs[0].result.alpha`);
    await from(first); await large(true); await p.run(`document.querySelector('#previewRatios>button').scrollIntoView({block:'nearest'})`); const ratio = await p.run(text('#previewRatios>button')); await touched('#previewRatios>button'); await drawn('more around it', `data.jobs[0].options.extend===${JSON.stringify(ratio)}`);
    await control({writer: JSON.stringify({zh: '左側的柔光，低彩度，細細的顆粒。', en: 'Soft light from the left, a muted palette, fine film grain and calm, even contrast.'})}); await from(first); await large(true); await touched('#previewStyle'); await p.until(`!${open}&&document.querySelector('#intentStyle').checked&&!!adoptedStyle`, 'its style is borrowed');
    await p.run('studio.make(false)'); await from(first); await large(true); await touched('#previewInfo'); await p.until(`!${open}&&!document.querySelector('#info').hidden`, 'what was asked for'); await p.key('Escape', 27); await p.until(`document.querySelector('#info').hidden`);
    // What was made of it belongs to the same group: the view opens all of them.
    await from(first); await large(true); if (await p.run(shown('#previewGroup'))) { await look('group-menu'); await touched('#previewGroup'); await p.until(`!${open}&&!!document.querySelector('.batch-dialog[open]')`, 'the group'); await p.key('Escape', 27); }
  },
  // Looking at pictures with a finger: a tap makes one large, a wipe goes on to the next, and the way back is the button of the phone.
  async swipe() {
    await p.phone(390, 844); await p.go(HOME);
    const touch = (type, ...points) => p.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y], id) => ({x, y, id}))});
    const press = at => Promise.all([touch('touchStart', at), touch('touchEnd')]);
    const middle = e => p.run(`(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector(${JSON.stringify(e)}).getBoundingClientRect())`), tap = async e => { await press(await middle(e)); await sleep(120); };
    const wipe = async (from, to) => { await touch('touchStart', from); for (let i = 1; i <= 6; i++) await touch('touchMove', from.map((v, k) => v + (to[k] - v) * i / 6)); await touch('touchEnd'); await sleep(120); };
    const onward = () => wipe([90, 150], [290, 146]), back = () => wipe([300, 150], [110, 156]), open = `document.querySelector('#imagePreview').open`, large = `document.querySelector('#imagePreviewPhoto')`, at = `data.jobs.findIndex(j=>j.id===studio.current())`, zoom = `document.querySelector('#previewZoom').value`;
    const seen = n => p.until(`${open}&&${text('#imagePreviewSize')}.endsWith('${n} / 3')&&!${large}.hidden&&${large}.naturalWidth>0`, 'the large picture ' + n);
    for (const words of ['a red fox', 'a green teapot', 'a blue boat']) await make(words);
    // On the canvas.
    assert.equal(await p.run(at), 0); await onward(); assert.equal(await p.run(at), 1, 'a wipe to the right goes on'); await back(); assert.equal(await p.run(at), 0, 'and to the left back'); await back(); assert.equal(await p.run(at), 0, 'there is nothing before the first');
    await p.until(`!document.querySelector('#canvasPhoto').hidden&&document.querySelector('#canvasPhoto').naturalWidth>0`); await tap('#canvasPhoto'); await seen(1);
    assert.deepEqual(await p.run(`(r=>[r.x,r.y,r.width,r.height])(document.querySelector('#imagePreview').getBoundingClientRect())`), [0, 0, 390, 844], 'the picture has the whole screen');
    // Nothing but the picture, so it can be shown to somebody. One touch brings what can be done with it.
    const controls = `document.querySelector('#previewDeeds').checkVisibility({visibilityProperty:true})`; assert.equal(await p.run(controls), false, 'only the picture'); await press([195, 420]); await p.until(controls, 'a touch brings the rest');
    await phones('large'); await p.phone(390, 844); await sleep(150);
    await onward(); await seen(2); assert.equal(await p.run(at), 1, 'the canvas goes along'); await onward(); await seen(3); await onward(); await seen(3); await back(); await seen(2);
    // Two fingers, and two taps. Then a finger moves the picture and turns no page.
    await touch('touchStart', [180, 400], [210, 400]); for (let i = 1; i <= 8; i++) await touch('touchMove', [180 - i * 8, 400], [210 + i * 8, 400]); await touch('touchEnd');
    assert.ok(await p.run(`new DOMMatrix(getComputedStyle(${large}).transform).a`) > 3, 'larger'); await back(); await seen(2);
    await sleep(400); await press([195, 420]); await sleep(60); await press([195, 420]); await p.until(`${zoom}==='fit'`, 'two taps: all of it'); await sleep(400);
    // What can be done with it is below.
    await tap('#previewStar'); await p.until(`data.jobs[1].starred===true`, 'a favourite');
    await tap('#imagePreviewMenu summary'); await sleep(200); await tap('#previewInfo'); await p.until(`!${open}&&!document.querySelector('#info').hidden`, 'what was asked for'); assert.equal(await p.run(at), 1);
    await p.key('Escape', 27); await p.until(`document.querySelector('#info').hidden`, 'the way back closes the panel');
    await tap('#canvasPhoto'); await seen(2); await wipe([200, 300], [205, 520]); await p.until(`!${open}`, 'a pull downwards puts it away');
    // Where a new picture is written, a stroke to the right leads to what was drawn before, and one to the left leads back. A short one, or one in the row of pictures, does not.
    await p.click('#newPicture'); await p.until('studio.home()'); const past = `!document.querySelector('#history').hidden`;
    await wipe([120, 400], [160, 402]); assert.equal(await p.run(past), false, 'a short one does nothing'); await wipe([90, 400], [300, 410]); await p.until(past, 'the pictures from before'); assert.notEqual(await p.run('document.activeElement.id'), 'search', 'no keyboard'); await wipe([300, 500], [90, 505]); await p.until(`!(${past})&&studio.home()`, 'and back');
    await wipe(await middle('#homeRow'), (await middle('#homeRow')).map((v, i) => v + (i ? 0 : 150))); await sleep(150); assert.equal(await p.run(past), false, 'the row has its own way'); await p.click('#homeAll'); await tap('#reel .tile'); await p.until(`!studio.home()&&${at}===0`);
    // The library stays where it is behind the picture, and no keyboard comes up.
    const library = async () => { await tap('#moreOpen'); await tap('#historyToggle'); };
    await library(); await p.until(`!document.querySelector('#history').hidden&&document.querySelectorAll('#jobs .job').length===3`); assert.notEqual(await p.run('document.activeElement.id'), 'search', 'the keyboard stays away');
    await tap('#jobs .job:nth-child(1) .preview'); await seen(1); await onward(); await seen(2); assert.equal(await p.run(at), 0); await onward(); await seen(3); assert.equal(await p.run(at), 0, 'only looked at'); await wipe([200, 300], [205, 520]); await p.until(`!${open}`); assert.equal(await p.run(`document.querySelector('#history').hidden`), false, 'back in the library');
    // One less, and it can be brought back from the same place.
    await tap('#jobs .job:nth-child(3) .preview'); await seen(3); await tap('#previewDrop'); await p.until(`data.jobs.length===2&&${text('#imagePreviewSize')}.endsWith('2 / 2')`, 'the one beside it follows'); await p.until(shown('#undoArchive')); await tap('#undoArchive'); await p.until(`data.jobs.length===3`, 'brought back');
    await p.key('Escape', 27); await p.until(`!${open}`, 'the way back closes the picture first'); assert.equal(await p.run(`document.querySelector('#history').hidden`), false); await p.key('Escape', 27); await p.until(`document.querySelector('#history').hidden`, 'then the library');
    // From a large picture on to a change of it.
    await library(); await p.until(`!document.querySelector('#history').hidden`); await tap('#jobs .job:nth-child(3) .preview'); await seen(3); await tap('#previewEdit'); await p.until(`!${open}&&data.jobs.findIndex(j=>j.id===previous?.id)===2&&document.querySelector('#history').hidden`, 'that one is the base');
    // The selection has nearly the whole screen, two fingers enlarge it, and they paint nothing.
    await tap('#circleOpen'); await p.until(`document.querySelector('#drawDialog').open&&document.querySelector('#drawBase').naturalWidth>0&&!document.querySelector('#drawDialog .draw-tools button').disabled`); await sleep(200);
    const [bw, bx, by] = await p.run(`(r=>[r.width,r.x+r.width/2,r.y+r.height/2])(document.querySelector('#drawBase').getBoundingClientRect())`); assert.ok(bw > 340, 'as wide as the phone: ' + bw);
    await touch('touchStart', [bx - 15, by], [bx + 15, by]); for (let i = 1; i <= 8; i++) await touch('touchMove', [bx - 15 - i * 5, by], [bx + 15 + i * 5, by]); await touch('touchEnd'); await sleep(100);
    assert.ok(await p.run(`document.querySelector('#drawBase').getBoundingClientRect().width`) > bw * 2, 'larger'); assert.match(await p.run(text('#maskStats')), /尚未選取/, 'two fingers paint nothing');
    await wipe([bx - 40, by], [bx + 40, by + 10]); await p.until(`!/尚未選取/.test(${text('#maskStats')})`, 'one finger does'); await phones('selection'); await p.phone(390, 844); await tap('#drawClose');
    // It can stand among the apps of the phone.
    const app = await p.run(`fetch(document.querySelector('link[rel=manifest]').href).then(async r=>[r.headers.get('Content-Type'),await r.json()])`); assert.match(app[0], /^application\/manifest\+json/); assert.deepEqual([app[1].display, app[1].icons.length > 1], ['standalone', true]);
    assert.deepEqual(await p.run(`Promise.all(${JSON.stringify(app[1].icons)}.map(async i=>{const x=new Image();x.src=new URL(i.src,document.querySelector('link[rel=manifest]').href);await x.decode();return i.sizes==='any'||x.naturalWidth+'x'+x.naturalHeight===i.sizes;}))`), app[1].icons.map(() => true), 'every sign is there in its size');
  },
  // The same with a thumb on two phones. Nothing is pointed at, so what says which picture is changed can be seen, read and pressed as it is.
  // A phone that only looks: the picture, what it was asked for, and what can be done with it. The box to write in comes with a press.
  async look() {
    const touch = (type, ...points) => p.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y], id) => ({x, y, id}))});
    const middle = e => p.run(`(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector(${JSON.stringify(e)}).getBoundingClientRect())`), tap = async e => { const spot = Array.isArray(e) ? e : await middle(e); await Promise.all([touch('touchStart', spot), touch('touchEnd')]); await sleep(150); };
    const drag = async (from, to, end = true) => { await touch('touchStart', from); for (let i = 1; i <= 8; i++) await touch('touchMove', from.map((v, k) => v + (to[k] - v) * i / 8)); if (end) await touch('touchEnd'); };
    const now = `data.jobs.findIndex(j=>j.id===studio.current())`, long = '清晨的老街剛下過雨，石板路面映著兩側木造店家的暖黃燈光。一位穿深藍色風衣的女子撐著透明雨傘走在畫面右側。'.repeat(6);
    await p.phone(390, 844); await p.go(HOME); await p.run(`document.querySelector('#writeDetails').checked&&document.querySelector('#writeDetails').click()`);
    for (const words of ['a red fox', 'a green teapot', long]) await make(words);
    // The words of the picture, a few lines of them, and all of them after a press.
    await p.until(shown('#about')); assert.deepEqual(await p.run(`[${shown('#prompt')},${shown('#nextRow')},${text('#aboutMore')}]`), [false, true, '全文']); assert.ok((await p.run(text('#aboutWords'))).startsWith(long.slice(0, 40)));
    const few = await p.run(`document.querySelector('#aboutWords').clientHeight`); await tap('#aboutMore'); assert.equal(await p.run(text('#aboutMore')), '收起'); assert.ok(await p.run(`document.querySelector('#aboutWords').clientHeight`) > few, 'more of the words'); await tidy('all the words of a picture'); await phones('all the words of a picture'); await p.phone(390, 844);
    // Another picture shows its own words, short again. It moves with the finger, and slides in.
    const [x, y] = await middle('#canvasFrame'); await p.run(`window.slid=0;new MutationObserver(l=>{for(const m of l)for(const n of m.addedNodes)if(n.classList?.contains('slide'))slid++;}).observe(document.querySelector('#canvasFrame'),{childList:true,subtree:true})`);
    await drag([x - 60, y], [x + 90, y], false); assert.ok(await p.run('slid') > 0, 'the next picture comes along'); await touch('touchEnd'); await p.until(`${now}===1`, 'the next picture'); await p.until(`!document.querySelector('#canvasFrame .slide')`, 'and stands still');
    assert.deepEqual(await p.run(`[${text('#aboutWords')},${shown('#aboutMore')}]`), ['a green teapot', false]);
    // To write, and back. The words that were typed stay.
    await tap('#canvasEdit'); await p.until(shown('#prompt')); assert.equal(await p.run(shown('#about')), false); await p.type('#prompt', 'make it blue'); await p.run('prompt.blur()'); await tap('#backToLook'); assert.deepEqual(await p.run(`[${shown('#about')},${shown('#prompt')},prompt.value]`), [true, false, 'make it blue']);
    // Away with one press, and back again. The note goes on its own, and does not stand in the way of the next touch.
    await tap('#canvasDrop'); await p.until(`data.jobs.length===2`, 'one picture less'); assert.equal(await p.run(shown('#undoArchive')), true); await tap('#undoArchive'); await p.until(`data.jobs.length===3`, 'and here again');
    await p.run(`toast('一句說明')`); const began = Date.now(); await p.until(`document.querySelector('#toast').hidden`, 'a note goes'); assert.ok(Date.now() - began < 3000, 'after ' + (Date.now() - began) + ' ms');
    await p.run(`toast('一句說明')`); await sleep(800); await tap([195, 120]); assert.equal(await p.run(`document.querySelector('#toast').hidden`), true, 'a touch beside it puts it away'); if (await p.run(`document.querySelector('#imagePreview').open`)) await p.key('Escape', 27);
    // A picture of a group: this one alone, or the whole group.
    await p.run(`studio.show(data.jobs[0])`); await tap('#canvasEdit'); await p.type('#prompt', 'at night'); await p.run(`document.querySelector('#submit').click()`); await p.until(`data.jobs.length===4&&data.jobs[0].status==='done'`); await p.until(shown('#dropMenu')); await tap('#dropMenu summary'); assert.deepEqual(await p.run(`[${shown('#dropOne')},${shown('#dropAll')}]`), [true, true]); await tidy('one or all'); await tap('#dropAll'); await p.until(`data.jobs.length===2`, 'the group is gone');
    // A pull from the top goes one step back, and nothing is loaded again. A short pull does nothing.
    await p.run(`studio.show(data.jobs[1]);window.before=1`); await drag([195, 90], [195, 150]); await sleep(200); assert.deepEqual(await p.run(`[window.before,document.querySelector('#pullSign').hidden]`), [1, true], 'a short pull');
    await drag([195, 90], [195, 300], false); assert.equal(await p.run(text('#pullSign')), '放開就回主頁'); await touch('touchEnd'); await p.until(`studio.home()`, 'home'); assert.deepEqual(await p.run(`[window.before,history.state.at]`), [1, 'home']);
    // On home it loads the page again.
    await drag([195, 90], [195, 300], false); assert.equal(await p.run(text('#pullSign')), '放開就重新載入'); await touch('touchEnd'); await p.until(`window.before===undefined&&typeof studio!=='undefined'&&!!studio&&data.jobs.length===2`, 'the page loads again'); assert.equal(await p.run('studio.home()'), true);
  },
  // Writing on a phone: every button stays on the screen, and what was wiped comes back.
  async desk() {
    const value = `document.querySelector('#prompt').value`, long = '清晨的老街剛下過雨，石板路面映著兩側木造店家的暖黃燈光。一位穿深藍色風衣的女子撐著透明雨傘走在畫面右側。'.repeat(14);
    const whole = async where => {
      for (const [width, height] of [[390, 844], [360, 640], [844, 390], [320, 640]]) {
        await p.phone(width, height); await sleep(150);
        assert.deepEqual(await p.run(`(()=>{const out=[],s=document.querySelector('#submit').getBoundingClientRect();if(document.documentElement.scrollWidth>innerWidth)out.push('the page scrolls sideways');
          for(const e of document.querySelectorAll('#form button,#form summary,#form select')){if(!e.checkVisibility()||e.closest('.sheet'))continue;const r=e.getBoundingClientRect();if(r.width&&(r.left<0||r.right>innerWidth))out.push((e.id||e.textContent)+' leaves the screen');}
          if(s.width<44||s.top<0||s.bottom>innerHeight)out.push('the button to start: '+[s.top,s.bottom,s.width]);return out})()`), [], `${where}, ${width}x${height}`);
      }
      await p.phone(390, 844); await sleep(100);
    };
    await p.phone(390, 844); await p.go(HOME); await whole('empty');
    // Wiped with its button, and back, and forward again.
    await p.type('#prompt', 'a lantern on a wet street'); assert.equal(await p.run(shown('#counter')), false, 'a short text needs no number'); await p.click('#promptClear'); assert.deepEqual(await p.run(`[${value},${shown('#promptBack')},${text('#promptBack')}]`), ['', true, '復原']);
    await p.click('#promptBack'); assert.deepEqual(await p.run(`[${value},${shown('#promptBack')}]`), ['a lantern on a wet street', false], 'the button beside it wipes it again');
    // Wiped with the keyboard. A small change is no reason for a button.
    await p.run(`prompt.focus();prompt.select()`); await p.key('Backspace', 8); assert.deepEqual(await p.run(`[${value},${shown('#promptBack')}]`), ['', true]); await p.click('#promptBack'); assert.equal(await p.run(value), 'a lantern on a wet street'); await p.run('prompt.focus()'); await p.send('Input.insertText', {text: '!'}); assert.deepEqual(await p.run(`[${value}.length,${shown('#promptBack')}]`), [26, false]);
    // An example takes the place of a text, which comes back.
    await p.run(`document.querySelector('#example').click()`); assert.ok(await p.run(value + `.startsWith('寫實野生動物')`)); await p.click('#undoArchive'); assert.equal(await p.run(value), 'a lantern on a wet street!');
    // A long text has the whole screen, and says when it is too long.
    await p.run(`prompt.select()`); await p.type('#prompt', long); assert.equal(await p.run(text('#counter')), long.length.toLocaleString('en') + ' 字'); await whole('a long text'); await p.click('#writeWide'); await p.until(shown('#wideBar')); assert.equal(await p.run(text('#wideCount')), long.length.toLocaleString('en') + ' 字'); await tidy('the whole screen to write'); await phones('the whole screen to write'); await p.phone(390, 844);
    await p.click('#wideClear'); await p.click('#wideBack'); assert.equal(await p.run(value + '.length'), long.length); await p.click('#wideDone'); assert.equal(await p.run(shown('#wideBar')), false);
    // The length in numbers goes along, and is kept.
    await p.run(`prompt.select()`); await p.type('#prompt', 'a lantern'); await p.click('#writeMenu summary'); await tidy('how it is written'); await p.pick('#writeLength', '800-1000'); assert.match(await p.run(text('#writeLabel')), /800/); await whole('with a length'); await p.key('Escape', 27); assert.equal(await p.run(`document.querySelector('#writeMenu').open`), false);
    await p.run(`document.querySelector('#submit').click()`); await p.until(`data.jobs[0]?.status==='done'`, 'drawn', 40000); assert.equal(await p.run(`data.jobs[0].options.detail`), '800-1000');
    await p.click('#canvasEdit'); await whole('an edit without words'); await p.type('#prompt', 'make it blue'); await whole('an edit');
    await p.phone(390, 420); await p.run('prompt.focus()'); await sleep(200); assert.ok(await p.run(`(r=>r.bottom<=innerHeight&&r.top>=0)(document.querySelector('#submit').getBoundingClientRect())&&document.querySelector('#prompt').clientHeight>=40`), 'with the keyboard');
    // Whatever stands above it, the button that starts is on the screen: with a note and long words, and on a turned phone with its keyboard.
    await p.phone(390, 844); await p.run('prompt.select()'); await p.type('#prompt', long); await control({writer: JSON.stringify({zh: '左側的柔光，低彩度，細細的顆粒。', en: 'Soft light from the left, a muted palette, fine film grain and calm, even contrast.'})}); await p.click('#intentChooser label:has(#intentStyle)'); await whole('long words that only borrow a style');
    await p.phone(844, 200); await p.run('prompt.focus()'); await sleep(200); assert.ok(await p.run(`(r=>r.bottom<=innerHeight&&r.top>=0)(document.querySelector('#submit').getBoundingClientRect())&&document.querySelector('#prompt').clientHeight>=40`), 'a turned phone with the keyboard'); assert.deepEqual(await p.run(`[...document.querySelectorAll('.tools>*')].filter(e=>e.checkVisibility()&&e.id!=='counter').map(e=>e.id)`), ['submit'], 'nothing else has room there');
    await p.until('!!adoptedStyle', 'the look is read'); await control({writer: ''}); await p.phone(390, 844); await p.click('#intentChooser label:has(#intentEdit)');
    // With the keyboard open: the button stays where it is pressed.
    await p.run('prompt.focus()');
    for (const [width, height] of [[390, 420], [360, 330]]) { await p.phone(width, height); await p.run('prompt.focus()'); await sleep(200); await p.click('#writeWide'); await p.until(shown('#wideBar'), 'the whole screen for the words'); assert.ok(await p.run(`document.querySelector('#prompt').clientHeight>=${height}*.5`)); await p.click('#wideDone'); await p.run('prompt.focus()'); await sleep(150); await p.click('#promptClear'); assert.equal(await p.run(value), ''); await p.click('#promptBack'); assert.equal(await p.run(value + '.length'), long.length); }
  },
  // What happens while somebody is in the middle of something: writing the next words, typing a number, reading on another page.
  async midway() {
    const value = `document.querySelector('#prompt').value`, long = '清晨的老街剛下過雨，石板路面映著兩側木造店家的暖黃燈光。一位穿深藍色風衣的女子撐著透明雨傘走在畫面右側。'.repeat(6), done = `data.jobs[0]?.status==='done'&&!data.active`;
    // A number of any size counts, and the key at its end only confirms it.
    await p.size(1366, 860); await p.go(HOME); await p.type('#prompt', 'a lantern'); await p.pick('#writeLength', 'own'); const before = await p.run('data.jobs.length');
    await p.run(`document.querySelector('#writeFew').select()`); await p.type('#writeFew', '870'); await p.until(shown('#writeFew')); await p.key('Enter', 13); assert.equal(await p.run('document.activeElement.id'), 'writeMost'); await p.type('#writeMost', '1033'); await p.key('Enter', 13); await sleep(300);
    assert.deepEqual(await p.run(`[data.jobs.length,${value},lengthNow()]`), [before, 'a lantern', '870-1033'], 'nothing is sent by it');
    await p.run(`document.querySelector('#submit').click()`); await p.until(`data.jobs.length===${before + 1}&&${done}`, 'a length that is no round number', 40000); assert.equal(await p.run('data.jobs[0].options.detail'), '870-1033'); await p.pick('#writeLength', 'usual');
    // The picture lands while the next words are typed. On a phone the box stays, with all of them.
    await p.phone(390, 844); await p.go(HOME); await p.run(`document.querySelector('#newPicture')?.checkVisibility()&&document.querySelector('#newPicture').click()`); await p.run(`document.querySelector('#writeDetails').checked&&document.querySelector('#writeDetails').click()`);
    await control({steps_delay: .4}); await p.run(`prompt.focus()`); await p.type('#prompt', 'a red fox'); await p.run(`document.querySelector('#submit').click()`); await p.until(`!!data.active&&${value}===''`); await p.run('prompt.focus()'); await p.type('#prompt', 'make it bl'); await p.until(done, 'it lands', 30000); await sleep(300);
    assert.deepEqual(await p.run(`[${shown('#prompt')},document.activeElement.id]`), [true, 'prompt'], 'the box stays under the fingers'); assert.equal(await p.run(value), 'make it bl'); await p.type('#prompt', 'make it blue'); await tidy('the next words beside a picture that has just landed');
    // A message about it waits until they are written, and then goes by itself.
    await p.phone(390, 420); await sleep(150); await p.run(`showNotice('畫好了：a red fox','看這張',()=>{})`); assert.equal(await p.run(shown('#notice')), false, 'it does not lie on what is typed'); await p.phone(390, 844); await p.run('prompt.blur()'); assert.equal(await p.run(shown('#notice')), true); await p.until(`document.querySelector('#notice').hidden`, 'it goes by itself', 12000);
    // Another picture is still being drawn when the page is loaded again. The words keep the picture that they are about.
    const base = await p.run('data.jobs[0].id'); await p.click('#homeOn'); await p.until(`slots[0]&&previous?.id==='${base}'`); await p.run('prompt.focus()'); await p.type('#prompt', 'make it blue and round');
    await control({steps_delay: 1.2}); await p.run(`fetch('/api/jobs',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({prompt:'a green teapot',preset:preset.value})}).then(r=>r.json()).then(j=>window.other=j.id)`); await p.until('!!data.active&&data.active===window.other'); await p.run('save()');
    await p.go(HOME); await p.until(`studio.box('change').slots[0]&&studio.box('change').previous?.id==='${base}'`, 'the picture of the draft is back'); await control({steps_delay: .01}); await p.until(`${done}&&data.jobs[0].prompt==='a green teapot'`, 'the other one is done', 60000); await sleep(400); await p.click('#homeOn');
    assert.deepEqual(await p.run(`[previous?.id,${value}]`), [base, 'make it blue and round'], 'and stays the one to change');
    // Sent from the whole screen for the words, by keys: that screen goes.
    await p.phone(390, 844); await p.run('prompt.focus()'); await p.run(`prompt.select()`); await p.type('#prompt', long); await p.phone(390, 420); await p.run('prompt.focus()'); await p.until(shown('#writeWide'), 'with the keyboard open some of it is out of sight'); await p.click('#writeWide'); await p.until(shown('#wideBar')); await p.key('Enter', 13, 2); await p.phone(390, 844); await p.until(`!${shown('#wideBar')}&&${value}===''`, 'back on the page'); await p.until(done, 'drawn', 40000); await p.until(shown('#canvasPhoto'), 'and the picture is there');
    // The text of a finished picture, to be changed: the box comes, and what was in it can be had back.
    await p.run(`document.querySelector('#writeDetails').checked||document.querySelector('#writeDetails').click()`); await p.run(`document.querySelector('#newPicture')?.checkVisibility()&&document.querySelector('#newPicture').click()`); await p.run(`studio.make(true);document.querySelector('#writeDetails').checked||document.querySelector('#writeDetails').click()`); await p.run('prompt.focus()'); await p.type('#prompt', 'a stone bridge'); await p.until('!submit.disabled', 'it can be sent'); await p.run(`document.querySelector('#submit').click()`); await p.until(`${done}&&data.jobs[0].options.typed==='a stone bridge'`, 'written and drawn', 40000);
    await p.until(shown('#about')); await p.run(`document.querySelector('#canvasEdit').click()`); await p.run('prompt.focus()'); await p.type('#prompt', 'an unsent sentence'); await p.run('prompt.blur()'); await p.click('#backToLook'); await p.run('studio.info(true)'); await p.click('#infoWords'); await p.click('#wordsList>section:nth-child(2) .words-put');
    assert.deepEqual(await p.run(`[${shown('#info')},${shown('#prompt')},${value}===data.jobs[0].prompt,studio.home(),studio.box('change').text]`), [false, true, true, true, 'an unsent sentence'], 'the text of a new picture is in the box of home, and the unsent sentence is where it was'); await p.click('#homeOn'); assert.equal(await p.run(value), 'an unsent sentence');
  },
  // Small things that stood in the way of somebody.
  async mended() {
    const touch = (type, ...points) => p.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y], id) => ({x, y, id}))});
    const drag = async (from, to, end = true) => { await touch('touchStart', from); for (let i = 1; i <= 8; i++) await touch('touchMove', from.map((v, k) => v + (to[k] - v) * i / 8)); if (end) await touch('touchEnd'); };
    const middle = async s => p.run(`(r=>[r.left+r.width/2,r.top+r.height/2])(document.querySelector('${s}').getBoundingClientRect())`);
    const inside = selector => p.run(`[...document.querySelectorAll(${JSON.stringify(selector)})].filter(e=>e.checkVisibility()).filter(e=>{const r=e.getBoundingClientRect();return r.left<0||r.right>innerWidth||r.top<0||r.bottom>innerHeight}).map(e=>e.id||e.textContent)`);
    const long = '清晨的老街剛下過雨，石板路面映著兩側木造店家的暖黃燈光。一位穿深藍色風衣的女子撐著透明雨傘走在畫面右側。'.repeat(6);
    await p.phone(390, 844); await p.go(HOME); await p.run(`document.querySelector('#writeDetails').checked&&document.querySelector('#writeDetails').click()`); for (const words of ['a red fox', 'a green teapot', long]) await make(words);
    // A picture slides in, and the page goes to another one before it is all there: nothing of the first one stays.
    const [x, y] = await middle('#canvasFrame'); await drag([x - 60, y], [x + 90, y]); await p.until(`studio.current()===data.jobs[1].id`); await p.run('studio.show(data.jobs[0])');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#canvasFrame .slide')].filter(e=>e.dataset.of!==data.jobs[0].result.url).length`), 0);
    // The words beside the picture on a phone that is turned, and every button of the large picture on the screen.
    await p.phone(844, 390); await sleep(200); assert.equal(await p.run(`getComputedStyle(document.querySelector('.told p')).webkitLineClamp`), '6');
    for (const [width, height] of [[640, 360], [667, 375], [360, 640]]) { await p.phone(width, height); await sleep(100); await p.run(`document.querySelector('#canvasLarge').click()`); await p.until('imagePreview.open'); await sleep(200); assert.deepEqual(await inside('#previewDeeds>*'), [], `${width}x${height}`); await p.key('Escape', 27); await p.until('!imagePreview.open'); }
    // The seed and the number of pictures are there again after a pull. The end of a number closes its menu.
    await p.phone(390, 844); await p.run(`studio.make(true)`); await p.run(`document.querySelector('#exampleMenu').open=true`); await p.type('#candidateCount', '6'); await p.key('Enter', 13); assert.equal(await p.run(`document.querySelector('#exampleMenu').open`), false, 'the key at the end of a number');
    await p.run(`testSeed.value='42';testSeed.oninput();studio.show(data.jobs[0]);window.before=1`); await sleep(200); await drag([195, 90], [195, 300]); await p.until('studio.home()', 'one step back'); assert.equal(await p.run('window.before'), 1); await sleep(200); await drag([195, 90], [195, 300]); await p.until(`window.before===undefined&&typeof studio!=='undefined'&&data.jobs.length===3`, 'the page loads again'); await p.until(`quantity.value==='6'&&testSeed.value==='42'`, 'the same number and seed');
    // A finished answer about a picture is no place to pull.
    await p.run(`(e=>{e.hidden=false;window.before=1})(document.querySelector('#styleAnswer'))`); await sleep(150); const panel = await p.run(`(r=>[r.left+r.width/2,r.top+30])(document.querySelector('#styleAnswer').getBoundingClientRect())`); await drag(panel, [panel[0], panel[1] + 260], false); assert.equal(await p.run(`document.querySelector('#pullSign').hidden`), true); await touch('touchEnd'); await sleep(200); assert.equal(await p.run('window.before'), 1); await p.go(HOME);
    // While another picture is drawn, the buttons that take a picture away say nothing about the line.
    await p.run(`studio.show(data.jobs[0])`); await p.run('setButton()'); assert.deepEqual(await p.run(`['dropOne','dropAll'].map(id=>document.getElementById(id).title)`), ['', '']);
    // A tall picture in the window for the area is all there with every tool.
    await p.run(`studio.make(true)`); await p.run(`document.querySelector('#newPicture')?.checkVisibility()&&document.querySelector('#newPicture').click()`); await p.pick('#aspect', '9:16').catch(() => p.run(`(s=>{s.value='9:16';s.dispatchEvent(new Event('change',{bubbles:true}))})(document.querySelector('#aspect'))`)); await p.run(`quantity.value='1';quantity.oninput()`); await make('a tall tower'); await p.run(`document.querySelector('#canvasEdit').click()`); await p.run(`document.querySelector('#regionPanel').open=true`); await p.click('#drawOpen');
    await p.until(`document.querySelector('#drawDialog').open&&document.querySelector('#drawCanvas').width>0&&!document.querySelector('#drawApply').disabled`);
    for (const tool of ['#drawLoop', '#drawPaint', '#drawErase', '#drawFrame']) { await p.click(tool); await sleep(250); assert.ok(await p.run(`(([a,b])=>a.top>=b.top-1&&a.bottom<=b.bottom+1)(['#drawCanvas','#maskViewport'].map(s=>document.querySelector(s).getBoundingClientRect()))`), tool + ' leaves all of the picture in sight'); }
    await p.run(`document.querySelector('#drawDialog').close()`);
    // A narrow window with a mouse: the panel with everything about a picture goes back to the picture. A row with too much in it breaks.
    await p.size(780, 900); await p.go(HOME); await p.run(`studio.show(data.jobs[0]);studio.info(true)`); await p.run(`document.querySelector('#infoClose').click()`); await sleep(100); assert.equal(await p.run(shown('#about')), true, 'back at the picture');
    for (const width of [834, 1024, 1280]) {
      await p.size(width, 900); await p.go(HOME); await p.type('#prompt', long); await p.run(`document.querySelector('#promptBar').hidden=false;for(const b of document.querySelectorAll('#promptBar button'))b.hidden=false`); await sleep(150);
      assert.deepEqual(await p.run(`(()=>{const all=[...document.querySelectorAll('#form>.tools>*')].filter(e=>e.checkVisibility()).map(e=>[e.id||e.className,e.getBoundingClientRect(),e]),out=[];for(const [a,r,e] of all){if(e.matches('.opt')&&e.scrollWidth>e.clientWidth+2)out.push(a+' is cut');for(const [b,s] of all)if(a<b&&r.left<s.right-1&&s.left<r.right-1&&r.top<s.bottom-1&&s.top<r.bottom-1)out.push(a+' over '+b);}return out})()`), [], width + ' wide');
    }
  },
  // The area to change, with a finger: a ring round it, and the picture as large as somebody needs it.
  async loop() {
    const touch = (type, ...points) => p.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y], id) => ({x, y, id}))}), part = async () => Number((await p.run(text('#maskStats'))).match(/([\d.]+) ?%/)?.[1] ?? 0);
    const box = () => p.run(`(r=>[r.left,r.top,r.width,r.height])(document.querySelector('#drawCanvas').getBoundingClientRect())`), draw = async points => { await touch('touchStart', points[0]); for (const q of points.slice(1)) await touch('touchMove', q); await touch('touchEnd'); await sleep(120); }, pressed = id => p.run(`document.querySelector('${id}').getAttribute('aria-pressed')`);
    const large = async () => (await box())[2];
    await p.phone(390, 844); await p.go(HOME); await make('a harbour'); await p.click('#canvasEdit');
    for (const [width, height] of [[390, 844], [360, 640], [844, 390]]) {
      await p.phone(width, height); await sleep(150); await p.click('#drawOpen');
      await p.until(`document.querySelector('#drawDialog').open&&document.querySelector('#drawCanvas').width>0&&!document.querySelector('#drawApply').disabled`); await sleep(200); await tidy('the area on a phone');
      if (width === 390) assert.equal(await pressed('#drawLoop'), 'true', 'a finger goes round it'); await p.click('#drawLoop');
      let b = await box(); const at = (x, y) => [b[0] + b[2] * x, b[1] + b[3] * y], first = b[2];
      await p.click('#maskMore'); await p.run(`(e=>{if(!e.disabled)e.click()})(document.querySelector('#drawClear'))`); await p.click('#maskMore'); await sleep(100); assert.equal(await part(), 0);
      // Round it: what lies inside is chosen as well.
      await draw(Array.from({length: 25}, (_, i) => at(.5 + .15 * Math.cos(i * Math.PI / 12), .5 + .2 * Math.sin(i * Math.PI / 12)))); const ring = await part(); assert.ok(ring > 7 && ring < 13, `a ring of .15 and .2 is about 9.4 %, it is ${ring}`);
      // Two fingers enlarge it, and nothing is chosen with them. One press shows all of it.
      const c = at(.5, .5); await touch('touchStart', [c[0] - 30, c[1]], [c[0] + 30, c[1]]); for (let i = 1; i <= 6; i++) await touch('touchMove', [c[0] - 30 - i * 12, c[1]], [c[0] + 30 + i * 12, c[1]]); await touch('touchEnd'); await sleep(150); assert.ok(await large() > first * 1.6, 'larger'); assert.equal(await part(), ring);
      await tidy('the area enlarged'); await p.click('#maskWhole'); await sleep(150); assert.ok(Math.abs(await large() - first) < 2, 'all of it'); await p.click('#maskNear'); await sleep(200); assert.ok(await large() > first * 1.3, 'the chosen part'); await p.click('#maskWhole'); await sleep(150);
      // The eraser, back, and a frame.
      b = await box(); await p.click('#drawErase'); await draw([at(.45, .5), at(.5, .5), at(.55, .5)]); const less = await part(); assert.ok(less < ring, 'a part of it is gone'); await p.click('#maskUndo'); await sleep(100); assert.equal(await part(), ring); b = await box();
      await p.click('#drawFrame'); await draw([at(.1, .1), at(.15, .2), at(.3, .3)]); assert.ok(Math.abs(await part() - ring - 4) < 1.2, `a frame of .2 and .2 more than ${ring}, it is ${await part()}`);
      await p.click('#drawMove'); const was = await part(); await draw([at(.5, .5), at(.4, .4)]); assert.equal(await part(), was, 'moving chooses nothing');
      await p.click('#drawApply'); await p.until(`!document.querySelector('#drawDialog').open&&!!regionFile`); await tidy('the area is chosen');
    }
  },
  async thumb() {
    await p.touch(true); await p.size(390, 844);
    const tap = async selector => {
      const at = await p.run(`(async()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'nearest',inline:'nearest'});await new Promise(f=>requestAnimationFrame(f));const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;const hit=document.elementFromPoint(x,y);return e.contains(hit)?[x,y]:(e.checkVisibility()?'':'hidden, ')+'under '+(hit?.id||hit?.className||hit?.tagName)+' at '+[x,y].map(Math.round)})()`);
      assert.ok(Array.isArray(at), selector + ' can be reached, it is ' + at);
      await Promise.all([p.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x: at[0], y: at[1]}]}), p.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []})]); await sleep(150); // At once, or it is a long press on a busy computer.
    };
    const tile = async n => { if (await p.run(shown('#backToLook'))) await tap('#backToLook'); await tap(`#reel .tile-slot:nth-child(${n + 1}) .tile`); }, now = `[data.jobs.length,data.jobs.findIndex(j=>j.id===studio.current()),data.jobs.findIndex(j=>j.id===previous?.id),${text('#baseNote')},${text('#basePinText')}]`;
    const clear = async (where, keyboard) => {
      for (const [width, height] of [[390, 844], [360, 740]]) for (const open of keyboard ? [false, true] : [false]) {
        await p.size(width, open ? height - 336 : height); if (open) await p.run(`prompt.focus()`); await sleep(100);
        if (!open) await tidy(where + ', ' + width);
        assert.deepEqual(await p.run(`(()=>{const out=[],all=[...document.querySelectorAll('#pick1,#baseBox button')].filter(e=>e.checkVisibility());
          if(document.documentElement.scrollWidth>innerWidth)out.push('the page scrolls sideways');
          for(const e of all){const r=e.getBoundingClientRect(),y=r.top+r.height/2;if(r.height<40)out.push(e.id+' is '+r.height+' high');if(![r.left+4,r.left+r.width/2,r.right-4].every(x=>e.contains(document.elementFromPoint(x,y))))out.push(e.id+' is covered');}
          for(const e of document.querySelectorAll('#pick1 span,#baseNote,#basePinText,#baseUse'))if(e.checkVisibility()&&parseFloat(getComputedStyle(e).fontSize)<14)out.push((e.id||'the name of the picture')+' is too small');
          if(parseFloat(getComputedStyle(prompt).fontSize)<16)out.push('the box zooms the page');return out})()`), [], `${where}, ${width}${open ? ' with the keyboard' : ''}`);
      }
      await p.run('prompt.blur()'); await p.size(390, 844); await sleep(60);
    };
    for (const words of ['a red fox', 'a green teapot']) await make(words);
    const write = async () => { await tap('#canvasEdit'); if (!await p.run(shown('#basePin'))) await tap('#addImage'); };
    await write(); await p.until(shown('#basePin'));
    await tile(1); assert.deepEqual(await p.run(now), [2, 1, 1, '', '固定底圖'], 'the picture that is tapped is shown, and is the one that is changed'); assert.equal(await p.run(`${shown('#about')}&&!${shown('#basePin')}`), true, 'looked at, with what it was asked for'); await write(); assert.deepEqual(await p.run(now), [2, 1, 1, '', '固定底圖']); await clear('follows', true);
    await tile(1); assert.deepEqual(await p.run(now), [2, 1, 1, '', '固定底圖'], 'a second tap throws nothing away');
    await tap('#moreOpen'); await tap('#historyToggle'); await p.until(`document.querySelectorAll('#jobs .job').length===2`); await tap('#jobs .job:nth-child(1) .preview'); await p.until(`document.querySelector('#imagePreview').open`); assert.deepEqual(await p.run(now), [2, 1, 1, '', '固定底圖'], 'only looked at in the library'); await tap('#previewEdit'); assert.deepEqual(await p.run(now), [2, 0, 0, '', '固定底圖'], 'taken from there, and it is the one on the screen'); await tile(1);
    await write(); await tap('#basePin'); await sleep(350); await tile(0); assert.deepEqual(await p.run(now), [2, 0, 1, '和畫面的圖不同', '已固定'], 'kept'); await p.run('studio.make(true)'); await clear('kept', true);
    await tap('#baseUse'); assert.deepEqual(await p.run(now), [2, 0, 0, '', '已固定'], 'taken once');
    await tap('#basePin'); await tile(1); assert.deepEqual(await p.run(now), [2, 1, 1, '', '固定底圖'], 'let go');
    await write(); await p.pick('#size', '1:1'); await tile(0); assert.deepEqual(await p.run(now), [2, 0, 1, '要延伸，先不換', '固定底圖']); await p.run('studio.make(true)'); await clear('a wider format');
    await p.pick('#size', ''); await tap('#addImage'); await tap('#baseUse'); await p.file('#file1', [path.join(folder, 'base.png')]); await p.until(`slots[0]?.label==='base.png'`); await tile(1);
    assert.deepEqual(await p.run(now), [2, 1, -1, '和畫面的圖不同', '固定底圖'], 'a file of one\'s own'); await p.run('studio.make(true)'); await clear('a file of one\'s own');
  },
  // On a phone the keyboard covers half of the page. So it only comes when somebody taps a field.
  async keyboard() {
    const hand = fingersOf(p);
    const field = `(e=>!!e?.matches('textarea,input:not([type=button],[type=checkbox],[type=color],[type=file],[type=radio],[type=range],[type=submit])')&&e.id)(document.activeElement)`;
    const away = async what => { await sleep(120); assert.equal(await p.run(field), false, 'no keyboard: ' + what); };
    await make('a red fox'); await make('a stone bridge');
    for (const [w, h] of [[390, 844], [844, 390]]) {
      await p.phone(w, h); await p.go(HOME); await p.until(shown('#form'), 'the page to write on'); await away('the first screen');
      await p.click('#homeAll'); await p.until(shown('#newPicture')); await away('all pictures'); await p.click('#newPicture'); await p.until('studio.home()'); await away('a new picture'); await tidy(`to write on ${w}x${h}`);
      if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `keyboard-${w}.png`));
      await p.click('#setOpen'); await p.until(shown('#setBox')); await away('the settings'); await hand.press([20, 24]); await p.until(`!${shown('#setBox')}`);
      // A tap brings it. It stays while the words are wiped, and what is typed next goes into the box.
      await p.click('#prompt'); assert.equal(await p.run(field), 'prompt', 'a tap on the box'); await p.type('#prompt', 'a yellow bus'); await p.click('#promptClear'); assert.deepEqual(await p.run(`[${field},prompt.value]`), ['prompt', ''], 'it stays while somebody writes');
      await p.run(`document.activeElement.blur()`); await p.click('#backToLook'); await away('back to the picture');
      await p.run(`studio.show(data.jobs[0])`); await p.until(shown('#canvasEdit')); await p.click('#canvasEdit'); await p.until(shown('#modeNew')); await away('to change a picture');
      await p.click('#modeNew'); await away('a new one instead'); await p.click('#modeEdit'); await away('and back');
      await p.run(`replacePrompt(${JSON.stringify('a long sentence about a harbour '.repeat(30))},'',null)`); await p.until(shown('#writeWide')); await p.click('#writeWide'); await p.until(shown('#wideBar')); await away('the whole screen for the words');
      await p.click('#wideClear'); await away('wiped without writing'); await p.click('#wideDone'); await p.click('#backToLook');
      await p.click('#moreOpen'); await p.click('#historyToggle'); await p.until(shown('#history')); assert.equal(await p.run('document.activeElement.id'), 'historyClose'); await away('the library'); await p.click('#historyClose');
      await p.run(`document.querySelector('#talkOpen').click()`); await p.until(shown('.talk-hello')); assert.equal(await p.run('document.activeElement.id'), 'talkClose'); await away('the conversation');
      await p.click('#talkText'); assert.equal(await p.run(field), 'talkText'); await p.click('#talkClose');
      await p.run(`document.querySelector('#styleOpen').click()`); await p.until(`document.querySelector('#styleDialog').open`); await away('the styles'); await p.click('#styleClose');
      await p.run(`document.querySelector('#trainOpen').click()`); await p.until(shown('#trainName')); await away('a new training'); await p.click('#trainClose');
    }
    // With a mouse the cursor waits in the box, as before.
    await p.touch(false); await p.size(1366, 768); await pictures(); await p.click('#newPicture'); assert.equal(await p.run(field), 'prompt');
    await p.click('#talkOpen'); await p.until(shown('.talk-hello')); assert.equal(await p.run(field), 'talkText');
  },
  async region() {
    await guess();
    await p.file('#file1', [path.join(folder, 'base.png')]);
    await p.until(shown('#thumb1'));
    await p.click('#regionPanel summary');
    await tidy('region menu');
    await p.click('#drawOpen');
    await p.until(`document.querySelector('#drawDialog').open&&document.querySelector('#drawCanvas').width>0&&!document.querySelector('#drawPaint').disabled`);
    await sleep(300);
    await tidy('selection');
    const box = await p.run(`(()=>{const r=document.querySelector('#drawCanvas').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()`);
    const spot = (x, y) => [box[0] + box[2] * x, box[1] + box[3] * y];
    await p.pick('#drawSize', '200'); await p.run(`document.querySelector('#drawSize').dispatchEvent(new Event('input'))`);
    await p.drag(spot(.45, .4), spot(.55, .6));
    await p.until(`/可修改/.test(${text('#maskStats')})`);
    await p.click('#drawApply');
    await p.until(`!document.querySelector('#drawDialog').open`);
    await p.until(shown('#canvasVeil'), 'the selection is drawn over the picture');
    await tidy('selection applied');
    await make('Change the middle to a red ball');
    assert.deepEqual(await p.run(`[!!data.jobs[0].options.region_mask,data.jobs[0].options.region_exact]`), [true, false]);
    await tidy('region result');
    // That change is done, so the next sentence is about the whole picture. The same place is one press away, also when the message is gone.
    assert.deepEqual(await p.run('[!!regionFile,previous?.id===data.jobs[0].id]'), [false, true], 'the circle was used'); assert.match(await p.run(text('#toastText')), /圈的地方改好了/);
    await p.click('#undoArchive'); await p.until('!!regionFile', 'the same place again'); await p.click('#regionPanel summary'); await p.click('#regionClear'); assert.equal(await p.run('!!regionFile'), false); await p.key('Escape', 27);
    await p.click('#regionPanel summary'); await p.until(shown('#regionAgain')); await tidy('the last circle'); await p.click('#regionAgain'); assert.deepEqual(await p.run('[!!regionFile,previous?.id===data.jobs[0].id]'), [true, true], 'on the new version');
    await p.click('#regionPanel summary'); await p.click('#regionReach'); await p.key('Escape', 27); assert.equal(await p.run(`document.querySelector('#regionPanel').open`), false);
    // A look goes onto the selection too, and says that only this part is drawn again.
    await p.click('#artMenu summary'); await p.click('.look:has([value="s:ink"])'); await p.until(`!document.querySelector('#artMenu').open`);
    await p.click('#artMenu summary'); await p.until(`/只重畫選區/.test(${text('#artNote')})`); await tidy('a look for the selection'); await p.click('#artMenu .sheet-back');
    await make('Change the middle to a blue ball');
    assert.deepEqual(await p.run(`[!!data.jobs[0].options.region_mask,data.jobs[0].options.region_exact,data.jobs[0].options.style.name]`), [true, true, '水墨畫']);
    assert.equal(await p.run('art.key'), 's:ink', 'the look stays for the next part');
    await p.until(`!regionFile&&art.key==='s:ink'&&/水墨畫/.test(${text('#artMenu summary')})`, 'the next part is drawn in the same style');
    await guessed(2);
  },
  async pose() {
    await p.file('#file1', [path.join(folder, 'base.png')]);
    await p.until(shown('#thumb1'));
    await p.click('#regionPanel summary');
    await p.until(shown('#posePick')); assert.equal(await p.run(`document.querySelector('#poseBox .tip').checkVisibility()`), true); await tidy('pose menu');
    // The photo gives the part and the words. Nothing is drawn until the user has seen them.
    await p.file('#poseFile', [path.join(folder, 'photo.png')]);
    await p.until(`document.querySelector('#prompt').value.startsWith('讓他改成這個姿勢：')`, 'the words arrive');
    assert.deepEqual(await p.run(`[data.jobs.length,!!regionFile,!!regionFile.pose,willWrite()]`), [0, true, true, false]);
    await p.until(shown('#canvasVeil'), 'the part is drawn over the picture');
    await tidy('pose ready');
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'pose.png'));
    assert.deepEqual(await p.run(`[document.querySelector('#regionPanel').open,document.querySelector('#maskAdvice').hidden]`), [false, true]);
    // A pose takes longer, so its times are kept apart from those of the same change without one.
    const [posed, plain] = await p.run(`(()=>{const f=regionFile,a=[measuredSeconds(),kindOf(plannedJob())];regionFile=new File([],'m.png');const b=[measuredSeconds(),kindOf(plannedJob())];regionFile=f;return [a,b]})()`);
    assert.ok(posed[0] > plain[0] * 1.8, `${posed[0]} ${plain[0]}`); assert.notEqual(posed[1], plain[1]);
    await p.click('#submit');
    await p.until(`data.jobs[0]?.status==='done'`, 'the job ends');
    assert.deepEqual(await p.run(`[!!data.jobs[0].options.pose,!!data.jobs[0].options.region_mask]`), [true, true]);
    assert.equal(await p.run(`kindOf(data.jobs[0])`), posed[1], 'the finished job is of the kind that was planned');
    await tidy('pose result');
    await p.run(`workflowInspector.show(data.jobs[0])`); await p.until(shown('#graphFields'), 'the workflow with a pose can be read');
    assert.match(await p.run(text('#graphFields')), /姿勢控制control\.safetensors · 強度 0\.7/);
  },
  async pair() {
    await guess();
    const small = [path.join(folder, 'small.png')];
    const select = async () => {
      await p.click('#regionPanel summary');
      await p.click('#drawOpen');
      await p.until(`document.querySelector('#drawDialog').open&&document.querySelector('#drawCanvas').width===800&&!document.querySelector('#drawPaint').disabled`);
      await sleep(300);
      const box = await p.run(`(()=>{const r=document.querySelector('#drawCanvas').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()`);
      await p.drag([box[0] + box[2] * .4, box[1] + box[3] * .4], [box[0] + box[2] * .6, box[1] + box[3] * .6]);
      await p.until(`/自動羽化/.test(${text('#maskStats')})`);
      await p.click('#drawApply');
      await p.until(`!document.querySelector('#drawDialog').open`);
    };
    const both = `data.jobs[0].options.region_mask&&data.jobs[0].reference2_url?1:0`;
    await p.file('#file1', small);
    await p.until(shown('#thumb1'));
    await p.file('#file2', small);
    await p.until(shown('#thumb2'));
    await tidy('two pictures');
    await select(); // the second picture came first
    await p.until(`${shown('#circleOpen')}&&/改選區/.test(${text('#circleOpen')})&&!document.querySelector('#canvasMask').hidden`, 'the selection can be opened again');
    await p.type('#prompt', 'Paint the middle red');
    for (const [value, words] of [['person', /人物.*五官.*髮型/], ['art', /畫法/]]) {
      await p.pick('.v154-roles select', value);
      assert.match(await p.run(text('.v154-role-preview pre')), words);
    }
    await tidy('selection with two pictures');
    await make('Paint the middle red');
    assert.equal(await p.run(both), 1);
    assert.match(await p.run('data.jobs[0].prompt'), /只借 pic2 的畫法/);
    await p.click('#rm1');
    if (await p.run(shown('#rm2'))) await p.click('#rm2');
    await p.file('#file1', small);
    await p.until(shown('#thumb1'));
    await select(); // the selection came first
    await p.file('#file2', small);
    await p.until(shown('#thumb2'));
    assert.equal(await p.run(`!!regionFile&&!document.querySelector('#canvasMask').hidden`), true, 'the selection stays');
    await make('Paint the middle blue');
    assert.equal(await p.run(both), 1);
    await guessed(1);
  },
  async writing() {
    const more = '碗緣有一圈細細的藍色花紋，湯面浮著幾點金黃色的油光，後方木桌上放著一雙深色筷子和一個小陶杯。';
    const drawn = await p.run('data.jobs.length');
    const wait = words => p.until(`document.querySelector('#prompt').value.endsWith(${JSON.stringify(words)})&&!document.querySelector('#writePreview').disabled`);
    await p.type('#prompt', '一碗拉麵');
    assert.equal(await p.run(text('#writePreview')), '先看補寫');
    await tidy('short prompt');
    await p.click('#writePreview');
    await p.until(`/^一碗拉麵，置於畫面中央/.test(document.querySelector('#prompt').value)&&!document.querySelector('#writePreview').disabled`);
    const first = await p.run(`document.querySelector('#prompt').value`);
    assert.equal(await p.run(text('#writePreview')), '再補一輪');
    await tidy('written prompt');
    await control({writer: more});
    await p.pick('#writeLength', 'rich');
    await p.click('#writePreview');
    await wait(more);
    assert.equal(await p.run(`document.querySelector('#prompt').value`), first + more);
    assert.equal(await p.run('data.jobs.length'), drawn, 'nothing was drawn');
    await p.click('#submit');
    await p.until(finished(1));
    assert.deepEqual(await p.run('[data.jobs[0].prompt,!!data.jobs[0].options.expanded]'), [first + more, false], 'no second writer');
    // A new long prompt is written out again, because the switch is still on.
    const long = '一位年輕的陶藝師坐在明亮的工作室裡，雙手扶著轉盤上的白色陶碗，身穿深藍色圍裙。';
    const whole = '一間明亮的工作室裡，一位年輕的陶藝師坐在轉盤前，雙手扶著白色陶碗，深藍色圍裙沾著幾點陶土，身後的木架擺滿杯子與花瓶，午後的光從庭院斜照進來，在桌面拉出柔和的影子。';
    await control({writer: whole});
    await p.type('#prompt', long);
    if (!await p.run(shown('#writeDetails'))) await p.click('#writeMenu>summary');
    assert.equal(await p.run(shown('#writeDetails')), true);
    assert.equal(await p.run(`document.querySelector('#writeDetails').checked`), true);
    await p.click('#submit');
    await p.until(finished(2));
    assert.deepEqual(await p.run('[data.jobs[0].prompt,data.jobs[0].options.typed]'), [whole, long], 'written anew: the words of the person are not drawn');
    await control({writer: more});
    assert.deepEqual(await p.run(`[keepWords.checked,'own_words' in withLength({}),(keepWords.click(),withLength({}).own_words),(keepWords.click(),keepWords.checked)]`), [false, false, true, false], 'unless the switch is on');
    assert.equal(await p.run('data.jobs[0].options.detail'), 'rich');
    // A pause in the typing is enough: the details are there before the picture is asked for, and nothing in the box changes.
    const asked = async () => (await (await control({})).json()).asked.length, note = text('#shortTextNote');
    await p.type('#prompt', '一座海邊的燈塔');
    assert.match(await p.run(note), /約多 12 秒/);
    await p.until(`${note}==='已經先寫好了'`, 'the details are written ahead'); await p.until(`/寫好了/.test(${text('#wayBox')})`, 'the line knows it too');
    assert.equal(await p.run(`document.querySelector('#prompt').value`), '一座海邊的燈塔');
    await tidy('written ahead');
    // The words belong to one shape and one length. Another choice has them written again, without a key press.
    const ready = await asked(); await p.pick('#aspect', '1:1'); assert.match(await p.run(note), /約多 12 秒/);
    await p.until(`${note}==='已經先寫好了'`, 'another shape'); assert.ok(await asked() > ready);
    const count = await asked();
    await p.click('#submit'); await p.until(finished(3));
    assert.deepEqual([await p.run('data.jobs[0].prompt'), await asked()], [more, count], 'the picture takes what was written');
    // Other words need other details, and the switch turns all of it off.
    await p.type('#prompt', '一座山上的燈塔');
    await p.until(`${note}==='已經先寫好了'`);
    await p.type('#prompt', '一座山上的小屋');
    assert.match(await p.run(note), /約多/);
    await p.run(`document.querySelector('#aheadCheck').click()`);
    const before = await asked(); await sleep(1600);
    assert.equal(await asked(), before, 'nothing is written ahead any more');
    assert.equal(await p.run(`document.querySelector('#keepWarm').value`), '300', 'the models stay for the next picture');
    // An edit is sent as it was typed. A new picture and an edit each keep their own choice, also after the page was loaded again.
    const on = `document.querySelector('#writeDetails').checked`, sent = '[data.jobs[0].prompt,!!data.jobs[0].options.expanded]';
    await p.click('#modeEdit'); await p.type('#prompt', '天空改成橘色');
    assert.deepEqual(await p.run(`[${on},${note},${shown('#writeLength')}]`), [false, '照原句改', false]); await tidy('an edit in plain words');
    await p.click('#submit'); await p.until(finished(4)); assert.deepEqual(await p.run(sent), ['天空改成橘色', false], 'nobody else writes in it');
    await p.type('#prompt', '加上一艘小船'); await p.click('#writeDetails'); assert.deepEqual(await p.run(`[${on},${shown('#writeLength')}]`), [true, true]);
    await p.click('#submit'); await p.until(finished(5)); assert.equal((await p.run(sent))[1], true, 'with the switch it is written first');
    await p.go(HOME); await p.click('#homeOn'); await p.type('#prompt', '海面平靜'); assert.equal(await p.run(on), true, 'the choice stays'); await p.click('#writeDetails'); assert.equal(await p.run(on), false);
    await p.click('#rm1'); await p.type('#prompt', '一座山'); assert.equal(await p.run(on), true, 'and a new picture has its own');
    // An edit that was written first is brought back as it was made. The next picture is an edit as ever.
    await p.run('restore(data.jobs[0])'); await p.until(`document.querySelector('#prompt').value==='加上一艘小船'&&!!slots[0]`); assert.equal(await p.run(on), true);
    await p.click('#rm1'); await p.run('studio.show(data.jobs[2])'); await p.click('#modeEdit'); await p.type('#prompt', '天空改成紫色'); assert.equal(await p.run(on), false);

    // What was written can be written once more, with what should be different.
    const first_go = '清晨的工作室裡，一位年輕的陶藝師坐在轉盤前，雙手扶著白色陶碗，深藍色圍裙沾著幾點陶土，身後的木架擺滿杯子與花瓶，光從庭院斜照進來。';
    const night = '夜色下的工作室裡，一位年輕的陶藝師坐在轉盤前，雙手扶著白色陶碗，窗外是深藍色的天空，桌上一盞黃色的燈照亮陶土和圍裙，牆上是長長的影子。';
    await p.click('#rm1'); await p.phone(412, 836); await p.type('#prompt', '一位陶藝師'); await control({writer: first_go});
    await p.until(`!document.querySelector('#writePreview').disabled`, 'it can be written'); await p.run(`document.querySelector('#writePreview').click()`);
    await p.until(`prompt.value===${JSON.stringify(first_go)}`, 'the text is in the box');
    await p.until(shown('#addsOpen'), 'the line offers it'); await p.click('#addsOpen'); await p.until(shown('#addsHint'), 'a place to say it');
    await control({writer: night}); await p.type('#addsHint', '改成夜景');
    await p.phone(412, 470); await sleep(200);
    assert.deepEqual(await p.run(`[${shown('#addsHint')},${shown('#addsRewrite')}]`), [true, true], 'both stay in sight above the keyboard');
    await control({steps_delay: .25}); await p.click('#addsRewrite');
    await p.until(`${text('#addsTitle')}==='正在寫…'`, 'it says that it writes'); await p.until(`/補寫/.test(document.querySelector('#isle').textContent)`, 'and so does the island'); assert.deepEqual(await p.run(`[document.querySelector('#addsGo').disabled,document.querySelector('#addsRewrite').disabled,[...document.querySelectorAll('#isle *')].filter(e=>e.checkVisibility({visibilityProperty:true,opacityProperty:true})&&[...e.childNodes].some(n=>n.nodeType===3&&/讀圖/.test(n.data))).map(e=>e.id+'.'+e.className+' '+e.textContent).join()]`), [true, true, ''], 'nothing can be pressed that would do nothing, and the island says what is done');
    await p.until(`prompt.value===${JSON.stringify(night)}`, 'written again'); await control({steps_delay: .01});
    assert.deepEqual(await p.run(`[document.querySelector('#addsHint').value,${text('#addsText')}]`), ['', night], 'the new words can be read at once');
    // His own sentence stays one press away: after a change by hand, and after a reload.
    await p.click('#addsDialog .image-preview-close'); await p.phone(412, 836); await p.run(`prompt.focus();prompt.setSelectionRange(prompt.value.length,prompt.value.length)`); await p.send('Input.insertText', {text: '靜靜的。'}); assert.equal(await p.run(shown('#promptBack')), true, 'after a change by hand');
    await sleep(400); await p.go(HOME); await p.until(`prompt.value.endsWith('靜靜的。')`); assert.equal(await p.run(shown('#promptBack')), true, 'after a reload'); await p.click('#promptBack'); assert.equal(await p.run('prompt.value'), '一位陶藝師');
  },
  async batch() {
    await p.click('#setOpen');
    await tidy('how it is drawn');
    await p.click('#countMenu [data-count="4"]');
    assert.deepEqual(await p.run(`[${shown('#submit')},/4 張/.test(${text('#setOpen')})]`), [true, true], 'the line says what is chosen, and the button to start stays in sight');
    await p.type('#candidateCount', '3');
    await p.key('Enter', 13);
    assert.match(await p.run(text('#setOpen')), /3 張/, 'any other number can be typed');
    assert.equal(await p.run(`data.jobs.length`), 0, 'Enter in the menu sends nothing');
    await control({steps_delay: .02});
    await send('three little boats');
    await p.until(`/^\\d\\/3$/.test(${text('#isleOf')})&&${shown('#isleOf')}`, 'the batch is announced'); assert.equal(await p.run(shown('#candidateNote')), false, 'once is enough');
    await tidy('batch running');
    // Something else may join the line meanwhile. It is no candidate.
    assert.equal(await p.run(`fetch('/api/jobs',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({prompt:'a green teapot',preset:'draft'})}).then(r=>r.status)`), 202);
    await p.until(finished(4), 'three pictures and the other one');
    await p.until(shown('.batch-strip'));
    await tidy('batch done');
    await p.click('text=挑選');
    await p.until(`document.querySelectorAll('.batch-dialog[open] .batch-card').length===3`);
    await tidy('batch sheet'); await phones('batch sheet');
    assert.equal(await p.run(`[...document.querySelectorAll('.batch-card img')].filter(i=>i.src.includes(data.jobs.find(j=>/teapot/.test(j.prompt)).id)).length`), 0, 'the other picture is not on the sheet');
    await p.click('.batch-card[aria-current] .star');
    await p.until(`/不含收藏/.test(document.querySelector('.batch-actions').textContent)`);
    await p.click('.batch-actions [data-batch-focus=all]');
    await tidy('batch with a favourite');
    await p.click('.batch-actions [data-batch-focus=trash]');
    await p.until(`document.querySelectorAll('.batch-card').length===1&&!archiving`, 'all but the favourite go');
    await p.click('#undoArchive');
    await p.until(`document.querySelectorAll('.batch-card').length===3&&!archiving`);
    await p.key('Escape', 27);
    await p.click('.batch-strip .icon');
    await p.until(`!${shown('.batch-strip')}`);
    await control({steps_delay: .15});
    await p.run(`document.querySelector('#candidateCount').value='4';document.querySelector('#candidateCount').dispatchEvent(new Event('input'))`);
    await send('four little boats');
    await p.until(`/4$/.test(${text('#isleOf')})`); await isle.open();
    await p.click('#isleFoot [data-act=rest]');
    await p.until(`!data.active&&!data.batch`, 'the rest is dropped'); await p.until(`${text('#isleBig')}==='畫好了'&&${shown('#isleFoot [data-act=show]')}`, 'the open page goes on to the picture'); await isle.shut();
    assert.equal(await p.run(`data.jobs.filter(j=>/four/.test(j.prompt)).length<4`), true);
    // Every new picture gets words of its own, as long as somebody wants that. An edit has one text for all.
    await control({steps_delay: .01, writer: 'Scene number <number>: a small boat lies on a calm lake, reeds stand in front, and soft light comes from the left side over grey water.'});
    const wordsOf = name => p.run(`new Set(data.jobs.filter(j=>j.options.typed===${JSON.stringify(name)}).map(j=>j.prompt)).size`), two = `quantity.value='2';quantity.oninput()`;
    await p.phone(390, 844); await p.run(two); await p.type('#prompt', 'five boats'); await p.click('#exampleMenu summary');
    assert.deepEqual(await p.run(`[document.querySelector('#varyRow').checkVisibility(),document.querySelector('#varyWords').checked]`), [true, true]); await p.run(`document.querySelector('#varyRow').scrollIntoView({block:'center'})`); await tidy('words for every picture, on a phone'); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'vary-phone.png'));
    await p.key('Escape', 27); await p.touch(false); await p.size(1366, 768); await p.click('#setOpen'); await tidy('words for every picture'); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'vary-desk.png')); await p.key('Escape', 27); assert.match(await p.run(text('#candidateState')), /每張補寫不同內容/);
    await p.click('#submit'); await p.until(`data.last_batch&&!data.active&&data.jobs.filter(j=>j.options.typed==='five boats'&&j.status==='done').length===2`); assert.equal(await wordsOf('five boats'), 2);
    await p.run(two); await p.type('#prompt', 'six boats'); await p.click('#setOpen'); // The whole batch has one time, and the line in the settings says the same. One text for both takes less than one for each.
    const whole = `(()=>{const sum=document.querySelector('#wayBox .sum .w')?.textContent;return !!sum&&document.querySelector('#candidateState').textContent.startsWith('整批'+sum+'。')&&preset.title.includes(sum)})()`;
    await p.until(whole, 'the time of a batch'); const each = await p.run('taskSteps.expected()');
    await p.click('#varyWords'); await p.key('Escape', 27); assert.match(await p.run(text('#candidateState')), /種子不同/); await p.until(`${whole}&&taskSteps.expected()<${each}`, 'one text less');
    await p.click('#submit'); await p.until(`!data.active&&data.jobs.filter(j=>j.options.typed==='six boats'&&j.status==='done').length===2`); assert.equal(await wordsOf('six boats'), 1, 'one text for both');
    const expected = await p.run(`(()=>{const pace=paceOf(plannedJob()),known=data.jobs.filter(j=>/^(five|six) boats/.test(j.options.typed||'')).map(j=>j.result.timing.words||'new').sort().join();return [known,pace.first>0];})()`); assert.deepEqual(expected, ['new,new,new,same', true], 'what is known of them');
    // The words of a job may have been written while it stood in line. Then it counts down from less.
    assert.equal(await p.run(`(()=>{const now=Date.now(),job=data.jobs.find(j=>j.options.typed==='five boats'),left=words=>{countdown=startedAt=null;samplingEstimate({...job,id:'in line',status:'running',stage:'檢查顯卡與工作佇列',step:0,total:0,words,created:new Date(now).toISOString()},now);return countdown.left;},pace=paceOf(job);const all=[left('ready'),left()];countdown=startedAt=null;return pace.draw.ready<pace.total&&all[0]===Math.max(pace.sample+pace.tail,pace.draw.ready)&&all[1]===pace.total;})()`), true, 'the time of a job whose words are ready'); // Never less than the drawing itself: here all of it takes tenths of a second.
    await p.go(HOME); await p.run(two); await p.type('#prompt', 'seven boats'); await p.click('#setOpen'); assert.equal(await p.run(`document.querySelector('#varyWords').checked`), false, 'the choice stays');
    await p.run(`document.querySelector('#writeDetails').click()`); assert.equal(await p.run(`document.querySelector('#varyRow').hidden`), true, 'nothing is written, so there is nothing to choose');
    // The second of four fails. Its reason is told at once, the others are drawn, and the words come back only at the end.
    await p.run(`quantity.value='4';quantity.oninput()`); await control({steps_delay: .1, trip: 2}); await send('eight little boats');
    await p.until(`data.batch?.failed===1`, 'one of them failed', 20000);
    assert.equal(await p.run('prompt.value'), ''); await isle.open(); await p.until(`/沒畫成：eight little boats.*顯存不足.*其餘的接著畫/.test(${text('#isleNeeds')})`, 'its reason, while the others are drawn'); assert.equal(await p.run(`!!data.active`), true); await tidy('one of a batch failed'); await isle.shut();
    await p.until(`!data.active&&!data.batch&&data.last_batch?.failed===1`, 'the others are drawn', 20000);
    assert.deepEqual(await p.run(`[studio.box('new').text,quantity.value]`), ['eight little boats', '4']); await p.until(`${isle.says}==='沒有畫完'`, 'the island tells the end'); await isle.open();
    assert.match(await p.run(text('#isleSub')), /畫好 3 張，共 4 張.*顯存不足/); assert.equal(await p.run(text('#isleFoot .main')), '帶回設定，準備剩下 1 張'); assert.equal(await p.run(text('#isleNeeds')), '', 'it is told once'); await tidy('the end of that batch'); await isle.press('seen');
    assert.deepEqual(await p.run(`data.jobs.filter(j=>/^eight/.test(j.prompt)).map(j=>j.status)`), ['done', 'done', 'failed', 'done']);
    // The same when the next one of the line begins at once. That one is no batch, so the news of this one stays.
    await control({trip: 1}); await send('nine little boats'); await p.until(`data.batch?.failed===1`, 'the first one failed', 20000); await p.type('#prompt', 'a blue teapot'); await p.run(`quantity.value='1';quantity.oninput()`); await p.click('#submit'); await p.until(`data.line.length===1&&prompt.value===''`, 'it waits');
    await p.until(`!data.active&&!data.batch&&data.jobs[0].status==='done'&&/teapot/.test(data.jobs[0].prompt)`, 'all are drawn', 30000);
    assert.deepEqual(await p.run(`[studio.box('new').text,quantity.value,data.last_batch?.failed]`), ['nine little boats', '1', 1], 'the words come back, and the settings that were changed meanwhile stay');
    await control({trip: 0, steps_delay: 0});
    // The words of a change: the first picture has the sentence as it is, the second one says the same in other words.
    await p.run(`(()=>{for(const id of ['#writeDetails','#varyWords']){const box=document.querySelector(id);if(!box.checked)box.click();}asPrevious(data.jobs.find(j=>j.options.typed==='five boats'))})()`); await p.until('!!slots[0]'); await p.run(two); await p.type('#prompt', 'make it night');
    for (const [name, small] of [['desk', false], ['phone', true]]) { if (small) await p.phone(390, 844); else { await p.touch(false); await p.size(1366, 768); } await p.click('#setOpen'); await p.until(`document.querySelector('#varyRow').checkVisibility()`); assert.match(await p.run(text('#varyRow')), /每張換個說法/); await p.run(`document.querySelector('#varyRow').scrollIntoView({block:'center'})`); await tidy('other words for a change, ' + name); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'reword-' + name + '.png')); await p.key('Escape', 27); }
    await p.touch(false); await p.size(1366, 768); const nights = `data.jobs.filter(j=>j.options.previous&&j.status==='done')`, count = await p.run(nights + '.length');
    await p.click('#submit'); await p.until(`!data.active&&!data.batch&&${nights}.length===${count}+2`); const said = await p.run(nights + `.slice(0,2).map(j=>j.prompt)`); assert.equal(said[1], 'make it night', 'the first as it was written'); assert.notEqual(said[0], said[1], 'the second in other words');
  },
  // Edits of one picture take one place in the library, two of them can be compared, and a favourite stays one.
  async versions() {
    await make('a red fox');
    await make('a green teapot');
    await p.run(`studio.show(data.jobs[1])`);
    await p.click('#canvasEdit');
    for (const words of ['give it a blue scarf', 'make it night']) await make(words);
    assert.equal(await p.run(text('#canvasVersions')), '這組 3 張');
    await p.click('#canvasStar');
    await p.until(`data.jobs[0].starred&&document.querySelector('#canvasStar').getAttribute('aria-pressed')==='true'`, 'it is a favourite');
    await tidy('version on the canvas');
    await p.click('#historyToggle');
    await p.until(`document.querySelectorAll('#jobs .job').length===2`, 'two families');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#jobs .job')].map(j=>[j.classList.contains('stacked'),j.querySelector('.job-family').checkVisibility()&&j.querySelector('.job-family').textContent])`), [[true, '3'], [false, false]], 'one place for the three, with their number');
    await tidy('library in families'); await phones('library');
    await p.phone(390, 844); await sleep(100); assert.equal(await p.run(`(()=>{const j=document.querySelector('#jobs .job:has(.job-family:not([hidden]))'),a=j.querySelector('.job-family').getBoundingClientRect(),b=j.querySelector('.preview').getBoundingClientRect();return a.top>=b.top&&a.top<b.top+20&&a.right<=b.right&&a.right>b.right-20})()`), true, 'how many there are stands in the upper right corner'); await p.touch(false); await p.size(1366, 768); await sleep(100);
    // On a phone the buttons are always there, on a card half as wide. The number of versions lies on none of them.
    await p.touch(true);
    for (const width of [360, 390]) {
      await p.size(width, 844); await sleep(100);
      const parts = await p.run(`[...document.querySelectorAll('#jobs .job:has(.job-family:not([hidden])) :is(.actions>*,.job-family,.select-job)')].filter(e=>e.checkVisibility()).map(e=>{const r=e.getBoundingClientRect();return [e.textContent||e.title||e.className,e.contains(document.elementFromPoint(r.x+4,r.y+r.height/2))&&e.contains(document.elementFromPoint(r.right-4,r.y+r.height/2)),r.width>=28||e.type==='checkbox']})`);
      assert.deepEqual(parts, ['select-job', '3', '取消收藏', '整組 3 張移到垃圾桶，收藏的會留下'].map(name => [name, true, true]), 'every button of a card can be pressed at ' + width);
    }
    await p.touch(false); await p.size(1366, 768);
    await p.pick('#filter', 'starred');
    await p.until(`document.querySelectorAll('#jobs .job').length===1`, 'only the favourite');
    await p.pick('#filter', 'all');
    // The row stands for three versions. Its bin takes them all, without a question, and leaves the favourite.
    const left = n => `data.jobs.length===${n}&&!archiving`, act = what => `.batch-actions [data-batch-focus=${what}]`;
    const deeds = `[...document.querySelectorAll('.batch-actions button')].map(b=>b.textContent)`, chosen = text('.batch-line p');
    await p.click('#jobs .job:first-child .archive-row');
    await p.until(left(2), 'two versions go, the favourite stays');
    assert.equal(await p.run(`document.querySelector('#archiveDialog').open||!data.jobs.some(j=>j.starred)`), false);
    assert.match(await p.run(text('#toast')), /已移到垃圾桶 2 筆，收藏的 1 張留下/);
    await p.click('#undoArchive');
    await p.until(left(4), 'undo brings the whole set back');
    await p.click('#jobs .stacked .preview');
    await p.until(`document.querySelectorAll('.batch-dialog[open] .batch-card').length===3`);
    // Nothing chosen: what can be done with all of them, and what happens to the favourite. The others come with the choice.
    const all = ['全選（不含收藏）', '對照頭尾', '整組收藏', '整組下載', '整組移到資料夾', '整組移到垃圾桶'];
    assert.deepEqual(await p.run(`[${chosen},${deeds}]`), ['整組移到垃圾桶時，收藏的 1 張會留下。', all]);
    await p.click(act('all'));
    assert.deepEqual(await p.run(`[${chosen},${deeds}]`), ['已選 2 張', ['取消選取', '對照', '下載', '移到資料夾', '移到垃圾桶']]);
    await tidy('two of three chosen');
    await p.click(act('trash'));
    await p.until(`${left(2)}&&document.querySelectorAll('.batch-card').length===1`, 'the chosen ones go');
    await p.click('#undoArchive');
    await p.until(`${left(4)}&&document.querySelectorAll('.batch-card').length===3`);
    await p.click('.batch-card:nth-child(3) .batch-pick input');
    assert.deepEqual(await p.run(deeds), ['全選（不含收藏）', '下載', '移到資料夾', '移到垃圾桶'], 'the first version has no base');
    await p.run(`document.querySelectorAll('.batch-pick input')[0].dispatchEvent(new MouseEvent('click',{bubbles:true,shiftKey:true}))`);
    assert.deepEqual(await p.run(`[${chosen},${deeds}]`), ['已選 3 張', ['取消選取', '下載', '移到資料夾', '移到垃圾桶']], 'Shift chooses a run');
    await p.click(act('trash'));
    await p.until(`${left(1)}&&!document.querySelector('.batch-dialog').open`, 'the sheet closes when nothing is left');
    await p.click('#undoArchive');
    await p.until(left(4));
    await p.click('#jobs .stacked .preview');
    await p.until(`document.querySelectorAll('.batch-dialog[open] .batch-card').length===3`);
    await p.click('.batch-card:nth-child(2) .batch-pick input');
    await p.click(act('compare'));
    await p.until(`document.querySelector('#compareDialog').open&&!document.querySelector('#compareAfter').hidden`, 'one version beside its base');
    await p.click('#compareDialog .image-preview-close');
    await p.click('.batch-card:nth-child(2) .batch-pick input');
    await tidy('versions'); await phones('versions');
    for (const n of [0, 2]) await p.run(`document.querySelectorAll('.batch-card input')[${n}].click()`);
    await p.click(act('compare'));
    await p.until(`document.querySelector('#compareDialog').open&&!document.querySelector('#compareAfter').hidden`);
    assert.match(await p.run(`document.querySelector('#compareLeft').textContent+document.querySelector('#compareRight').textContent`), /^版本 1 · 種子 \d+版本 3 · 種子 \d+$/);
    assert.deepEqual(await p.run(`['compareBefore','compareAfter'].map(id=>new URL(document.getElementById(id).src).pathname)`), await p.run(`[data.jobs[3],data.jobs[0]].map(j=>'/image/'+j.id)`));
    await tidy('two versions');
    await p.click('#compareDialog .image-preview-close');
    // The version in the middle goes with one click. The others stay together, and the offer to undo is on the sheet.
    const count = n => `document.querySelectorAll('.batch-dialog[open] .batch-card').length===${n}`, middle = await p.run('data.jobs[1].id');
    await p.click('.batch-card:nth-child(2) .archive-row');
    await p.until(count(2), 'one version less');
    assert.equal(await p.run(`document.querySelector('#archiveDialog').open`), false, 'no question for one picture');
    await p.until(`data.trash.some(j=>j.id==='${middle}')`, 'and is in the trash');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('.batch-card h3')].map(n=>n.textContent.slice(0,4))`), ['版本 2', '版本 1'], 'the newest first');
    await p.until(shown('#toast'));
    await tidy('a version less');
    await p.click('#undoArchive');
    await p.until(count(3), 'undo brings the version back');
    await p.click('.batch-card:nth-child(2) .archive-row');
    await p.until(count(2));
    await p.key('z', 90, 2);
    await p.until(count(3), 'Ctrl+Z works on the sheet');
    for (const n of [2, 1, 0]) { await sleep(600); await p.click('.batch-card:nth-child(1) .archive-row'); await p.until(n ? count(n) : `!document.querySelector('.batch-dialog').open`, n + ' versions left'); }
    assert.equal(await p.run(`document.querySelector('#toast').parentElement===document.body&&data.jobs.length`), 1, 'the other picture stays');
  },
  // Pictures that come from one another are one place. The newest ones spread out beside it, and all of them open in one sheet.
  async groups() {
    const open = shown('#fan'), gone = `document.querySelector('#fan').hidden`, cells = `[...document.querySelectorAll('#fan button')].map(b=>b.querySelector('.fan-number')?.textContent??b.textContent)`;
    const at = `data.jobs.findIndex(j=>j.id===studio.current())`, slot = '#reel .tile-slot.stacked', newest = ['7', '6', '5', '4', '3', '全部 7 張', '刪整組'], sheet = n => `document.querySelectorAll('.batch-dialog[open] .batch-card').length===${n}`;
    const focus = `document.activeElement.className`, cell = n => `#fan button:nth-child(${n})`, away = () => p.hover('#moreOpen'), deed = what => `.batch-actions [data-batch-focus=${what}]`;
    for (const words of ['a stone bridge', 'a red fox']) await make(words);
    await p.click('#canvasEdit'); for (const words of ['a blue scarf', 'at night', 'in the snow', 'in a forest', 'green eyes', 'a darker sky']) await make(words);
    const places = `[...document.querySelectorAll('#reel .tile-slot')].map(s=>[s.classList.contains('stacked'),s.querySelector('.tile-count')?.checkVisibility()?s.querySelector('.tile-count').textContent:'',s.querySelector('.tile').getAttribute('aria-current')])`;
    assert.deepEqual(await p.run(places), [[true, '7', 'true'], [false, '', null]], 'seven pictures in one place, and one that stands alone');
    assert.equal(await p.run(text('#canvasVersions')), '這組 7 張');
    // The mouse rests on it. The fan stays while the mouse is on it, and goes when the mouse leaves.
    await away(); await p.hover(slot + ' .tile'); await p.until(open, 'a mouse that waits'); assert.deepEqual(await p.run(cells), newest);
    assert.equal(await p.run(`document.querySelector('#fan [aria-current]').querySelector('.fan-number').textContent`), '7', 'the one on the canvas is marked'); await tidy('spread out beside the strip');
    await p.hover(cell(3)); await sleep(400); assert.equal(await p.run(`[${open},${text('.fan-words')}].join()`), 'true,in a forest', 'and it says what was asked for'); await away(); await p.until(gone, 'it goes with the mouse');
    await p.hover('#reel .tile-slot:not(.stacked) .tile'); await sleep(500); assert.equal(await p.run(gone), true, 'one picture has nothing to spread out');
    // The number keeps it open until it is pressed again.
    await p.click(slot + ' .tile-count'); assert.equal(await p.run(open), true); await away(); await sleep(400); assert.equal(await p.run(open), true, 'pressed, it stays'); await p.click(slot + ' .tile-count'); assert.equal(await p.run(gone), true);
    await p.click(slot + ' .tile-count'); await p.click(cell(3)); assert.deepEqual(await p.run(`[${at},${gone}]`), [2, true], 'the third newest is on the canvas'); assert.deepEqual((await p.run(places))[0], [true, '7', 'true'], 'its place is still the one that is marked');
    // The click that shows the cover is no wish for the others.
    await away(); await p.click(slot + ' .tile'); assert.equal(await p.run(at), 0); await sleep(600); assert.equal(await p.run(gone), true);
    // The keyboard.
    await p.run(`document.querySelector('${slot} .tile').focus()`); await p.key('ArrowUp', 38); assert.deepEqual(await p.run(`[${open},${focus}]`), [true, 'fan-pic']);
    await p.key('ArrowRight', 39); await p.key('ArrowDown', 40); assert.equal(await p.run(`document.activeElement.querySelector('.fan-number').textContent`), '3'); await p.key('Escape', 27); assert.deepEqual(await p.run(`[${gone},document.activeElement===document.querySelector('${slot} .tile')]`), [true, true], 'back to where it came from');
    await p.key('ArrowUp', 38); await p.key('End', 35); assert.match(await p.run(focus), /fan-(all|drop)/); await p.key('Home', 36); await p.key('ArrowRight', 39); await p.send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r'}); await p.until(`${at}===1&&${gone}`, 'Enter shows it');
    // The library: one card for all of them. What the search finds is there by itself.
    const cards = `[...document.querySelectorAll('#jobs .job')].map(j=>[j.classList.contains('stacked'),j.querySelector('.job-family').checkVisibility()?j.querySelector('.job-family').textContent:''])`;
    await p.click('#historyToggle'); await p.until(`document.querySelectorAll('#jobs .job').length===2`); assert.deepEqual(await p.run(cards), [[true, '7'], [false, '']]); await tidy('a group in the library');
    await p.type('#search', 'scarf'); await p.until(`document.querySelectorAll('#jobs .job').length===1`); assert.deepEqual(await p.run(`[${cards},document.querySelector('#jobs .job').textContent.includes('a blue scarf')]`), [[[false, '7']], true], 'a picture deep in the group is found');
    await p.click('#jobs .job-family'); assert.deepEqual(await p.run(cells), newest, 'and its group is one press away'); await tidy('spread out in the library'); await p.press(700, 700); assert.deepEqual(await p.run(`[${gone},${shown('#history')}]`), [true, true], 'a click beside it puts only that away');
    await p.run(`document.querySelector('#search').value='';document.querySelector('#search').dispatchEvent(new Event('input'))`); await p.until(`document.querySelectorAll('#jobs .job').length===2`);
    await p.click('#jobs .job-family'); await p.key('Escape', 27); assert.deepEqual(await p.run(`[${gone},${shown('#history')},${focus}.includes('job-family')]`), [true, true, true]);
    await p.click('#jobs .job-family'); await p.click('.fan-all'); await p.until(sheet(7), 'all of them');
    // What can be done with the whole group.
    assert.deepEqual(await p.run(`[...document.querySelectorAll('.batch-actions button')].map(b=>b.textContent)`), ['全選', '對照頭尾', '整組收藏', '整組下載', '整組移到資料夾', '整組移到垃圾桶']); await tidy('the whole group'); await phones('the whole group');
    await p.click(deed('compare')); await p.until(`document.querySelector('#compareDialog').open&&!document.querySelector('#compareBefore').hidden&&!document.querySelector('#compareAfter').hidden`); assert.match(await p.run(text('#compareLeft')), /^版本 1 /); assert.match(await p.run(text('#compareRight')), /^版本 7 /); await p.click('#compareDialog .image-preview-close'); await p.until(`!document.querySelector('#compareDialog').open`);
    await p.click(deed('star')); await p.until(`data.jobs.filter(j=>j.starred).length===7`, 'all are favourites'); await p.until(`${text('.batch-line p')}==='這組都是收藏，移到垃圾桶之前會先問你。'`);
    await p.click(deed('trash')); await p.until(`document.querySelector('#archiveDialog').open`, 'favourites are never thrown away without a question'); await p.key('Escape', 27); await p.until(`!document.querySelector('#archiveDialog').open`); assert.equal(await p.run('data.jobs.length'), 8);
    assert.equal(await p.run(text(deed('star'))), '取消整組收藏'); await p.click(deed('star')); await p.until(`!data.jobs.some(j=>j.starred)`);
    await p.run(`(()=>{window.took=[];HTMLAnchorElement.prototype.click=function(){took.push(this.download)}})()`); await p.click(deed('download')); await p.until('took.length===7', 'seven files, one after the other'); assert.equal(await p.run('new Set(took).size'), 7);
    await p.click(deed('trash')); await p.until(`data.jobs.length===1&&!document.querySelector('.batch-dialog').open`, 'the whole group is in the trash'); await p.click('#undoArchive'); await p.until('data.jobs.length===8', 'and comes back');
    await p.click('#jobs .stacked .preview'); await p.until(sheet(7), 'the picture of a group opens the group'); await p.click('.batch-close'); await p.click('#historyClose');
    // A new picture of the group while it is drawn: the place stays the group's, and says how far it is.
    await p.click(slot + ' .tile'); await p.until(`previous.id===data.jobs[0].id`); await control({steps_delay: .12}); await send('with a hat'); await p.until(`/%$/.test(${text(slot + ' .tile.running.over>span:not(.mosaic)')})`, 'the place says how far it is');
    assert.deepEqual(await p.run(`[document.querySelectorAll('#reel .tile-slot').length,document.querySelector('${slot} .tile-count').textContent,!!document.querySelector('${slot} .tile img')]`), [2, '8', true]); await p.click(slot + ' .tile-count'); assert.match((await p.run(cells))[0], /%$|…/); await tidy('one of them is drawn');
    await control({steps_delay: .01}); await p.until(finished(9)); await p.until(`${cells}[0]==='8'`, 'and it is there when it is finished'); await p.key('Escape', 27);
    // Only the newest two of the group are in the list so far, as when it is older than the page. One that stands alone came after it.
    await p.click('#newPicture'); await make('a red kite');
    await p.send('Page.addScriptToEvaluateOnNewDocument', {source: `(()=>{const real=window.fetch;window.fetch=async(u,...r)=>{const a=await real(u,...r);if(u!=='/api/jobs'||r[0]?.method||a.status!==200)return a;const x=await a.json();return Response.json({...x,jobs:x.jobs.slice(0,3),recent:3,has_more:true},{headers:a.headers});};})()`});
    await pictures(); assert.equal(await p.run('data.jobs.length'), 3); assert.deepEqual((await p.run(places))[1].slice(0, 2), [true, '8'], 'the number counts those that are not loaded');
    await p.click(slot + ' .tile-count'); await p.until(`${cells}.join()==='8,7,6,5,4,全部 8 張,刪整組'`, 'the rest is fetched').catch(async e => { throw new Error(e.message + ', but it is ' + JSON.stringify(await p.run(cells))); }); await p.key('Escape', 27);
    await pictures(); assert.equal(await p.run('data.jobs.length'), 3); await p.hover(slot + ' .tile'); await p.click(slot + ' .tile-drop'); await p.until(`!data.families||!Object.keys(data.families).length`, 'all eight go, also those that were not in the list'); assert.match(await p.run(text('#toastText')), /8/); await p.click('#undoArchive'); await p.until(`Object.values(data.families).join()==='8'`, 'and all come back');
  },
  // The same with a finger: upwards from the strip, or the number of a card in the library.
  async spread() {
    await p.phone(390, 844); await p.go(HOME);
    const touch = (type, ...points) => p.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y], id) => ({x, y, id}))}), open = shown('#fan'), gone = `document.querySelector('#fan').hidden`, at = `data.jobs.findIndex(j=>j.id===studio.current())`;
    const middle = e => p.run(`(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector(${JSON.stringify(e)}).getBoundingClientRect())`), tap = async to => { const spot = Array.isArray(to) ? to : await middle(to); await Promise.all([touch('touchStart', spot), touch('touchEnd')]); await sleep(150); };
    const move = async (from, to) => { for (let i = 1; i <= 6; i++) await touch('touchMove', from.map((v, k) => v + (to[k] - v) * i / 6)); }, lift = async () => { await touch('touchEnd'); await sleep(120); };
    const tile = '#reel .tile-slot.stacked .tile', cell = n => `#fan button:nth-child(${n})`, large = n => p.until(`document.querySelector('#imagePreview').open&&${text('#imagePreviewSize')}.endsWith('${n}')`, 'the large picture ' + n);
    const up = async (far = 60) => { await p.run(`document.querySelector('${tile}').scrollIntoView({block:'nearest'})`); await sleep(100); const a = await middle(tile); await touch('touchStart', a); await move(a, [a[0], a[1] - far]); await p.until(open, 'a finger that goes up').catch(async e => { throw new Error(e.message + JSON.stringify(await p.run(`[innerWidth,innerHeight,desktop.className,reelStands(),(e=>e&&e.id+'.'+e.className)(document.elementFromPoint(${a})),${JSON.stringify(a)}]`))); }); return [a[0], a[1] - far]; };
    for (const words of ['a stone bridge', 'a red fox']) await make(words);
    await tap('#canvasEdit'); for (const words of ['a blue scarf', 'at night', 'in the snow', 'in a forest', 'a darker sky']) await make(words);
    const library = async () => { await tap('#moreOpen'); await tap('#historyToggle'); };
    // The movement that spreads it out chooses nothing, wherever the finger goes and lets go. The next tap does.
    let from = await up(); assert.equal(await p.run(text('.fan-words')), '點一張來看'); for (const n of [3, 5, 2]) await move(from, from = await middle(cell(n)));
    await lift(); await sleep(300); assert.deepEqual(await p.run(`[${gone},${at},document.querySelector('#imagePreview').open]`), [false, 0, false], 'letting go on a picture leaves it spread out');
    await tap(cell(3)); assert.deepEqual(await p.run(`[${gone},${at}]`), [true, 2], 'a tap shows it');
    await up(); await lift(); assert.equal(await p.run(open), true, 'it stays for a tap'); await tap(cell(1)); assert.deepEqual(await p.run(`[${gone},${at}]`), [true, 0]);
    // It goes with a tap beside it, which does nothing else, with a pull downwards, and with the way back.
    await up(); await lift(); await tap('#moreOpen'); assert.deepEqual(await p.run(`[${gone},${shown('#moreBox')}]`), [true, false], 'the tap beside it only puts it away'); await library(); await p.until(shown('#history'), 'the next one counts'); await tap('#historyClose');
    await up(); await lift(); const a = await middle(cell(2)); await touch('touchStart', a); await move(a, [a[0], a[1] + 90]); await lift(); assert.equal(await p.run(gone), true, 'a pull downwards');
    from = await up(); const start = await middle(tile); await move(from, [start[0], start[1] + 40]); await lift(); assert.equal(await p.run(gone), true, 'back down with the same finger');
    await up(); await lift(); await p.key('Escape', 27); assert.equal(await p.run(gone), true);
    // Sideways the strip scrolls as before, and a tap shows the cover.
    const b = await middle(tile); await touch('touchStart', b); await move(b, [b[0] - 90, b[1] - 8]); assert.equal(await p.run(gone), true, 'sideways is the strip'); await lift(); await tap(tile); await sleep(500); assert.deepEqual(await p.run(`[${gone},${at}]`), [true, 0]);
    await up(); await lift(); await tap('.fan-all'); await p.until(`document.querySelectorAll('.batch-dialog[open] .batch-card').length===6`, 'all of them');
    await tap('.batch-card:nth-child(2) .batch-open'); await large('5 / 6'); await p.key('Escape', 27); await p.until(`!document.querySelector('#imagePreview').open`); assert.equal(await p.run(`document.querySelector('.batch-dialog').open`), true, 'the way back leads to the group'); await tap('.batch-close');
    // The library scrolls under a finger. A finger that rests on something brings no menu of the browser, and throws nothing away.
    await p.run(`window.menus=0;document.addEventListener('contextmenu',e=>{if(!e.defaultPrevented)menus++;})`);
    await library(); await p.until(`document.querySelectorAll('#jobs .job').length===2`); await sleep(200); const card = await middle('#jobs .stacked .preview');
    await touch('touchStart', card); await move(card, [card[0], card[1] - 120]); await sleep(500); assert.equal(await p.run(gone), true, 'up and down is the list'); await lift(); await p.run(`document.querySelectorAll('#history,#jobs').forEach(e=>e.scrollTop=0)`); await sleep(200);
    for (const e of ['#jobs .stacked .preview', '#jobs .job:not(.stacked) .preview']) { await touch('touchStart', await middle(e)); await sleep(900); await touch('touchEnd'); await sleep(200); assert.deepEqual(await p.run(`[${gone},menus,data.jobs.length]`), [true, 0, 7], 'a long touch'); if (await p.run(`!!document.querySelector('dialog[open]')`)) { await p.key('Escape', 27); await p.until(`!document.querySelector('dialog[open]')`); } }
    await tap('#jobs .job-family'); await p.until(open, 'the number spreads it out'); await tap(cell(2)); await large('5 / 6'); await p.key('Escape', 27); await p.until(`!document.querySelector('#imagePreview').open`); assert.equal(await p.run(shown('#history')), true, 'back in the library');
    await tap('#jobs .job-family'); await p.until(open); await tap([195, 60]); assert.deepEqual(await p.run(`[${gone},${shown('#history')}]`), [true, true], 'a tap beside it');
    await tap('#jobs .stacked .preview'); await p.until(`document.querySelectorAll('.batch-dialog[open] .batch-card').length===6`, 'a tap opens the group'); await tap('.batch-close'); await tap('#historyClose');
    // A tablet: the same. The finger goes towards the picture, and sideways is the strip.
    await p.phone(1180, 820); await pictures(); await p.run(`document.querySelector('${tile}').scrollIntoView({block:'nearest'})`); await sleep(100); const c = await middle(tile); await touch('touchStart', c); await move(c, [c[0] - 70, c[1] + 4]); assert.equal(await p.run(gone), true, 'along the strip'); await lift();
    await touch('touchStart', c); await move(c, [c[0] + 4, c[1] - 60]); await p.until(open, 'towards the canvas'); await move([c[0] + 4, c[1] - 60], await middle(cell(4))); await lift(); assert.deepEqual(await p.run(`[${gone},${at}]`), [false, 0]); await tap(cell(4)); assert.deepEqual(await p.run(`[${gone},${at}]`), [true, 3]);
    // Every phone: it is on the screen, every picture is large enough for a finger, and nothing lies on it.
    for (const [width, height] of PHONES) for (const where of ['strip', 'library']) {
      await p.phone(width, height); await sleep(150); if (where === 'library') { await library(); await p.until(shown('#history')); await sleep(300); }
      if (where === 'strip') { await up(); await lift(); } else await tap('#jobs .job.stacked .job-family'); await p.until(open, `spread out, ${where} ${width}x${height}`);
      assert.deepEqual(await p.run(`(()=>{const f=document.querySelector('#fan').getBoundingClientRect(),out=[];if(f.left<0||f.top<0||f.right>innerWidth||f.bottom>innerHeight)out.push('it leaves the screen');for(const b of document.querySelectorAll('#fan button')){const r=b.getBoundingClientRect();if(r.width<52||r.height<44)out.push(r.width+' x '+r.height);if(![[.5,.5],[.1,.1],[.9,.9]].every(([x,y])=>b.contains(document.elementFromPoint(r.x+r.width*x,r.y+r.height*y))))out.push(b.textContent+' is covered');}return out})()`), [], `${where} ${width}x${height}`);
      assert.deepEqual(await p.run(OVERLAPS), [], `spread out, ${where} ${width}x${height}`);
      if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `phones-spread-${where}-${width}x${height}.png`));
      await p.key('Escape', 27); assert.equal(await p.run(gone), true); if (where === 'library') await p.run(`document.querySelector('#historyClose').click()`);
    }
  },
  async library() {
    for (const words of ['a green teapot', 'a yellow lighthouse', 'a blue bicycle']) await make(words);
    assert.equal(await p.run(`document.querySelectorAll('#reel .tile[tabindex="0"]').length`), 1, 'one tab stop');
    await p.run(`document.querySelector('#reel .tile').focus()`);
    await p.key('ArrowDown', 40);
    assert.equal(await p.run(`document.activeElement===document.querySelectorAll('#reel .tile')[1]`), true, 'arrows move along the strip');
    const tiles = n => `document.querySelectorAll('#reel .tile').length===${n}&&!archiving`;
    await p.key('Delete', 46);
    await p.until(tiles(2), 'Delete takes the picture from the strip');
    assert.equal(await p.run(`document.activeElement===document.querySelectorAll('#reel .tile')[1]`), true, 'the next picture has the keyboard');
    await p.key('z', 90, 2);
    await p.until(tiles(3), 'Ctrl+Z brings it back');
    await p.run(`document.querySelector('#reel .tile').scrollIntoView()`);
    const spot = await p.run(`(()=>{const r=document.querySelector('#reel .tile').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`);
    await p.send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: spot[0], y: spot[1]});
    await p.click('#reel .tile-drop');
    await p.until(tiles(2), 'one click takes the picture from the strip');
    await tidy('strip after one is gone');
    await p.click('#undoArchive');
    await p.until(tiles(3));
    await p.click('#historyToggle');
    await p.until(`document.querySelectorAll('#jobs .job').length===3`);
    await tidy('library');
    await p.type('#search', 'lighthouse'); await p.until(`CSS.highlights.get('found')?.size>0`, 'the word that was found has a colour');
    await p.until(`document.querySelectorAll('#jobs .job').length===1`, 'the search narrows the list');
    await p.click('#jobs .job .preview');
    await p.until(`studio.current()===data.jobs.find(j=>/lighthouse/.test(j.prompt)).id`);
    assert.equal(await p.run(shown('#history')), false, 'picking a picture closes the library');
    await p.click('#historyToggle');
    await p.type('#search', ''); await p.key('Delete', 46);
    await p.run(`document.querySelector('#search').value='';document.querySelector('#search').dispatchEvent(new Event('input'))`);
    await p.click('#manage');
    await p.click('#jobs .job .preview');
    assert.match(await p.run(text('#selectedCount')), /1/);
    await tidy('selecting');
    await p.click('#bulkAction');
    await sleep(150);
    if (await p.run(`document.querySelector('#archiveDialog').open`)) { await tidy('confirm'); await p.click('#archiveConfirm'); }
    await p.until(`data.jobs.length===2`, 'one picture leaves the library');
    await p.until(shown('#toast'));
    await tidy('undo offered');
    await p.click('#undoArchive');
    await p.until(`data.jobs.length===3`, 'undo brings it back');
    await p.run(`confirmArchive([data.jobs[0].id],true)`);
    await sleep(150);
    if (await p.run(`document.querySelector('#archiveDialog').open`)) await p.click('#archiveConfirm');
    await p.until(`data.jobs.length===2`);
    await p.click('#trash');
    await p.until(`document.querySelectorAll('#jobs .job').length===1`);
    await tidy('trash'); await phones('trash');
    await p.click('#purgeAll');
    await p.until(`document.querySelector('#purgeDialog').open`);
    await tidy('purge');
    await p.click('#purgeConfirm');
    await p.until(`!data.trash_count`, 'the trash is empty');
    await p.click('#gallery');
    await p.press(300, 300);
    assert.equal(await p.run(shown('#history')), false, 'a click outside closes the library');
  },
  async trash() {
    const rows = `document.querySelectorAll('#jobs .job').length`;
    await p.click('#historyToggle');
    await p.click('#trash');
    await p.until(`(document.querySelector('#history').scrollTop=1e6,!olderBusy&&document.querySelector('#more').hidden)`, 'who goes down comes to the end');
    assert.equal(await p.run(rows), 230, 'every deleted row can be reached');
    assert.equal(await p.run(`[...document.querySelectorAll('#jobs .job')].every((n,i)=>n.id==='job-'+(230-i).toString(16).padStart(32,'0'))`), true, 'in order');
    await p.run(`document.querySelector('#history').scrollTop=0`); await tidy('all of the trash');
    // A row restored from the last page leaves the trash, and the rest stays loaded.
    await p.run(`confirmArchive(['${'3'.padStart(32, '0')}'],false)`);
    await p.until(`document.querySelector('#archiveDialog').open`);
    await p.click('#archiveConfirm');
    await p.until(`data.trash.length===229&&data.jobs.length===1`, 'one row goes back');
    // A newly deleted row pushes the last one off the first page.
    await p.run(`confirmArchive(['${'3'.padStart(32, '0')}'],true)`);
    await p.until(`document.querySelector('#archiveDialog').open`);
    await p.click('#archiveConfirm');
    await p.until(`data.trash.length===230&&new Set(data.trash.map(j=>j.id)).size===230`, 'no row is lost between the pages');
  },
  // Folders of one's own: a picture that is put into one leaves the finished ones, the strip and the row of swipes, and is found in its folder.
  async folders2() {
    const shot = async name => { if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, name + '.png')); };
    const names = `[...document.querySelectorAll('#jobs .job')].map(j=>data.jobs.concat(data.trash??[]).find(x=>'job-'+x.id===j.id)?.prompt.split('，')[0])`, tiles = `[...document.querySelectorAll('#reel .tile-slot')].map(s=>data.jobs.find(j=>j.id===s.querySelector('.tile').dataset.job)?.prompt.split('，')[0])`;
    const note = text('#toastText'), shelf = `[...document.querySelectorAll('.places .place')].map(b=>b.querySelector('.folder-name').textContent+' '+b.querySelector('.folder-count').textContent)`, open = `document.querySelector('#folderDialog').open`, windowed = `[...document.querySelectorAll('.folder-grid .folder-tile')].map(b=>b.querySelector('.folder-name').textContent+' '+b.querySelector('.folder-count').textContent)`;
    const says = (what, wanted, why) => p.until(`JSON.stringify(${what})===${JSON.stringify(JSON.stringify(wanted))}`, why ?? JSON.stringify(wanted)).catch(async e => { throw new Error(e.message + ', but it is ' + JSON.stringify(await p.run(what))); });
    const on = words => p.until(`data.jobs.find(j=>j.id===studio.current())?.prompt.split('，')[0]===${JSON.stringify(words)}`, words + ' is on the canvas');
    const at = name => p.run(`data.folders.find(f=>f.name===${JSON.stringify(name)}).id`), go = async name => { await p.click(`.places [data-place="${name ? await at(name) : ''}"]`); }, tile = async name => p.click(`#folderDialog [data-place="${name ? await at(name) : ''}"]`);
    const chips = `[...document.querySelectorAll('#folderDeed .row button')].map(b=>b.textContent)`, chip = n => `#folderDeed .row button:nth-child(${n})`, enter = () => p.send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r'}), menu = async () => { await p.click('#intoMenu summary'); await p.until(shown('#folderDeed')); };
    for (const words of ['a green teapot', 'a yellow lighthouse', 'a blue bicycle']) await make(words);
    // The first folder: the menu, its name, Enter. The picture is in it, and the one beside it comes.
    await menu(); assert.deepEqual(await p.run(chips), ['新增資料夾']); await tidy('the menu without a folder'); await shot('canvas-menu-none');
    await p.click(chip(1)); await p.until(open); assert.equal(await p.run(`document.activeElement.id`), 'folderName', 'its name can be written at once'); await tidy('no folder yet'); await shot('window-none');
    await p.type('#folderName', '風景'); await enter(); await says(tiles, ['a yellow lighthouse', 'a green teapot'], 'it leaves the strip'); await on('a yellow lighthouse');
    assert.equal(await p.run(note), '已放進新的「風景」'); await tidy('moved'); await shot('moved');
    await p.click('#undoArchive'); await says(tiles, ['a blue bicycle', 'a yellow lighthouse', 'a green teapot'], 'back in the strip'); await says('data.folders.length', 0, 'and the folder that was made for it is gone');
    // Again, and from then on it takes two presses.
    await p.click('#reel .tile'); await on('a blue bicycle'); await menu(); await p.click(chip(1)); await p.type('#folderName', '風景'); await enter(); await says(tiles, ['a yellow lighthouse', 'a green teapot']);
    await menu(); assert.deepEqual(await p.run(chips), ['風景', '其他…']); await tidy('the menu with a folder'); await shot('canvas-menu'); await p.click(chip(1)); await says(tiles, ['a green teapot'], 'two presses'); assert.equal(await p.run(note), '已移到「風景」');
    await p.click('#undoArchive'); await says(tiles, ['a yellow lighthouse', 'a green teapot']);
    // The library shows where one is, and what is there.
    await p.click('#historyToggle'); await says(shelf, ['成品 2', '風景 1']); await says(names, ['a yellow lighthouse', 'a green teapot']); await tidy('the library with a folder'); await weights('the library with a folder'); await shot('library');
    await go('風景'); await says(names, ['a blue bicycle']); await tidy('a folder'); await shot('folder');
    // From the folder: the large picture, its settings, a favourite, and a new picture made of it, which is a new work.
    await p.click('#jobs .job .preview'); await on('a blue bicycle'); assert.equal(await p.run(text('#canvasFolder')), '風景'); assert.deepEqual(await p.run(tiles), ['a yellow lighthouse', 'a green teapot'], 'it is not in the strip, also while it is looked at'); await tidy('a picture of a folder'); await shot('canvas-in-folder');
    await p.click('#canvasStar'); await p.until(`data.jobs.find(j=>/bicycle/.test(j.prompt)).starred`);
    await p.click('#canvasEdit'); await make('with a basket'); await says(tiles, ['with a basket', 'a yellow lighthouse', 'a green teapot'], 'the new one is among the finished ones'); assert.equal(await p.run(text('#canvasVersions')), '這組 2 張', 'and still belongs to the first');
    // The window of the group shows both places.
    await p.click('#canvasVersions'); await p.until(`!!document.querySelector('.batch-dialog[open]')`); await says(`[...document.querySelectorAll('.batch-places button')].map(b=>b.textContent+b.getAttribute('aria-pressed'))`, ['成品 1true', '風景 1false']); await tidy('a group in two places'); await phones('a group in two places'); await shot('group-places');
    await p.click('.batch-places button:nth-child(2)'); await says(`[...document.querySelectorAll('.batch-places button')].map(b=>b.getAttribute('aria-pressed'))`, ['false', 'true']); await p.click('.batch-close');
    // The whole group, or only this one. The first folder in the menu is the one that got something last.
    await p.click('#reel .tile'); await on('with a basket'); for (const words of ['at night', 'in the snow']) await make(words); await says(tiles, ['in the snow', 'a yellow lighthouse', 'a green teapot']);
    const scope = `[...document.querySelectorAll('#folderDeed .switch button')].map(b=>b.textContent+b.getAttribute('aria-pressed'))`;
    await menu(); assert.deepEqual(await p.run(scope), ['只移這張true', '整組 3 張false'], 'three of the four are here'); await p.click('#folderDeed .switch button:nth-child(2)'); assert.deepEqual(await p.run(scope), ['只移這張false', '整組 3 張true']); await tidy('the menu of a group'); await shot('canvas-menu-group');
    await p.click(chip(2)); await p.until(open); assert.deepEqual(await p.run(`[...document.querySelectorAll('#folderDialog .folder-scope button')].map(b=>b.textContent+b.getAttribute('aria-pressed'))`), ['只移這張false', '整組 3 張true'], 'the window goes on with it');
    assert.deepEqual(await p.run(windowed), ['風景 1']); await tidy('the window with the folders'); await phones('the window with the folders'); await shot('window');
    await p.type('#folderName', '  夜  景 '); await p.click('#folderNew button'); await says(tiles, ['a yellow lighthouse', 'a green teapot'], 'three pictures leave together'); assert.equal(await p.run(note), '已放進新的「夜 景」，3 張'); await says(`data.folders.map(f=>f.name+f.count)`, ['夜 景3', '風景1']);
    await p.click('#undoArchive'); await says(tiles, ['in the snow', 'a yellow lighthouse', 'a green teapot'], 'and come back together'); await says(`data.folders.map(f=>f.name)`, ['風景']);
    // The library: a card has its own way in, and a card of a group takes the group.
    await p.click('#newPicture'); await p.click('#historyToggle'); await says(names, ['a blue bicycle'], 'the library opens where it was left'); await go(''); await says(names, ['in the snow', 'a yellow lighthouse', 'a green teapot']); await p.hover('#jobs .job'); await p.click('#jobs .job .into-folder'); await p.until(open); assert.equal(await p.run(`document.querySelector('.folder-scope [aria-pressed=true]').textContent`), '整組 3 張');
    await p.key('Escape', 27); await p.until(`!${open}`); assert.equal(await p.run(shown('#history')), true, 'the way back closes only the window');
    await p.hover('#jobs .job:nth-child(2)'); await p.click('#jobs .job:nth-child(2) .into-folder'); await p.until(open); assert.equal(await p.run(shown('.folder-scope')), false, 'one picture has nothing to choose'); await tile('風景'); await says(names, ['in the snow', 'a green teapot']); await says(shelf, ['成品 4', '風景 2']);
    // Several at once, into a folder that is made for them.
    await p.click('#manage'); await says(names, ['in the snow', 'at night', 'with a basket', 'a green teapot'], 'every picture can be chosen'); await p.click('#jobs .job .preview'); await p.click('#selectVisible'); await tidy('several are chosen'); await phones('several are chosen'); await shot('several'); await p.click('#bulkFolder'); await p.until(open); await p.type('#folderName', '挑過的'); await enter(); await says(names, []); await says(shelf, ['成品 0', '挑過的 4', '風景 2']);
    assert.equal(await p.run(text('#jobs .empty')), '圖都收進資料夾了。新畫的圖會出現在這裡。'); await tidy('nothing left'); await shot('library-empty'); assert.equal(await p.run(`document.querySelectorAll('#homeRow img').length`), 0);
    // A search among the finished ones finds what lies in a folder, and says where.
    const found = `[...document.querySelectorAll('#jobs .job')].map(j=>(j.querySelector('.job-place')?.textContent??'')+': '+data.jobs.find(x=>'job-'+x.id===j.id)?.prompt.split('，')[0])`;
    await p.type('#search', 'a'); await p.until(`document.querySelectorAll('#jobs .job').length>3`); await p.type('#search', 'lighthouse'); await says(found, ['風景: a yellow lighthouse']); await tidy('found in a folder'); await phones('found in a folder'); await shot('search');
    await p.click('.job-place'); await says(names, ['a blue bicycle', 'a yellow lighthouse'], 'one press opens the folder'); assert.equal(await p.run(`document.querySelector('#search').value`), '');
    // Its name, and its end. No picture goes with it.
    await p.click('#folderEdit'); await p.until(open); assert.equal(await p.run(`document.querySelector('#folderNewName').value`), '風景'); await tidy('the name of a folder'); await phones('the name of a folder'); await shot('edit'); await p.type('#folderNewName', '山與海'); await enter(); await says(shelf, ['成品 0', '挑過的 4', '山與海 2']); assert.equal(await p.run(note), '已改名為「山與海」');
    await p.click('#folderEdit'); await p.until(open); await p.click('#folderErase'); await says(shelf, ['成品 2', '挑過的 4']); assert.equal(await p.run(note), '已刪除「山與海」，2 張回到「成品」'); await says(names, ['a blue bicycle', 'a yellow lighthouse']); await tidy('a folder is deleted');
    await p.click('#undoArchive'); await says(shelf, ['成品 0', '挑過的 4', '山與海 2'], 'the folder is back with its pictures'); await says(names, ['a blue bicycle', 'a yellow lighthouse']);
    // Into the trash from a folder, and back into it.
    await p.hover('#jobs .job'); await p.click('#jobs .job .archive-row'); await says(names, ['a yellow lighthouse']); await p.click('#undoArchive'); await says(names, ['a blue bicycle', 'a yellow lighthouse'], 'back in its folder'); assert.equal(await p.run(`data.jobs.filter(j=>!j.folder).length`), 0);
    // An empty folder says how pictures get there.
    await p.click('#foldersOpen'); await p.until(open); await tidy('all folders'); await shot('window-look'); await p.type('#folderName', '空的'); await enter(); await says(`document.querySelector('.places [aria-pressed=true] .folder-name').textContent`, '空的'); assert.match(await p.run(text('#jobs .empty')), /^這裡還沒有圖。看圖時按下面的資料夾圖示/); await tidy('an empty folder'); await phones('an empty folder'); await shot('folder-empty');
    // A second page sees the same, and what is moved there is moved here.
    const q = person(await browser.page(1366, 768)); await q.go(HOME); await q.click('#historyToggle'); await q.until(`JSON.stringify(${shelf})===${JSON.stringify(JSON.stringify(['成品 0', '空的 0', '挑過的 4', '山與海 2']))}`, 'the same folders there'); const mine = await at('挑過的'); await p.send('Page.bringToFront');
    await go('挑過的'); await says(names, ['in the snow', 'a green teapot']);
    await q.send('Page.bringToFront'); await q.click(`.places [data-place="${mine}"]`); await q.until(`document.querySelectorAll('#jobs .job').length===2`); await q.hover('#jobs .job:nth-child(2)'); await q.click('#jobs .job:nth-child(2) .into-folder'); await q.click(`#folderDialog [data-place=""]`); await q.until(`document.querySelectorAll('#jobs .job').length===1`);
    await p.send('Page.bringToFront'); await says(names, ['in the snow'], 'this page follows'); await says(shelf, ['成品 1', '空的 0', '挑過的 3', '山與海 2']); assert.deepEqual(q.problems, []);
    await q.send('Page.bringToFront'); await q.click('#folderEdit'); await q.click('#folderErase'); await q.until(`document.querySelectorAll('.places .place').length===3`); await p.send('Page.bringToFront'); await says(shelf, ['成品 4', '空的 0', '山與海 2'], 'the open folder is deleted over there'); await says(names, ['in the snow', 'a green teapot']);
    // The picture to be changed next may lie in a folder. It is still there after the page is loaded again.
    await go('山與海'); await p.click('#jobs .job .preview'); await on('a blue bicycle'); await p.click('#canvasEdit'); await p.until(`previous&&/bicycle/.test(previous.prompt??data.jobs.find(j=>j.id===previous.id)?.prompt)`); await sleep(400); await p.go(HOME); await p.until(`/bicycle/.test(data.jobs.find(j=>j.id===studio.box('change').previous?.id)?.prompt??'')`, 'it is still the one to change');
    // With a finger: one button names the place that is open, and leads to all of them.
    await p.run('clearRefs(true);save()'); await p.click('#homeAll'); await p.until(shown('#canvasPhoto')); await phones('the canvas'); await p.phone(390, 844); await pictures(); await menu(); await phones('the menu'); await p.phone(390, 844); await p.run(`document.querySelector('#intoMenu').open=false`); await p.click('#historyToggle'); await p.until(shown('#history')); assert.equal(await p.run(`[...document.querySelectorAll('.places .place')].filter(b=>b.checkVisibility()).length`), 1); await phones('the library'); await p.phone(390, 844);
    await p.click('#gallery'); await p.until(open); assert.deepEqual(await p.run(windowed), ['成品 4', '空的 0', '山與海 2']); await phones('all folders'); await p.phone(390, 844); await tile('山與海'); await says(names, ['a blue bicycle', 'a yellow lighthouse']); await phones('a folder'); await p.phone(390, 844);
    // The large picture has it as well: two presses, and the next one of the folder comes.
    await p.click('#jobs .job .preview'); await p.until(`document.querySelector('#imagePreview').open`); await phones('a large picture of a folder'); for (const [w, h] of [[360, 640], [640, 360]]) { await p.phone(w, h); await sleep(100); assert.ok(await p.run(`(r=>r.right<=${w}&&r.bottom<=${h})(document.querySelector('#previewDrop').getBoundingClientRect())`), 'six buttons on ' + w); await shot('large-' + w); } await p.phone(390, 844); assert.match(await p.run(text('#imagePreviewSize')), /1 \/ 2$/); await p.click('#previewFolder'); await p.until(open); await phones('where it goes'); await p.phone(390, 844); await tile(''); await p.until(`/lighthouse/.test(previewJob.prompt)&&document.querySelector('#imagePreview').open`, 'the next one'); await p.key('Escape', 27); await says(names, ['a yellow lighthouse']);
    await p.key('Escape', 27); await p.until(`!document.querySelector('#folderEdit').checkVisibility()||!${shown('#history')}`); await p.touch(false); await p.size(1366, 768);
  },
  // Long lists and many folders: older pages, a search behind them, and what another page moves far down.
  async shelves() {
    const shot = async name => { if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, name + '.png')); };
    const id = n => n.toString(16).padStart(32, '0'), run = (from, to) => Array.from({length: to - from + 1}, (_, n) => id(from + n)), listed = `[...document.querySelectorAll('#jobs .job')].map(j=>parseInt(j.id.slice(4),16)).join()`, down = (from, to) => Array.from({length: from - to + 1}, (_, n) => from - n).join();
    const q = person(await browser.page(1366, 768)); await q.go(HOME); await p.send('Page.bringToFront'); // The other page, which moves things meanwhile.
    const post = (what, body) => q.run(`fetch('/api/${what}',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:${JSON.stringify(JSON.stringify(body))}}).then(async r=>{if(!r.ok)throw Error('${what} '+r.status+' '+await r.text());return r.json();})`);
    const more = async () => { for (let i = 0; i < 40 && await p.run(shown('#more')); i++) { await p.run(`document.querySelector('#more').click()`); await p.until('!olderBusy'); } }; // A message may lie over the button.
    await post('archive', {ids: run(1, 230), archive: false});
    const old = (await post('folders', {name: '很久以前', ids: run(1, 200)})).id; await p.click('#historyToggle'); await p.until(`document.querySelectorAll('#jobs .job').length>0`); await more(); assert.equal(await p.run(listed), down(230, 201), 'thirty are left'); assert.equal(await p.run(shown('#more')), false);
    await p.click(`.places [data-place="${old}"]`); await p.until(`document.querySelectorAll('#jobs .job').length>0`); await more(); assert.equal(await p.run(listed), down(200, 1), 'every row of the folder, in order');
    // Far below the first page, where the usual look at the server says nothing about it.
    await post('folders/move', {ids: [id(3), id(7)], to: null}); await p.until(`document.querySelectorAll('#jobs .job').length===198`, 'two have left the folder'); assert.equal(await p.run(listed), down(200, 1).replace(',7,', ',').replace(',3,', ','));
    await p.click('#gallery'); await more(); assert.equal(await p.run(listed), down(230, 201) + ',7,3', 'and are among the others'); await post('folders/move', {ids: [id(3)], to: old}); await p.until(`${listed}==='${down(230, 201)},7'`, 'one goes back');
    // The page is loaded anew, so it knows only the first rows, and the newest hundred that lie in folders. The search asks the server.
    await p.go(HOME); await p.click('#historyToggle'); await p.type('#search', 'deleted 100'); await p.until(`${listed}==='100'`, 'found far down in a folder'); assert.equal(await p.run(text('#jobs .job-place')), '很久以前');
    await p.type('#search', 'deleted 1'); await p.until(`performance.getEntriesByType('resource').some(e=>e.name.endsWith('folder=any&q=deleted+1'))`, 'the folders are searched as well'); await sleep(100); await more(); assert.equal(await p.run(listed), [...Array(230).keys()].map(n => 230 - n).filter(n => `${n}`.includes('1')).join(), 'every page of the search, once'); await p.type('#search', ''); await p.key('Backspace', 8); await p.run(`document.querySelector('#search').dispatchEvent(new Event('input'))`);
    // Many folders with long names.
    for (const name of ['一個很長很長的資料夾名稱，用來看看版面會不會壞掉', 'A rather long name for a folder of pictures', '貓', '客戶甲', '客戶乙', '練習', '海報草稿', '桌布', '人物', '風景', '建築', '靜物']) await post('folders', {name});
    await p.until('data.folders.length===13'); await tidy('many folders'); await phones('many folders'); await shot('many');
    await p.click('#foldersOpen'); await p.until(`document.querySelector('#folderDialog').open`); await tidy('all of them'); await shot('many-window'); await phones('all of them'); await p.key('Escape', 27);
    // The end of a large folder.
    await p.click(`.places [data-place="${old}"]`); await p.click('#folderEdit'); await p.click('#folderErase'); await p.until(`data.folders.length===12&&!data.jobs.some(j=>j.folder)`); await more(); assert.equal(await p.run(listed), down(230, 1), 'all are back, and none twice');
    await p.click('#undoArchive'); await p.until(`document.querySelector('.places [aria-pressed=true]').dataset.place==='${old}'`); await more(); assert.equal(await p.run(listed), down(200, 1).replace(',7,', ','), 'all but the one that was elsewhere');
  },
  // Whatever is moved, by this page or by another one: a list that was loaded has no gaps, as far as it goes.
  async returned() {
    const id = n => n.toString(16).padStart(32, '0'), run = (from, to) => Array.from({length: to - from + 1}, (_, n) => id(from + n)), down = (from, to) => Array.from({length: from - to + 1}, (_, n) => from - n);
    const post = async (what, body) => { const r = await fetch(HERE + 'api/' + what, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-NoctQ-Board': '1', Origin: HERE.slice(0, -1)}, body: JSON.stringify(body)}); if (!r.ok) throw Error(`${what} ${r.status} ${await r.text()}`); return r.json(); }; // as another page does
    const more = async () => { for (let i = 0; i < 60 && await p.run(shown('#more')); i++) { await p.run(`document.querySelector('#more').click()`); await p.until('!olderBusy'); } };
    const known = place => `data.jobs.filter(j=>placeOf(j)==='${place}').map(j=>parseInt(j.id,16)).join()`, are = async (place, wanted, why) => p.until(`${known(place)}==='${wanted.join()}'`, why, 9000).catch(async e => { const now = (await p.run(known(place))).split(',').map(Number); throw Error(`${why}: ${now.length} of ${wanted.length}, not there: ${wanted.filter(n => !now.includes(n)).join()}, too many: ${now.filter(n => !wanted.includes(n)).join()}`); });
    const listed = async (wanted, why) => { await more(); assert.equal(await p.run(`[...document.querySelectorAll('#jobs .job')].map(j=>parseInt(j.id.slice(4),16)).join()`), wanted.join(), why); }, load = async () => { await p.go(HOME); if (!await p.run(shown('#history'))) await p.click('#historyToggle'); await p.until(`document.querySelectorAll('#jobs .job').length>0`); }, go = place => p.click(`.places [data-place="${place}"]`);
    // The next answers about where the pictures are: failed, or cut after so many rows.
    const where = answer => p.run(`(()=>{const real=window.realFetch??=window.fetch;window.questions=0;window.fetch=async(u,...r)=>{if(!String(u).endsWith('/api/folders/where'))return real(u,...r);questions++;${answer};};})()`);
    await post('archive', {ids: run(1, 230), archive: false}); const old = (await post('folders', {name: '很久以前', ids: run(1, 115)})).id;
    // All finished ones are loaded, and of the folder only its first page. Then the folder goes.
    await load(); await listed(down(230, 116), 'the finished ones'); await go(old); await are(old, down(115, 16), 'its first page'); await p.click('#folderEdit'); await p.click('#folderErase'); await are('', down(230, 1), 'all of them come back, also those that this page never had'); await listed(down(230, 1), 'and all are listed');
    await p.click('#undoArchive'); await are(old, down(115, 1), 'and into the folder again'); await listed(down(115, 1), 'the folder'); await go(''); await listed(down(230, 116), 'the finished ones again');
    // Another page moves some that this one does not know, into lists that were loaded to their end.
    const other = (await post('folders', {name: '別的', ids: run(1, 14)})).id; await load();
    await p.type('#search', 'deleted'); await p.until(`${text('#moreNote')}==='已載入 100 / 115 筆。'`, 'the line below counts the finished ones alone', 9000); await p.run(`document.querySelector('#search').value='';document.querySelector('#search').dispatchEvent(new Event('input'))`);
    await listed(down(230, 116)); await go(old); await listed(down(115, 15), 'the folder to its end');
    await post('folders/move', {ids: run(5, 6), to: old}); await are(old, [...down(115, 15), 6, 5], 'two more in the folder'); await post('folders/move', {ids: [id(10)], to: null}); await are('', [...down(230, 116), 10], 'and one among the finished ones'); await go(''); await listed([...down(230, 116), 10]);
    // Only a part is loaded. What comes back within it is there at once, and the button brings the rest.
    await post('folders/delete', {id: old}); await post('archive', {ids: run(101, 108), archive: true}); const kept = [...down(230, 15), 10, 6, 5], part = kept.filter(n => n < 101 || n > 108).slice(0, 200);
    await load(); await p.run('loadOlder()'); await are('', part, 'two pages'); await post('archive', {ids: run(101, 108), archive: false}); await are('', kept.filter(n => n >= part.at(-1)), 'what came back lies between them'); await listed(kept);
    // The question gets lost once, as with a phone. It is asked again although nothing else happens.
    await load(); await go(other); await listed([14, 13, 12, 11, 9, 8, 7, 4, 3, 2, 1], 'the other folder'); await go(''); await listed(kept);
    await where(`if(questions===1)throw new TypeError('Failed to fetch');return real(u,...r)`); await post('folders/delete', {id: other}); await are('', down(230, 1), 'after a question that was lost'); assert.ok(await p.run('questions') >= 2); await listed(down(230, 1));
    // More come back than one answer brings. The button is there for the others.
    const many = (await post('folders', {name: '很多', ids: run(1, 115)})).id; await load(); await listed(down(230, 116)); await where(`const a=await (await real(u,...r)).json();if(questions===1)for(const list of a.lists){list.whole=list.jobs.length<=10;list.jobs=list.jobs.slice(0,10);}return Response.json(a)`);
    await post('folders/delete', {id: many}); await are('', down(230, 6), 'the first of them'); assert.equal(await p.run(shown('#more')), true, 'and a way to the others'); await listed(down(230, 1), 'all of them');
    // The newest hundred and more go into a folder at once.
    await p.click('#manage'); await p.run(`for(const n of ${JSON.stringify(down(230, 111))})selected.add(n.toString(16).padStart(32,'0'));draw()`); await p.click('#bulkFolder'); await p.type('#folderName', '第一批'); await p.click('#folderNew button'); await are('', down(110, 1), 'the older ones are still there'); await listed(down(110, 1));
    // One that is thrown away and comes back is at its place again, also far down.
    await post('archive', {ids: [id(5)], archive: true}); await are('', down(110, 1).filter(n => n !== 5), 'one less'); await post('archive', {ids: [id(5)], archive: false}); await are('', down(110, 1), 'and there again');
    // The version before is put back while the page is open. It knows no folders, so every picture is a finished one.
    await p.run(`(()=>{const real=window.realFetch;window.fetch=async(u,...r)=>{if(String(u).includes('/api/folders'))return new Response('{}',{status:404});const a=await real(u,...r);if(!String(u).startsWith('/api/jobs')||a.status!==200)return a;const {folders,spread,placed,held,also,...rest}=await a.json();return Response.json(rest,{headers:a.headers});};})()`);
    await p.run('poll()'); await post('folders/delete', {id: await p.run('data.folders[0].id')}); await p.until('!data.folders'); await listed(down(230, 1), 'nothing is missing with the version before'); assert.equal(await p.run(`document.querySelectorAll('.places .place').length`), 1);
    p.problems.length = 0; // The request that failed on purpose.
  },
  // A picture is moved, and whatever somebody looks at, writes, has chosen or takes back stays what it was. 1 and 2 are tries that failed, 4 is the second drawing of 3, and 5 to 8 are one group.
  async beside() {
    const shot = async name => { if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, name + '.png')); };
    const id = n => n.toString(16).padStart(32, '0'), run = (from, to) => Array.from({length: to - from + 1}, (_, n) => id(from + n));
    const post = async (what, body) => { const r = await fetch(HERE + 'api/' + what, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-NoctQ-Board': '1', Origin: HERE.slice(0, -1)}, body: JSON.stringify(body)}); if (!r.ok) throw Error(`${what} ${r.status} ${await r.text()}`); return r.json(); }; // as another page does
    const cards = `[...document.querySelectorAll('#jobs .job')].map(j=>parseInt(j.id.slice(4),16)).join()`, canvas = `parseInt(studio.current()??'0',16)`, base = `parseInt(previous?.id??'0',16)`, open = `document.querySelector('#folderDialog').open`, note = text('#toastText'), trash = `(data.trash??[]).map(j=>parseInt(j.id,16)).sort((a,b)=>b-a).join()`;
    const lie = place => `data.jobs.filter(j=>placeOf(j)==='${place}').map(j=>parseInt(j.id,16)).join()`, says = (what, wanted, why) => p.until(`(${what})===${JSON.stringify(wanted)}`, why, 9000).catch(async e => { throw Error(`${why ?? what}: ${JSON.stringify(await p.run(what))}, and not ${JSON.stringify(wanted)}`); });
    const library = async () => { if (!await p.run(shown('#history'))) await p.click('#historyToggle'); }, go = async place => { await library(); await p.click(`.places [data-place="${place}"]`); await heard(); }, press = async (n, what) => { await p.hover('#job-' + id(n)); await p.click(`#job-${id(n)} ${what}`); };
    const heard = async () => { const n = await p.run('requestNumber'); await p.until('applied>=' + n, 'the list has come'); };
    const into = async (n, to) => { await press(n, '.into-folder'); await p.until(open); await p.click(`#folderDialog [data-place="${to}"]`); await says(`placeOf(data.jobs.find(j=>j.id==='${id(n)}'))`, to); await heard(); }, look = async n => { if (await p.run(shown('#history'))) await p.click('#historyClose'); await p.run(`studio.show(data.jobs.find(j=>j.id==='${id(n)}'))`); await says(canvas, n); };
    const chip = async name => { await p.click('#intoMenu summary'); await p.until(shown('#folderDeed')); const n = await p.run(`[...document.querySelectorAll('#folderDeed .row button')].findIndex(b=>b.textContent==='${name}')+1`); assert.ok(n, name + ' is in the menu'); await p.click(`#folderDeed .row button:nth-child(${n})`); };
    const land = (await post('folders', {name: '風景'})).id, night = (await post('folders', {name: '夜景', ids: run(5, 6)})).id;
    // The card of a group goes along with its pictures. Its wastebasket takes the ones that are here, and no others.
    await says('data.folders.length', 2); await library(); await says(cards, '12,11,10,9,8,4,3,2,1'); await into(8, land); await says(cards, '12,11,10,9,4,3,2,1'); await go(land); await says(cards, '8'); await says(`document.querySelector('#job-${id(8)} .into-folder')?.dataset.whole`, 'true', 'its card knows of the other one'); await into(8, ''); await says(cards, ''); await go(night); await says(cards, '6'); await into(6, land); await go('');
    await says(cards, '12,11,10,9,8,4,3,2,1'); await press(8, '.archive-row'); await says(trash, '8,7', 'the two of the card are in the trash'); await says(lie(land), '6,5', 'and those in the folder are not'); await p.click('#undoArchive'); await says(cards, '12,11,10,9,8,4,3,2,1');
    // A picture that was moved belongs to its new place: the line below it, its neighbours, and what comes after it.
    await into(11, land); await go(land); await says(cards, '11,6'); await p.click(`#job-${id(11)} .preview`); await says(canvas, 11); await says(text('#canvasFolder'), '風景'); await p.click('#canvasDrop'); await says(canvas, 6, 'the next one of the folder'); await says(trash, '11'); await p.click('#undoArchive'); await says(lie(land), '11,6,5');
    await go(land); await says(cards, '11,6'); await into(11, ''); await go(''); await p.click(`#job-${id(11)} .preview`); await says(canvas, 11); await says(shown('#canvasFolder'), false, 'back among the finished ones'); await says(`studio.pictures().some(j=>j.id==='${id(10)}')&&!studio.pictures().some(j=>j.id==='${id(6)}')`, true, 'with these beside it');
    // Ctrl+Z takes back what the message offers, and then what was done before.
    await library(); await press(12, '.archive-row'); await says(trash, '12'); await into(10, land); await says(note, '已移到「風景」'); await p.run('document.activeElement.blur()'); await p.key('z', 90, 2); await says(lie(land), '6,5', 'the move is taken back'); assert.equal(await p.run(trash), '12'); await p.key('z', 90, 2); await says(trash, '', 'and then the other one'); await says(cards, '12,11,10,9,8,4,3,2,1');
    // The server answers late, and the list tells of the move before. The next picture comes all the same, and a second move waits for its turn.
    await p.run(`(()=>{const real=window.quickFetch=window.fetch;window.fetch=async(u,...r)=>{const a=await real(u,...r);if(String(u).endsWith('/api/folders/move'))await new Promise(f=>setTimeout(f,900));return a;};})()`);
    await look(12); await chip('風景'); await says(lie(land), '12,6,5'); await says(canvas, 11, 'the one beside it comes'); await chip('風景'); await look(10); await chip('風景'); await says(lie(land), '12,11,10,6,5', 'both are moved'); await says(canvas, 9); await p.run('window.fetch=window.quickFetch'); await post('folders/move', {ids: run(10, 12), to: null}); await says(lie(land), '6,5');
    // The words in the box were written for this picture. It is still the one to be changed.
    await look(9); await p.click('#canvasEdit'); await says(base, 9); await p.type('#prompt', 'paint its frame red'); await look(9); await chip('風景'); await says(lie(land), '9,6,5'); await sleep(300); assert.deepEqual(await p.run(`[${base},prompt.value]`), [9, 'paint its frame red']); await p.click('#undoArchive'); await says(lie(land), '6,5'); await sleep(300); assert.equal(await p.run(base), 9); await p.run(`prompt.value='';clearRefs(true);save()`);
    // The last one of the finished pictures goes, and comes back. It is on the canvas all the time.
    await post('folders/move', {ids: run(1, 11), to: land}); await says(lie(''), '12'); await look(12); await chip('風景'); await says(lie(''), ''); await says(canvas, 12); await p.click('#undoArchive'); await says(lie(''), '12'); await sleep(300); assert.equal(await p.run(canvas), 12, 'it is still there'); await post('folders/move', {ids: [...run(1, 4), ...run(7, 11)], to: null}); await says(lie(land), '6,5');
    // Chosen, and then another page moves one of them: it is not meant any more. A folder tells how many pictures it has, and so do all the messages.
    await library(); await go(''); await p.click('#manage'); await p.run(`for(const n of [1,2,9,11,12])selected.add('${id(0)}'.slice(8)+n.toString(16).padStart(8,'0'));draw()`); await says(text('#selectedCount'), '已選 5 筆'); await post('folders/move', {ids: [id(12)], to: land}); await says(text('#selectedCount'), '已選 4 筆');
    await p.click('#bulkFolder'); await p.until(open); assert.equal(await p.run(text('#folderTitle')), '移 4 筆到資料夾'); await p.click(`#folderDialog [data-place="${land}"]`); await says(note, '已移 2 張到「風景」'); await go(land); await says(`data.folders.find(f=>f.id==='${land}').count`, 5); await p.click('#folderEdit'); await p.until(open); assert.match(await p.run(text('#folderChange p')), /裡面的 5 張會回到/); await p.click('#folderErase'); await says(note, '已刪除「風景」，5 張回到「成品」');
    await p.click('#undoArchive'); await says(lie(land), '12,11,9,6,5,2,1'); await post('folders/move', {ids: [1, 2, 5, 6, 9, 11, 12].map(id), to: null}); await says(lie(land), '');
    // A group that a search has found is moved as a whole. The card still says how many they are.
    await go(''); await p.type('#search', 'picture 7 end'); await says(cards, '7'); await press(7, '.into-folder'); await p.until(open); await p.click('.folder-scope button:nth-child(2)'); await p.click(`#folderDialog [data-place="${night}"]`); await says(note, '已移 4 張到「夜景」'); await says(`document.querySelector('#job-${id(7)} .job-place')?.textContent+document.querySelector('#job-${id(7)} .job-family').textContent.match(/[0-9]+/)?.[0]`, '夜景4', 'its place and its number');
    await press(7, '.into-folder'); await p.until(open); assert.deepEqual(await p.run(`[...document.querySelectorAll('.folder-scope button')].map(b=>b.textContent)`), ['只移這張', '整組 4 張']); await p.key('Escape', 27); await p.until(`!${open}`); await p.run(`document.querySelector('#search').value='';document.querySelector('#search').dispatchEvent(new Event('input'))`);
    // Nine folders: the one that is open can be seen as a whole. A group that lies at four places: so can every place, and two pictures of different places are laid side by side.
    const more = []; for (const name of ['客戶甲的海報', '風景與建築練習', '挑過的人物照片', '練習', '海報草稿', '桌布', '人物']) more.push((await post('folders', {name})).id);
    await p.size(1440, 900); await says('data.folders.length', 9); await p.click('#foldersOpen'); await p.until(open); await p.click(`#folderDialog [data-place="${land}"]`); await says(`document.querySelector('.places [aria-pressed=true]').dataset.place`, land); assert.equal(await p.run(`((a,b)=>a.left>=b.left-1&&a.right<=b.right+1)(document.querySelector('.places [aria-pressed=true]').getBoundingClientRect(),document.querySelector('.places').getBoundingClientRect())`), true, 'the open folder on the shelf'); await shot('beside-shelf');
    await post('folders/move', {ids: [id(8)], to: null}); for (const n of [5, 6, 7]) await post('folders/move', {ids: [id(n)], to: more[n - 5]}); await says(`Object.keys(data.spread?.['${id(5)}']??{}).length`, 4); await look(8); await p.click('#canvasVersions'); await p.until(`!!document.querySelector('.batch-dialog[open]')`);
    const all = `(box=>[...box.children].every(b=>{const r=b.getBoundingClientRect(),q=box.closest('dialog').getBoundingClientRect();return r.left>=q.left&&r.right<=q.right&&b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})&&box.children.length)(document.querySelector('.batch-places'))`; assert.equal(await p.run(all), 4, 'every place can be pressed'); await tidy('a group in four places'); await shot('beside-places'); await phones('a group in four places');
    await p.click('.batch-card .batch-pick input'); await p.click('.batch-places button:nth-child(2)'); await p.click('.batch-card .batch-pick input'); await says(text('.batch-line p'), '已選 2 張，1 張在別的地方'); await p.click('[data-batch-focus=compare]'); await p.until(`document.querySelector('#compareDialog').open`); assert.match(await p.run(`[${text('#compareLeft')},${text('#compareRight')}].sort().join()`), /^成品 · 版本 1 .*,挑過的人物照片 · 版本 1 /); await p.key('Escape', 27); await p.run(`document.querySelector('.batch-dialog')?.close()`);
    // A job ends while a folder is open and the list shows what is being done: the list goes where the new picture is.
    await p.size(1366, 768); await post('folders/move', {ids: [id(4), id(12)], to: land}); await control({steps_delay: .15}); await p.run('clearRefs(true);save()'); await send('a silver train'); await p.until('!!data.active'); await go(land); await p.pick('#filter', 'active'); await says(cards, '', 'the folder draws nothing'); await control({steps_delay: .01}); await says(`data.jobs[0].status`, 'done'); await says(text('.places [aria-pressed=true] .folder-name'), '成品'); await says(`${cards}.split(',')[0].length>9`, true, 'the new one is listed');
    // The page is loaded again. What lies in a closed folder still counts: what was asked for last, and the second drawing.
    await post('archive', {ids: [await p.run('data.jobs[0].id')], archive: true}); await says('data.jobs.length', 12); await p.go(HOME); await p.until(`data.jobs.some(j=>j.id==='${id(12)}')`, 'the newest ones of the folders are known'); await look(3); await sleep(300); assert.equal(await p.run(shown('#canvasRedraw')), false, 'it was drawn a second time already'); await p.run(`prompt.value='';prompt.focus()`); await p.key('ArrowUp', 38); await says('prompt.value', 'picture 12 end');
    // A phone: a long name does not make the menu wider than the screen, and after a pull the same folder is open.
    const long = (await post('folders', {name: '客戶甲的海報與名片第二次修改後的最後一版再改一次'})).id; await post('folders/move', {ids: [id(11)], to: long}); await p.run(`prompt.value='';save()`); await p.phone(390, 844); await p.go(HOME); await look(10); await p.click('#intoMenu summary'); await p.until(shown('#folderDeed'));
    for (const [w, h] of PHONES) { await p.phone(w, h); await sleep(120); assert.deepEqual(await p.run(`(e=>{const r=e.getBoundingClientRect();return [r.left>=0,r.right<=innerWidth,e.scrollWidth<=e.clientWidth]})(document.querySelector('#folderDeed').parentElement)`), [true, true, true], 'the menu on ' + w); await tidy('a long name in the menu'); await shot('beside-long-' + w); } await p.phone(390, 844); await p.key('Escape', 27);
    await p.run(`document.querySelector('#intoMenu').open=false`); await p.click('#historyToggle'); await p.until(shown('#history')); await p.click('#gallery'); await p.until(open); await p.click(`#folderDialog [data-place="${land}"]`); await says(cards, '12,4'); await p.run('window.before=1');
    const {touch} = fingersOf(p); await touch('touchStart', [195, 400]); for (let i = 1; i <= 12; i++) { await touch('touchMove', [195, 400 + i * 20]); await sleep(35); } await touch('touchEnd'); await says(shown('#history'), false, 'a pull closes the list, and does not load the page again'); assert.equal(await p.run('window.before'), 1); await p.click('#historyToggle'); await says(shown('#history'), true); await says(cards, '12,4', 'the same folder'); await p.touch(false); await p.size(1366, 768);
  },
  async dialogs() {
    await p.click('#exampleMenu summary');
    await tidy('more');
    await p.key('Escape', 27);
    await p.click('#artMenu summary');
    await tidy('art styles');
    await p.click('#styleOpen');
    await p.until(`document.querySelector('#styleDialog').open`);
    await tidy('styles');
    await p.run(`(()=>{const c=document.querySelector('#styleChoice');c.selectedIndex=Math.min(2,c.options.length-1);c.dispatchEvent(new Event('change'))})()`);
    await sleep(100);
    await tidy('one style');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#styleDialog,#styleDialog *')].filter(e=>e.checkVisibility()&&/auto|scroll/.test(getComputedStyle(e).overflowY)&&e.scrollHeight>e.clientHeight+1).map(e=>e.className||e.id).filter(n=>n!=='style-editor')`), [], 'one scroll area');
    await p.click('#styleClose');
    assert.equal(await p.run(`document.querySelector('#styleDialog').open`), false);
    await p.click('#settingsOpen');
    for (const id of ['drawBox', 'modelBox', 'backupBox', 'settingsMore']) { await group(id); await tidy('settings: ' + id); }
    await p.key('Escape', 27);
    await p.click('#wayCard'); await p.until(shown('#isleCard'), 'the page of the card'); await isle.press('rare');
    await tidy('graphics card');
    if (process.platform === 'win32') await p.until(`/[0-9]/.test(${text('#ramReadout')})`, 'the memory of the computer is shown');
    assert.equal(await p.run(text('#runtimeQueue')), '本工作台目前沒有工作');
    // The open page reads the card once per second. Two readings never run at the same time, and the seconds go on without an answer.
    await p.run(`(()=>{const real=window.fetch;window.reads=0;window.going=0;window.most=0;window.late=0;window.card=null;window.fetch=async(u,...r)=>{
      if(u==='/api/steps')window.plans=(window.plans??0)+1;if(u!=='/api/gpu-status')return real(u,...r);reads++;going++;most=Math.max(most,going);
      try{const a=await real(u,...r),x=await a.json();if(late)await new Promise(f=>setTimeout(f,late));return Response.json({...x,gpu:x.gpu&&{...x.gpu,util:3},lease:window.card??x.lease});}finally{going--;}};})()`);
    const watched = async seconds => { const times = new Set(), before = await p.run(`reads`); for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(100)) times.add(await p.run(text('#runtimeTime'))); return [times.size, await p.run(`reads`) - before]; };
    const [times, reads] = await watched(6);
    assert.ok(times >= 5 && times <= 8 && reads >= 5 && reads <= 7, `${times} times and ${reads} readings in 6 s`);
    assert.equal(await p.run(`[${text('#leaseLine')},${text('#leaseModel')}].join('|')`), '顯卡空閒|');
    const other = {state: 'busy', environment: 'test', mine: false, task: 'vision', label: '讀圖', model: 'Qwen4', use: '看圖', seconds: 57, waiting: []}, card = value => p.run(`window.card=${JSON.stringify(value)}`);
    const below = `document.querySelector('#isleCard .meters').getBoundingClientRect().top`, place = await p.run(below);
    assert.equal(await p.run(text('#sizenote')), '1920 × 1080');
    await card(other); await p.until(`${text('#leaseModel')}==='模型：Qwen4（看圖）'`, 'the model of the other workbench'); await tidy('the card of another workbench');
    assert.match(await p.run(text('#leaseLine')), /^顯卡由「test」環境使用中（讀圖，已 5[78] 秒）$/);
    await p.run(`window.late=4000`); const started = await p.run(`reads`); await p.until(`/已 1 分 0[01] 秒/.test(${text('#leaseLine')})`, 'the seconds go on while the answer is late', 6000);
    assert.ok(await p.run(`reads`) - started <= 2 && await p.run('most') === 1, 'one reading at a time');
    assert.equal(await p.run(below), place, 'the figures stay where they are');
    await p.run(`window.late=0`); await card({...other, model: undefined, use: undefined}); await p.until(`${text('#leaseModel')}==='那邊沒有寫是哪個模型，不影響畫圖'`, 'another program does not have to name it', 8000);
    await card({...other, state: 'warm', task: 'warm', use: null}); await p.until(`${text('#leaseModel')}==='模型：Qwen4'`, 'a model that is only kept'); assert.equal(await p.run(below), place);
    await p.run(`window.plans=0`); await card({...other, mine: true, task: 'chat'}); await p.until(`plans>0`, 'the steps are asked for again when the card changes');
    await card(null); await p.until(`${text('#leaseLine')}==='顯卡空閒'&&plans>1`);
    await p.press(20, 600); await p.until(`!${shown('#isleSheet')}`, 'a press beside it closes the page'); await p.key('Escape', 27);
    await sleep(1100); const [, closed] = await watched(5);
    assert.ok(closed <= 1, `${closed} readings in 5 s while it is closed`);
    // The sign at the top tells who has the card, and its page has the way to a training.
    const pill = async (value, words) => { await card(value); await p.until(`(metricsNext=0,void refreshHardware(),${shown('#runtimeOpen')}&&${text('#runtimeState')}.includes(${JSON.stringify(words)}))`, 'the pill says ' + words); };
    await pill(other, '「test」環境使用中（讀圖'); await tidy('the pill');
    assert.equal(await p.run(`document.querySelector('#runtimeOpen').getAttribute('aria-label')`), '顯卡使用中，打開詳細');
    await isle.open(); assert.match(await p.run(text('#leaseLine')), /「test」環境使用中（讀圖/); await tidy('the page of the card'); await isle.shut();
    await pill({...other, mine: true, label: '讀圖'}, '本工作台使用中（讀圖'); await isle.open(); assert.equal(await p.run(text('#isleFoot')), '', 'no training runs, so there is no way to one'); await isle.shut();
    await pill({...other, mine: true, task: 'train', label: '訓練畫風'}, '本工作台使用中（訓練畫風'); await isle.open(); assert.equal(await p.run(text('#isleFoot .main')), '打開訓練視窗');
    await isle.press('train'); await p.until(`document.querySelector('#trainDialog').open`, 'the window of the training'); await shut();
    await card(null); await p.until(`(metricsNext=0,void refreshHardware(),${isle.rest}&&${isle.says}==='顯卡空閒')`, 'the sign says when nothing works');
    await p.click('#historyToggle');
    await p.click('#keys');
    await tidy('keys');
    await p.key('Escape', 27);
  },
  // Every window closes with a press beside it, and on a phone with a pull downwards. What was typed there is kept.
  async bring() {
    // Finished pictures, also old ones, go into the conversation: from the canvas, from the large view, and from the library.
    const tiles = `document.querySelectorAll('#talkPictures .ref.has-file').length`, open = shown('#talk'), there = n => p.until(`${tiles}===${n}&&!document.querySelector('#talkPictures .is-coming')`, n + ' pictures wait for the question');
    for (const words of ['a red kite', 'a stone well', 'a paper boat']) await make(words);
    await p.click('#deeds>summary'); await tidy('what can be done with a picture'); await p.click('#deedTalk'); await p.until(open); await there(1);
    // From the conversation to the library and back, with a search between.
    const choose = async () => { await p.click('#talkAdd>summary'); await p.click('#talkLibrary'); await p.until(shown('#bulkTalk')); };
    await choose(); assert.deepEqual(await p.run(`[${shown('#bulkAction')},${text('#manage')},document.querySelector('#bulkTalk').disabled]`), [false, '取消', true]); await tidy('pictures to choose');
    await p.type('#search', 'kite'); await p.until(`document.querySelectorAll('#jobs .job').length===1`); await p.click('#jobs .select-hit'); await p.type('#search', ''); await p.until(`document.querySelectorAll('#jobs .job').length===3`);
    await p.click('#jobs .job:nth-child(2) .select-hit'); await p.until(`${text('#selectedCount')}==='已選 2 筆'`); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'bring-library.png'));
    await p.click('#bulkTalk'); await p.until(open); await there(3); assert.deepEqual(await p.run(`[managing,selected.size,${shown('#history')}]`), [false, 0, false]);
    // Leaving without a choice changes nothing, and the library is as it was.
    await choose(); await p.click('#manage'); await p.click('#historyClose'); await p.until(open); assert.equal(await p.run(tiles), 3);
    await choose(); await p.click('#historyClose'); await p.click('#historyToggle'); await p.until(shown('#history')); assert.deepEqual(await p.run(`[managing,${shown('#bulkbar')},document.querySelector('#history').classList.contains('for-talk')]`), [false, false, false]);
    // From the library, when several are chosen there. What was not drawn has no picture.
    await control({fail: true}).catch(() => {}); await p.click('#manage'); await p.click('#jobs .job:nth-child(1) .select-hit'); assert.deepEqual(await p.run(`[${shown('#bulkTalk')},${shown('#bulkAction')}]`), [true, true]); await p.click('#bulkTalk'); await there(4);
    await control({fail: false}).catch(() => {});
    // The question takes them along.
    await p.type('#talkText', 'which one is red?'); await p.key('Enter', 13); await p.until(`document.querySelectorAll('.turn:last-child .asked-pictures button,.turn:last-child .asked-pictures img').length>=4`, 'the pictures stand with the question'); await p.until(`${text('#talkSend')}==='送出'`, 'the answer', 30000);
    // The phone: from the picture, and from the large view.
    for (const [w, h] of [[390, 844], [320, 568], [844, 390]]) {
      await p.phone(w, h); if (await p.run(open)) await p.run(`document.querySelector('#talkClose').click()`);
      await p.run('studio.make(false)'); await p.click('#deeds>summary'); await tidy(`the menu at ${w}x${h}`); await p.click('#deedTalk'); await there(1); await sleep(200); await tidy(`a picture for the question at ${w}x${h}`); await phones(`a picture for the question at ${w}x${h}`); await p.phone(w, h);
      await choose(); await tidy(`pictures to choose at ${w}x${h}`); await phones(`pictures to choose at ${w}x${h}`); await p.phone(w, h);
      if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `bring-${w}.png`));
      await p.click('#jobs .job:nth-child(3) .select-hit'); await p.click('#bulkTalk'); await there(2);
      for (let n = 0; n < 2; n++) await p.run(`document.querySelector('#talkPictures .ref-remove').click()`); await p.run(`document.querySelector('#talkClose').click()`);
    }
    await p.phone(390, 844); await p.run(`document.querySelector('#canvasLarge').click()`); await p.until(`document.querySelector('#imagePreview').open`); await touched(); await p.click('#imagePreviewMenu summary'); await sleep(150); await tidy('more in the large view'); await p.click('#previewTalk'); await p.until(open); await there(1);
    // On a phone it goes away with a pull downwards, and what waits for the question is there again.
    await sleep(350); const [x, y] = await p.run(`(r=>[r.left+r.width/2,r.top+20])(document.querySelector('#talk').getBoundingClientRect())`), hand = fingersOf(p); await hand.push([x, y], [x, y + 240]); await p.until(`!${open}`, 'a pull closes the conversation'); await p.click('#moreOpen'); await p.click('#talkOpen'); await p.until(open); await there(1);
  },
  async outdated() {
    // The workbench has another page to give than the one that is open, as after an update or with a new model. The words stay.
    await control({steps_delay: 0}); await make('one'); const own = await p.run('PAGE.page'); assert.match(own, /^\w{12}$/); assert.equal(await p.run(shown('#undoArchive')), false, 'nothing to say yet');
    for (const [w, h] of [[390, 844], [0, 0]]) {
      if (w) await p.phone(w, h); else { await p.touch(false); await p.size(1440, 900); }
      await p.run(`PAGE.page='from-before'`); await make('another'); await p.until(`${text('#toastText')}.startsWith('工作台更新過了')&&document.querySelector('#undoArchive').checkVisibility()`, 'it says so'); assert.equal(await p.run(text('#undoLabel')), '重新載入');
      await tidy('an old page'); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `outdated-${w || 1440}.png`));
      await p.run(`hideToast();document.dispatchEvent(new Event('visibilitychange'))`); await p.until(`document.querySelector('#undoArchive').checkVisibility()`, 'and again to somebody who comes back');
      await p.type('#prompt', 'words that are not sent'); await p.run(`document.dispatchEvent(new Event('visibilitychange'))`); await p.click('#undoArchive');
      await p.until(`document.readyState==='complete'&&PAGE.page==='${own}'&&typeof data==='object'&&data.jobs.length>0`, 'the new page'); assert.equal(await p.run(`document.querySelector('#prompt').value`), 'words that are not sent'); await p.type('#prompt', '');
    }
  },
  // Names that begin the same way must be told apart, in the open list and where only one line is free.
  async endings() {
    const same = 'Muse-Glimmer-1.5-30B-Uncensored-STQ-', a = same + '2.50bpw', b = same + '3.00bpw';
    const shot = async name => { if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, name + '.png')); };
    for (const [w, h] of [[390, 844], [320, 568], [1366, 768]]) {
      if (w < 800) await p.phone(w, h); else { await p.touch(false); await p.size(w, h); }
      await p.run(`document.querySelector('#talkOpen').click()`); await p.until(shown('.talk-hello')); await p.run(`(n=>{HELPERS['basalt:a']=n[0];HELPERS['basalt:b']=n[1];const m=document.querySelector('#talkModel');m.replaceChildren(...n.map((x,i)=>nameOption(x,'basalt:'+'ab'[i])));m.hidden=false;})(${JSON.stringify([a, b])})`); await p.until(shown('#talkModel'), 'the menu of the models'); await sleep(300);
      const labels = await p.run(`[...document.querySelector('#talkModel').options].map(o=>[o.textContent,o.label])`);
      assert.deepEqual(labels.map(x => x[0]), [a, b]); assert.ok(labels.every(([all, one]) => one.length < all.length && one.endsWith(all.slice(-7))), 'closed it keeps the end: ' + JSON.stringify(labels));
      await p.click('#talkModel'); await sleep(350); await shot('names-open-' + w);
      const open = await p.run(`[...document.querySelector('#talkModel').options].map(o=>{const r=o.getBoundingClientRect();return [r.left>=0,r.right<=innerWidth,o.scrollWidth<=o.clientWidth+1,r.height>0,o.label===o.textContent];})`);
      assert.ok(open.flat().every(Boolean), 'the whole name is in the list at ' + w + ': ' + JSON.stringify(open)); await p.key('Escape', 27); await sleep(200); assert.ok((await p.run(`document.querySelector('#talkModel').selectedOptions[0].label`)).includes('…'), 'closed again it is short'); await shot('names-closed-' + w);
      await p.run(`document.querySelector('#talkClose')?.click()`); await sleep(200);
      const ends = await p.run(`(()=>{const box=document.createElement('div');box.style.cssText='position:fixed;top:0;left:0;width:150px;z-index:99';const s=nameEnds(document.createElement('span'),${JSON.stringify(b)});box.append(s);document.body.append(box);const r=s.lastChild.getBoundingClientRect(),out=[s.textContent,r.right<=150.5,r.width>20,s.lastChild.textContent];box.remove();return out;})()`);
      assert.deepEqual(ends, [b, true, true, b.slice(-8)]);
    }
  },
  async number() {
    await control({steps_delay: 0}); for (const words of ['one', 'two', 'three', 'four', 'five', 'six', 'seven']) await make(words);
    await p.click('#canvasEdit'); for (const words of ['a blue scarf', 'at night']) await make(words);
    // How many there are stands on the picture itself among all pictures, without a pointer, on every screen.
    for (const [w, h] of [[390, 844], [844, 390], null].map(x => x ?? [0, 0])) {
      if (w) await p.phone(w, h); else { await p.touch(false); await p.size(1440, 900); } await p.run(`studio.show(data.jobs[0])`); await p.run(`(b=>b.checkVisibility()&&b.click())(document.querySelector('#toWall'))`); await p.until(`document.querySelector('#desktop').classList.contains('wall')`); await sleep(350);
      const big = `(b=>{const r=b.getBoundingClientRect(),f=document.querySelector('#canvasFrame').getBoundingClientRect();return [b.checkVisibility({opacityProperty:true,visibilityProperty:true}),b.textContent,r.left>f.left&&r.right<=f.right&&r.top>=f.top,document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===b];})(document.querySelector('#bigCount'))`;
      assert.deepEqual(await p.run(big), [true, '3 / 3', true, true], `the number on the large one at ${w}x${h}`); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `number-large-${w}x${h}.png`));
      await tidy('the number'); if (w) { await p.run(`document.querySelector('#toWall').hidden||0;studio.show(data.jobs[0])`); await p.until(`!document.querySelector('#desktop').classList.contains('wall')`); await sleep(300); assert.deepEqual(await p.run(big), [true, '3 / 3', true, true], `beside one picture at ${w}x${h}`); await p.run(`studio.show(data.jobs[2])`); await p.until(`document.querySelector('#bigCount').textContent==='1 / 3'`, 'the oldest one is the first'); await p.click('#canvasLarge'); await p.until(`imagePreview.open`); await sleep(300); const lone = `(t=>[t.checkVisibility(),t.textContent])(document.querySelector('#previewTurn'))`; assert.deepEqual(await p.run(lone), [true, '1 / 3'], `alone on the screen at ${w}x${h}`); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `turn-${w}x${h}.png`)); await p.run(`imagePreview.classList.remove('bare')`); assert.deepEqual(await p.run(`[document.querySelector('#previewTurn').checkVisibility(),document.querySelector('#imagePreviewSize').textContent.endsWith('這組 1 / 3')]`), [false, true], 'the line above says it'); await tidy('the turn in the line above'); await p.run(`imagePreview.close();studio.show(data.jobs[0])`); await p.until(`document.querySelector('#bigCount').textContent==='3 / 3'`); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `number-one-${w}x${h}.png`)); await p.click('#bigCount'); await p.until(`document.querySelectorAll('.batch-dialog[open] .batch-card').length===3`, 'a press shows all of them'); await p.run(`document.querySelector('.batch-dialog').close()`); await p.run(`document.querySelector('#toWall').click()`); }
    }
    // After another picture the group stands among the small ones.
    await p.phone(390, 844); await p.run(`document.querySelector('#newPicture').click()`); await make('eight');
    for (const [w, h] of [[390, 844], [844, 390], [0, 0]]) {
      if (w) await p.phone(w, h); else { await p.touch(false); await p.size(1440, 900); } await p.run(`(b=>b.checkVisibility()&&b.click())(document.querySelector('#toWall'))`); await p.until(`document.querySelector('#desktop').classList.contains('wall')`); await sleep(350);
      assert.equal(await p.run(`document.querySelector('#bigCount').checkVisibility()`), false, 'one that stands alone has no number');
      assert.deepEqual(await p.run(`[...document.querySelectorAll('#reel .tile-count')].filter(c=>c.checkVisibility({opacityProperty:true})).map(c=>{const r=c.getBoundingClientRect(),t=c.parentElement.getBoundingClientRect();return [c.textContent,getComputedStyle(c).opacity,r.width>=20&&r.left>t.left&&r.right<=t.right&&r.top>=t.top];})`), [['3', '1', true]], `the number at ${w}x${h}`);
      if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `number-${w}x${h}.png`));
    }
  },
  // All the words of a picture, wherever they are unfolded: one finger gets to the last one and back, and closes nothing on the way.
  whole: () => flows.words1([[390, 844]]), wholesmall: () => flows.words1([[360, 640]]), wholeturned: () => flows.words1([[844, 390]]),
  async words1(sizes) {
    const touch = (type, ...points) => p.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y], id) => ({x, y, id}))});
    const middle = e => p.run(`(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector(${JSON.stringify(e)}).getBoundingClientRect())`), tap = async e => { const spot = await middle(e); await touch('touchStart', spot); await touch('touchEnd'); await sleep(250); };
    const push = async ([x, y], by) => { await touch('touchStart', [x, y]); for (let i = 1; i <= 10; i++) { await touch('touchMove', [x, y + by * i / 10]); await sleep(16); } await sleep(60); await touch('touchEnd'); await sleep(200); };
    // Is the first or the last letter in sight, and nothing over it?
    const seen = (words, last) => `(()=>{const all=document.createTreeWalker(document.querySelector(${JSON.stringify(words)}),4),nodes=[];while(all.nextNode())if(all.currentNode.data.trim())nodes.push(all.currentNode);const n=${last}?nodes.at(-1):nodes[0],r=document.createRange(),i=${last}?n.data.trimEnd().length-1:n.data.length-n.data.trimStart().length;r.setStart(n,i);r.setEnd(n,i+1);const b=r.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;return y>0&&y<innerHeight&&!!document.elementFromPoint(x,y)?.closest(${JSON.stringify(words)});})()`;
    const spot = words => p.run(`(()=>{let n=document.querySelector(${JSON.stringify(words)});while(n!==document.body&&!(/auto|scroll/.test(getComputedStyle(n).overflowY)&&n.scrollHeight>n.clientHeight+1))n=n.parentElement;const r=n.getBoundingClientRect(),a=Math.max(0,r.top),z=Math.min(innerHeight,r.bottom);return [r.x+r.width/2,(a+z)/2,z-a,n.scrollTop];})()`); // the middle of what scrolls these words
    const reads = async (words, open, where) => {
      const [x, y, high] = await spot(words), by = Math.min(high * .5, 400), found = [], closed = async () => !await p.run(open);
      for (const [last, way, says] of [[true, -1, 'the end is never seen'], [false, 1, 'the beginning does not come back']]) {
        for (let before = NaN, at = 0; !await p.run(seen(words, last)) && !await closed() && at !== before;) { before = (await spot(words))[3]; await push([x, y - way * by / 2], way * by); if (await closed()) break; at = (await spot(words))[3]; }
        if (await closed()) { found.push('it closed'); break; } if (!await p.run(seen(words, last))) found.push(says);
      }
      if (found.length) wrong.push(where + ': ' + found.join(', '));
    };
    const see = async name => { if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `whole-${name.replaceAll(' ', '-')}.png`)); };
    const wrong = []; const long = '清晨的老街剛下過雨，石板路面映著兩側木造店家的暖黃燈光。一位穿深藍色風衣的女子撐著透明雨傘走在畫面右側。'.repeat(20);
    if (!await p.run('writeDetails.checked')) await p.run('writeDetails.click()');
    await make('一碗拉麵'); await control({steps_delay: 0});
    const lengthen = `for(const j of d?.jobs??[])if(j.options?.expanded&&j.prompt.length<900){j.options.typed??=j.prompt;j.prompt=${JSON.stringify(long)};}`;
    await p.run(`{const real=JSON.parse;JSON.parse=(...a)=>{const d=real(...a);${lengthen}return d;};const json=Response.prototype.json;Response.prototype.json=async function(){const d=await json.call(this);${lengthen}return d;};const d=data;${lengthen}}`); assert.ok(await p.run(`data.jobs[0].prompt.length`) > 900);
    for (const [w, h] of sizes) {
      const at = ` at ${w}x${h}`; await p.phone(w, h); await sleep(300);
      const fresh = () => p.run(`studio.show(data.jobs[0])`);
      await fresh(); if (!await p.run(shown('#aboutMore'))) await p.run(`document.querySelector('#aboutWords').click()`); else await tap('#aboutMore'); await p.until(`about.isOpen()`); await reads('#aboutWords', 'about.isOpen()', 'the words of the picture' + at); await see('about' + at); await p.run('about.close()');
      await p.run(`openImagePreview(data.jobs[0],null)`); await p.until(shown('#previewMore')); if (await p.run(text('#previewMore')) === '全文') await tap('#previewMore'); if (!await p.run(`document.querySelector('#previewWords').classList.contains('open')`)) { wrong.push('a press on 全文 of the large picture opens nothing' + at); await see('stuck' + at); await p.run(`document.querySelector('#previewMore').click()`); } await see('preview' + at); await reads('#previewWords', `document.querySelector('#imagePreview').open`, 'the large picture' + at); await p.run(`document.querySelector('#imagePreview').close()`);
      await p.run(`studio.info(true);document.querySelector('#infoSent').open=true`); await p.until(shown('#infoPrompt')); await see('info' + at); await reads('#infoPrompt', `!document.querySelector('#info').hidden`, 'the panel' + at); await p.click('#infoWords'); await p.until(`document.querySelector('#wordsDialog').open`); await p.run(`document.querySelector('#wordsList>section:nth-child(2) .text-action').click()`); await reads('#wordsList>section:nth-child(2) .words-text', `document.querySelector('#wordsDialog').open`, 'the window of the words' + at); await p.run(`document.querySelector('#wordsDialog').close();studio.info(false)`);
    }
    // Also while the picture is drawn, on the page of the island.
    await control({steps_delay: 1.5}); await p.run(`studio.make(true)`); await send('兩碗拉麵'); await p.until(`!!data.active&&data.jobs[0].options.expanded&&data.jobs[0].step>0`);
    for (const [w, h] of sizes) { const at = ` at ${w}x${h}`; await p.phone(w, h); await isle.open(); await isle.press('sent'); await p.until(`!!document.querySelector('.i-sent')?.checkVisibility()`); await see('island' + at); await reads('.i-sent', `!document.querySelector('#isleSheet').hidden`, 'the page of the island' + at); await isle.shut(); }
    await control({steps_delay: 0});
    assert.deepEqual(wrong, []);
  },
  async words() {
    // The words of a picture: what was typed, what was written from it, and both. Each can be copied, or put into the box.
    const box = `document.querySelector('#prompt').value`, opened = `document.querySelector('#wordsDialog').open`, names = `[...document.querySelectorAll('#wordsList h3')].map(x=>x.textContent)`;
    const row = (n, part) => `#wordsList>section:nth-child(${n}) ${part}`, last = 'data.jobs[0]', both = `${last}.options.typed+'\\n\\n'+${last}.prompt`;
    await p.run(`navigator.clipboard.writeText=async t=>{window.copied=t}`);
    if (!await p.run('writeDetails.checked')) await p.run('writeDetails.click()');
    await make('一碗拉麵');
    assert.equal(await p.run(`${last}.options.expanded&&${last}.prompt!==${last}.options.typed`), true, 'it was written further');
    const see = async () => { if (!await p.run(shown('#info'))) await p.click('#canvasInfo'); await p.until(shown('#infoWords')); await p.click('#infoWords'); await p.until(opened); };
    await see(); assert.deepEqual(await p.run(names), ['你寫的', '補寫後的', '兩段一起']); await tidy('words'); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'words-desktop.png'));
    for (const [n, what] of [[1, `${last}.options.typed`], [2, `${last}.prompt`], [3, both]]) { await p.click(row(n, '.inline-icon')); await p.until(`window.copied===${what}`, 'copy ' + n); }
    assert.equal(await p.run(opened), true, 'a copy leaves the window where it is'); assert.equal(await p.run(box), '');
    assert.equal(await p.run(shown('#wordsAfterRow')), false, 'an empty box has nothing to go after');
    // The written words are drawn as they are. One's own words are written further, as they were the first time.
    await p.click(row(2, '.words-put')); assert.deepEqual(await p.run(`[${opened},${box}===${last}.prompt,wantsDetails()]`), [false, true, false]);
    await p.click('#undoArchive'); assert.equal(await p.run(box), '', 'and it can be taken back');
    await see(); await p.click(row(1, '.words-put')); assert.deepEqual(await p.run(`[${box},wantsDetails()]`), ['一碗拉麵', true]);
    // With something in the box it can go behind it.
    await p.type('#prompt', 'a wooden table'); await see(); assert.equal(await p.run(shown('#wordsAfterRow')), true);
    assert.equal(await p.run(text(row(3, '.words-put'))), '放進輸入框'); await p.click('#wordsAfter'); assert.equal(await p.run(text(row(3, '.words-put'))), '接在後面');
    await p.click(row(3, '.words-put')); assert.deepEqual(await p.run(`[${box}==='a wooden table\\n'+${both},wantsDetails()]`), [true, false]);
    // An edit: its own words, and those of the picture before it.
    await p.type('#prompt', ''); await p.click('#canvasEdit'); await p.until(shown('#modePicture')); await make('a blue bowl');
    await see(); assert.deepEqual(await p.run(names), ['你寫的']); await p.click('#wordsSteps summary');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#wordsBefore h3')].map(x=>x.textContent)`), ['原圖，你寫的', '原圖，補寫後的']); await tidy('words of the steps before');
    await p.click('#wordsBefore section:nth-child(1) .words-put'); assert.equal(await p.run(box), '一碗拉麵');
    // The phone: from the picture, and from the large picture, to the page where one writes.
    for (const [w, h] of [[390, 844], [320, 568], [844, 390]]) {
      await p.phone(w, h); await p.run(`studio.show(data.jobs.at(-1));document.querySelector('#prompt').value='';count()`); await p.until(shown('#about')); await p.click('#aboutMore'); await p.until(shown('#aboutCopy'));
      await p.click('#aboutCopy'); await p.until(opened); await sleep(250); await tidy(`words ${w}x${h}`); await phones(`words ${w}x${h}`); await p.phone(w, h);
      if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `words-${w}.png`));
      await p.click(row(1, '.words-put')); await p.until(`!${opened}&&studio.home()&&${shown('#prompt')}`, 'the page to write on'); assert.equal(await p.run(box), '一碗拉麵');
      assert.notEqual(await p.run('document.activeElement.id'), 'prompt', 'the keyboard waits');
      await p.click('#homeRow>.sq'); await p.until(shown('#about'));
      // One text alone is copied at once. There is nothing to choose.
      await p.run(`studio.show(data.jobs[0])`); if (!await p.run(shown('#aboutCopy'))) await p.click('#aboutWords'); await p.until(shown('#aboutCopy')); await p.run(`window.copied=''`); await p.click('#aboutCopy'); await p.until(`window.copied==='a blue bowl'`); assert.equal(await p.run(opened), false);
    }
    await p.phone(390, 844); await p.click('#canvasLarge').catch(() => p.run(`document.querySelector('#canvasLarge').click()`)); await p.until(`document.querySelector('#imagePreview').open`); await touched(); await p.until(shown('#previewCopy')); await p.click('#previewCopy'); await p.until(opened);
    await sleep(250); await p.click(row(1, '.words-put')); await p.until(`!document.querySelector('dialog[open]')&&!studio.home()&&${shown('#backToLook')}`, 'both windows are gone, and the words of a change are at its picture');
  },
  async diagnose() {
    // A group in which one edit changed nothing and one failed goes into a conversation of its own. The answer has new words, with the picture to go on from.
    const model = values => control(values, ollama).then(r => r.json()), look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'diagnose-' + name + '.png')); } };
    const open = `document.querySelector('#diagnoseDialog').open`, tile = (n, part) => `#diagnosePictures .exhibit:nth-child(${n}) .exhibit-${part}`, names = `[...document.querySelectorAll('.exhibit-words b')].map(b=>b.textContent)`, box = `document.querySelector('#prompt').value`;
    const size = text('#diagnoseSize span'), hint = text('#diagnoseHint'), ready = `${text('#talkSend')}==='送出'`, turn = part => `document.querySelector('.turn:last-child ${part}')`;
    const wish = '把左邊天空的紅色風箏放大，佔滿天空的左半邊，石橋維持原本的樣子', block = (base, words = wish) => '\n\n```\n底圖：' + base + '\n' + words + '\n```';
    const said = '主要原因：「大一點」太含糊，模型照抄了底圖。\n\n1. 版本 2：風箏放大，沒有，看到的風箏和版本 1 一樣大。\n2. 版本 3：到晚上，有。\n\n設定：步數改成完整，數量會比較準。';
    // Four versions: a picture, an edit that changed nothing, one at night, and one that was not drawn.
    await make('a red kite over a stone bridge'); await p.click('#canvasEdit');
    await control({mode: 'same'}); await make('風箏大一點'); await control({mode: 'ok'}); await make('改成晚上');
    await control({mode: 'oom'}); await send('風箏再大一點'); await p.until(`!data.active&&data.jobs[0].status==='failed'`, 'one edit fails'); await control({mode: 'ok'}); await p.type('#prompt', 'my own draft');
    const [failed, night, same, first] = await p.run(`data.jobs.map(j=>j.id)`), family = await p.run(`familyOf(data.jobs[0])`); await p.run(`studio.show(data.jobs[1])`);
    // The window: all versions with their numbers, the one that is looked at, and why one has no picture.
    await p.size(1440, 900); await p.click('#deeds>summary'); await p.until(shown('#canvasDiagnose')); await tidy('the diagnosis in the menu of the picture'); await look('menu-desktop');
    await p.click('#canvasDiagnose'); await p.until(open); assert.deepEqual(await p.run(names), ['版本 1', '版本 2', '版本 3 · 目前', '版本 4']);
    await p.key('Escape', 27); await p.until(`!${open}`); await p.until(`document.activeElement.parentElement?.id==='deeds'&&!document.querySelector('#deeds').open`, 'the way back leads to the menu', 3000); await p.click('#canvasDiagnose'); await p.until(open);
    assert.deepEqual(await p.run(`[${text(tile(4, 'words span'))},document.querySelector('${tile(4, 'picture')}').nodeName,${text('#diagnoseTitle')},document.querySelector('#diagnoseWay').hidden]`), ['風箏再大一點', 'DIV', '診斷這組圖', false]);
    await tidy('the window of the diagnosis'); await weights('the window of the diagnosis'); await look('window-desktop');
    // A press marks a favourite. That is the star of the history, and it goes when the mark is taken back.
    const star = id => `!!data.jobs.find(j=>j.id==='${id}').starred`; await p.click(tile(2, 'picture')); await p.until(star(same), 'the mark is the star'); await p.click(tile(2, 'picture')); await p.until(`!${star(same)}`, 'and it goes again');
    await p.click(tile(1, 'picture')); await p.until(star(first)); assert.equal(await p.run(`document.querySelector('${tile(1, 'picture')}').getAttribute('aria-pressed')`), 'true');
    // Only the way to this picture, one that stays out, and all that will be sent.
    await p.click('#diagnoseWay button:nth-child(2)'); assert.deepEqual(await p.run(names), ['版本 1', '版本 2', '版本 3 · 目前']); await p.click('#diagnoseWay button:nth-child(1)');
    await p.click(tile(3, 'drop')); assert.equal(await p.run(`document.querySelector('#diagnosePictures .exhibit:nth-child(3)').hasAttribute('data-out')`), true); await p.click('#diagnoseShow'); assert.match(await p.run(text('#diagnoseText')), /這組有 4 個版本，這裡是其中 3 個/); await p.click('#diagnoseShow'); await p.click(tile(3, 'drop'));
    await p.type('#diagnoseNote', '風箏一直沒有變大'); await p.click('#diagnoseShow'); await tidy('what will be sent'); await look('text-desktop'); const words = await p.run(text('#diagnoseText')); await p.click('#diagnoseShow');
    for (const part of ['【我最想改善的】\n風箏一直沒有變大', '【我比較喜歡的】\n版本 1', '【我正在看的】\n版本 3', '我寫的：風箏大一點', '沒有成品：沒畫成']) assert.ok(words.includes(part), part + ' in ' + words);
    // It goes out in a new conversation: three pictures with their numbers, and exactly these words.
    await model({answer: said + block('版本 1'), pace: 0, delay: .3}); await p.click('#diagnoseGo'); await p.until(`${ready}&&!!${turn('.next-step')}`, 'the new words'); const sent = (await model({})).asked;
    const plain = t => t.replace(/^工作台核對：.*\n/gm, ''); // The checks of the pictures can come in between.
    assert.deepEqual([sent.messages.map(m => m.role), sent.messages.at(-1).images.length, plain(sent.messages.at(-1).content)], [['system', 'user'], 3, plain(words)]);
    assert.deepEqual(await p.run(`[${turn('.next-step h3')}.textContent,${turn('.next-step p')}.textContent,${turn('.next-step [data-do=next]')}.textContent,${turn('.asked-card p')}.textContent]`), ['新提示詞 · 從版本 1 改', wish, '用這句改版本 1', '診斷這組 4 張\n比較喜歡：版本 1\n想改善：風箏一直沒有變大']);
    await tidy('the answer to a diagnosis'); await weights('the answer to a diagnosis'); await look('answer-desktop');
    // The words and their base go into the box together, and one press takes all of it back.
    const state = `[${box},intent,previous?.id??null,studio.current(),studio.making()]`, was = await p.run(state); assert.equal(was[4], false); await p.click('.next-step [data-do=next]'); await p.until(`${box}!=='my own draft'`); assert.deepEqual(await p.run(state), [wish, 'edit', first, first, true]);
    assert.equal(await p.run(text('#toastText')), '已放進輸入框，底圖是版本 1。還沒開始畫。'); await tidy('the new words in the box'); await look('taken-desktop'); await p.click('#undoArchive'); await p.until(`${box}==='my own draft'`); assert.deepEqual(await p.run(state), was);
    await p.click('.next-step [data-do=next]'); await p.until(`${box}!=='my own draft'`); await make('');
    assert.deepEqual(await p.run(`(j=>[j.options.previous,familyOf(j),j.options.typed??j.prompt])(data.jobs[0])`), [first, family, wish], 'it is drawn from version 1 and stays in the group');
    // While another answer is written, the diagnosis waits and then goes out by itself.
    await p.click('#talkNew'); await model({answer: '慢慢寫。'.repeat(60), pace: .02}); await p.type('#talkText', '別的問題'); await p.key('Enter', 13); await p.until(`${turn('.answer')}.textContent.length>4`);
    await p.click('#canvasDiagnose'); await p.until(open); assert.equal(await p.run(names + '.length'), 5); await p.click('#diagnoseGo'); await p.until(`${turn('.talk-fit')}.textContent.startsWith('上一題答完就送出診斷。')`, 'it waits'); await tidy('a diagnosis that waits'); await look('waits-desktop');
    await model({answer: said + '\n\n底圖：無\n\n```text\nA red kite fills the sky\n```', pace: 0}); await p.until(`${ready}&&!!${turn('.next-step')}`, 'it goes out by itself', 60000);
    assert.deepEqual(await p.run(`[${turn('.next-step h3')}.textContent,document.querySelectorAll('.turn').length]`), ['新提示詞 · 畫新圖', 1]); await p.click('.next-step [data-do=next]'); await p.until(`${box}==='A red kite fills the sky'`); assert.deepEqual(await p.run(`[intent,slots[0]]`), ['edit', null]);
    // From the window of the group, for the ones that are ticked.
    await p.run(`noctqBatchView.openVersions(data.jobs[0].id,null)`); await p.until(shown('.batch-dialog[open] [data-batch-focus=diagnose]')); assert.equal(await p.run(text('.batch-dialog[open] [data-batch-focus=diagnose]')), '診斷'); await tidy('the group with its diagnosis'); await look('group-desktop');
    for (const n of [1, 2]) await p.click(`.batch-dialog[open] .batch-card:nth-child(${n}) .batch-pick input`); assert.equal(await p.run(text('.batch-dialog[open] [data-batch-focus=diagnose]')), '診斷這 2 張');
    await p.click('.batch-dialog[open] [data-batch-focus=diagnose]'); await p.until(open); assert.equal(await p.run(`document.querySelectorAll('.exhibit[data-out]').length`), 3); await tidy('the diagnosis of two'); await p.key('Escape', 27); await p.until(`!${open}`); await p.key('Escape', 27);
    // From one that was not drawn: its menu has only the reason and the diagnosis, and the reason has the button too.
    await p.run(`studio.show(data.jobs.find(j=>j.id==='${failed}'))`); await p.click('#deeds>summary'); await p.until(shown('#canvasDiagnose')); assert.deepEqual(await p.run(deeds), ['canvasDiagnose', 'canvasInfo']); await tidy('the menu of a failure'); await look('failed-menu-desktop'); await p.click('#canvasDiagnose'); await p.until(open); assert.match(await p.run(names + '.join()'), /版本 4 · 目前/); await p.key('Escape', 27); await p.until(`!${open}`); await p.click('#canvasInfo'); await p.until(`[...document.querySelectorAll('#infoActions button')].some(b=>b.textContent==='診斷')`); await tidy('the details of a failure'); await look('failed-desktop');
    await p.run(`[...document.querySelectorAll('#infoActions button')].find(b=>b.textContent==='診斷').click()`); await p.until(open); assert.match(await p.run(names + '.join()'), /版本 4 · 目前/); await p.key('Escape', 27); await p.run('studio.info(false)');
    // A model that reads little: all words go along, fewer pictures, and the page says so. The person can put all of them back.
    await p.run(`localStorage.setItem('noctq.talkRoom',JSON.stringify({[tagOf(document.querySelector('#talkModel').value)]:{context:9000,ratio:1}}))`);
    await p.run(`studio.show(data.jobs[0])`); await p.click('#canvasDiagnose'); await p.until(open); await p.until(`/^(圖太多|圖比較多)/.test(${size})`, 'it says what has no room'); await tidy('a diagnosis with little room'); await look('small-desktop'); await p.key('Escape', 27);
    // A picture of one's own stands before the versions. The new words can begin with it again, and what is drawn stays in the group.
    await p.run(`localStorage.removeItem('noctq.talkRoom')`); await p.file('#file1', [path.join(folder, 'base.png')]); await p.until(`slots[0]?.label==='base.png'`); await make('a red scarf'); const scarf = await p.run('data.jobs[0].id');
    await model({answer: said + block('起始圖', 'a long blue scarf'), pace: 0}); await p.click('#canvasDiagnose'); await p.until(open); assert.deepEqual(await p.run(names), ['起始圖', '版本 1 · 目前']); await look('own-desktop'); await p.click('#diagnoseGo');
    await p.until(`${ready}&&${turn('.next-step h3')}?.textContent==='新提示詞 · 從起始圖改'`, 'it begins with the first picture'); const asked = (await model({})).asked.messages.at(-1); assert.equal(asked.images.length, 2); assert.match(asked.content, /0 是起始圖/);
    await p.click('.next-step [data-do=next]'); await p.until(`${box}==='a long blue scarf'`); assert.deepEqual(await p.run(`[intent,previous?.id??null,!!slots[0],!!slots[1]]`), ['edit', null, true, false]); await make('');
    assert.deepEqual(await p.run(`(j=>[familyOf(j)===familyOf(data.jobs.find(x=>x.id==='${scarf}')),j.options.previous??null,!!j.reference_url])(data.jobs[0])`), [true, null, true], 'it stays in the group'); await p.click('#canvasDiagnose'); await p.until(open); assert.deepEqual(await p.run(names), ['起始圖', '版本 1', '版本 2 · 目前']); await p.key('Escape', 27); await p.until(`!${open}`);
    // The phone: the menu of the picture, 診斷, 開始診斷, 用這句, 開始改. Five taps, and nothing to type.
    const {press, box: at} = fingersOf(p), tap = async e => { await p.run(`document.querySelector(${JSON.stringify(e)}).scrollIntoView({block:'nearest'})`); await press(await at(e)); await sleep(150); };
    for (const [w, h] of [[390, 844], [360, 640], [320, 568], [844, 390]]) {
      const all = async where => { if (w !== 390) return; await phones(where); await p.phone(w, h); }; // It goes through all sizes itself, so once is enough.
      await p.run(`localStorage.removeItem('noctq.talkRoom')`); await p.phone(w, h); await p.run(`document.querySelector('#talk').hidden||document.querySelector('#talkClose').click();studio.make(false);studio.show(data.jobs.find(j=>j.id==='${night}'))`); await p.until(shown('#deeds>summary'));
      await model({answer: said + block('版本 3'), pace: 0}); await diagnosis(tap, async () => { await p.run('hideToast()'); await tidy(`the menu at ${w}x${h}`); await look(`menu-${w}`); await all('the diagnosis in the menu'); }); await sleep(250); await tidy(`the window at ${w}x${h}`); await look(`window-${w}`); await all('the window of the diagnosis');
      await p.click('#diagnoseShow'); await tidy(`what will be sent at ${w}x${h}`); await look(`text-${w}`); await p.click('#diagnoseShow');
      await tap('#diagnoseGo'); await p.until(`${ready}&&!!${turn('.next-step')}`, 'the new words on the phone'); await sleep(200); await tidy(`the answer at ${w}x${h}`); await look(`question-${w}`);
      for (let n = 0; n < 3 && await p.run(shown('#talkDown')); n++) { assert.equal(await p.run(text('#talkDown')), '看新提示詞 ↓'); await tap('#talkDown'); } assert.equal(await p.run(shown('#talkDown')), false, 'the button of the new words is in view'); await tidy(`the new words at ${w}x${h}`); await look(`answer-${w}`); await all('the answer to a diagnosis'); await p.run(`${turn('.next-step [data-do=next]')}.scrollIntoView({block:'nearest'})`); await sleep(100);
      await tap('.next-step [data-do=next]'); await p.until(`${box}===${JSON.stringify(wish)}&&${shown('#submit')}`, 'the page to write on'); assert.deepEqual(await p.run(`[previous?.id,document.activeElement.id==='prompt']`), [night, false], 'the keyboard waits'); await tidy(`the new words in the box at ${w}x${h}`); await look(`taken-${w}`); await all('the new words in the box');
      if (w === 390) { const count = await p.run('data.jobs.length'); await tap('#submit'); await p.until(`data.jobs.length>${count}&&!data.active&&data.jobs[0].status==='done'`, 'the edit'); assert.equal(await p.run(`data.jobs[0].options.previous`), night); }
    }
    // From the large view. Its menu lies over the words, also on a turned phone, where they stand right below it.
    for (const [w, h] of [[844, 390], [390, 844]]) {
      await p.phone(w, h); await p.run(`studio.make(false);document.querySelector('#canvasLarge').click()`); await p.until(`document.querySelector('#imagePreview').open`); await touched(); await p.click('#imagePreviewMenu summary'); await sleep(150); if (w === 390) await tidy('more in the large view'); await look('large-' + w);
      assert.deepEqual(await p.run(`[...document.querySelectorAll('#imagePreviewMenu>:not(summary) :is(button,a)')].filter(b=>b.checkVisibility()).filter(b=>{const r=b.getBoundingClientRect();return !b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}).map(b=>b.id)`), [], 'nothing lies on the menu at ' + w);
      await tap('#previewDiagnose'); await p.until(open); await p.key('Escape', 27); await p.until(`!${open}`);
    }
    // Whoever closed the conversation gets to the answer with one press, and no keyboard comes up over it.
    await model({answer: said + block('版本 3'), pace: 0, delay: 1}); await diagnosis(tap); await tap('#diagnoseGo'); await p.until(`!${open}`); await tap('#talkClose'); await p.until(`${text('#toastText')}==='診斷好了。'&&${shown('#undoArchive')}`, 'it is told'); await tap('#undoArchive'); await p.until(`!document.querySelector('#talk').hidden&&!!${turn('.next-step')}`); assert.notEqual(await p.run('document.activeElement.id'), 'talkText'); await tap('#talkClose'); await model({delay: 0});
    await p.run(`noctqBatchView.openVersions(data.jobs[0].id,null)`); await p.until(shown('.batch-dialog[open] [data-batch-focus=diagnose]')); await sleep(200); await tidy('the group on the phone'); await look('group-390'); await phones('the group with its diagnosis');
  },
  async diagnose2() {
    // What gets in the way of a diagnosis: choices of before, older pictures that are not there yet, a slow line, the trash, a page that is loaded again, and a model that cannot see.
    const model = values => control(values, ollama).then(r => r.json()), look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'diagnose2-' + name + '.png')); } };
    const open = `document.querySelector('#diagnoseDialog').open`, names = `[...document.querySelectorAll('.exhibit-words b')].map(b=>b.textContent)`, tile = (n, part) => `#diagnosePictures .exhibit:nth-child(${n}) .exhibit-${part}`, flag = what => `[...document.querySelectorAll('.exhibit[data-${what}] b')].map(b=>b.textContent.replace(' · 目前',''))`;
    const title = text('#diagnoseTitle'), hint = text('#diagnoseHint'), box = `document.querySelector('#prompt').value`, ready = `${text('#talkSend')}==='送出'`, turn = part => `document.querySelector('.turn:last-child ${part}')`, way = `[...document.querySelectorAll('#diagnoseWay button')].map(b=>b.textContent+(b.getAttribute('aria-pressed')==='true'?' *':''))`;
    const block = (words, base = '底圖：版本 1') => '主要原因：太含糊。\n\n```\n' + base + '\n' + words + '\n```', answered = () => p.until(`${ready}&&!${open}&&(${turn('.answer')}?.textContent||${turn('.talk-note')}?.textContent)`, 'the answer'), asked = async () => (await model({})).asked.messages.at(-1);
    const on = async id => { await p.run(`document.querySelectorAll('dialog[open]').forEach(d=>d.close());studio.show(data.jobs.find(j=>j.id==='${id}'))`); await p.click('#canvasDiagnose'); await p.until(open); }, leave = async () => { await p.key('Escape', 27); await p.until(`!${open}`); }, go = async () => { await p.click('#diagnoseGo'); await answered(); };
    const press = async words => { await p.run(`[...document.querySelectorAll('.turn:last-child button')].find(b=>b.textContent==='${words}').click()`); };
    await p.size(1366, 860); await make('a red kite over a stone bridge'); await p.click('#canvasEdit'); await make('make the kite larger'); await make('now at night'); const [v3, v2, v1] = await p.run(`data.jobs.map(j=>j.id)`);
    await p.run(`asPrevious(data.jobs.find(j=>j.id==='${v1}'))`); await make('the bridge in snow'); const v4 = await p.run('data.jobs[0].id'); await model({answer: block('把風箏放大'), pace: 0});
    // The way to one picture was chosen before. What is ticked goes along all the same, also when it is not on that way.
    await on(v3); await p.click('#diagnoseWay button:nth-child(2)'); assert.deepEqual(await p.run(names), ['版本 1', '版本 2', '版本 3 · 目前']); assert.equal(await p.run(title), '診斷這 3 張'); await p.click('#diagnoseShow'); assert.match(await p.run(text('#diagnoseText')), /這組有 4 個版本，這裡是其中 3 個/); await p.click('#diagnoseShow'); await leave();
    await p.run(`noctqBatchView.openVersions('${v3}',null)`); await p.until(shown('.batch-dialog[open] [data-batch-focus=diagnose]')); for (const n of [1, 3]) await p.click(`.batch-dialog[open] .batch-card:nth-child(${n}) .batch-pick input`); await p.click('.batch-dialog[open] [data-batch-focus=diagnose]'); await p.until(open);
    assert.deepEqual(await p.run(`[${names},${flag('out')},${title},${way}]`), [['版本 2', '版本 4', '版本 1', '版本 3 · 目前'], ['版本 1', '版本 3'], '診斷這 2 張', ['整組 4 張', '勾選的 2 張 *']], 'the ticked ones come first'); await tidy('two that are ticked'); await look('ticked');
    await p.click(tile(3, 'drop')); assert.deepEqual(await p.run(`[${title},${way}[1]]`), ['診斷這 3 張', '勾選的 3 張 *']); await p.click('#diagnoseWay button:nth-child(1)'); assert.deepEqual(await p.run(`[${flag('out')},${title}]`), [[], '診斷這組圖'], 'all of them again'); await p.click('#diagnoseWay button:nth-child(2)'); assert.deepEqual(await p.run(flag('out')), ['版本 1', '版本 3']);
    await go(); let sent = await asked(); assert.equal(sent.images.length, 2); assert.match(sent.content, /這組有 4 個版本，這裡是其中 2 個/); assert.equal(await p.run(`${turn('.asked-card b')}.textContent`), '診斷 4 張中的 2 張'); assert.deepEqual(await p.run(`[...document.querySelectorAll('.turn:last-child .asked-pictures small')].map(x=>x.textContent)`), ['版本 2', '版本 4'], 'the pictures have the names that the answer uses');
    // An answer in simplified letters, which are put right at its end. The words go into the box alone, with the base that was named. A second picture of an older draft makes way, and one press brings it back.
    await p.run(`asPrevious(data.jobs.find(j=>j.id==='${v3}'))`); await p.file('#file2', [path.join(folder, 'small.png')]); await p.until('!!slots[1]'); await p.type('#prompt', 'my own draft');
    await on(v3); await p.type('#diagnoseNote', '风筝一直没有变大'); await model({answer: block('提示词：把左边的红色风筝放大一倍', '底图：版本 1')}); await go(); assert.equal(await p.run(`${turn('.next-step h3')}.textContent`), '新提示詞 · 從版本 1 改'); assert.equal(await p.run(`document.querySelectorAll('.next-step .quiet').length`), 0);
    await p.click('.next-step [data-do=next]'); await p.until(`${box}==='把左邊的紅色風箏放大一倍'`); assert.deepEqual(await p.run(`[previous.id,!!slots[1],${text('#toastText')}]`), [v1, false, '已放進輸入框，底圖是版本 1。還沒開始畫。原本的參考圖先拿掉了。']); await tidy('a second picture made way'); await look('made-way');
    await p.click('#undoArchive'); await p.until(`${box}==='my own draft'`); assert.deepEqual(await p.run(`[previous.id,!!slots[1]]`), [v3, true]); await p.run(`clearRefs();asPrevious(data.jobs.find(j=>j.id==='${v3}'))`); await p.pick('#size', '9:16');
    await p.click('.next-step [data-do=next]'); await p.until(`${box}==='把左邊的紅色風箏放大一倍'`); assert.deepEqual(await p.run(`[size.value,/延伸的範圍先拿掉了/.test(${text('#toastText')})]`), ['', true]); await p.run('hideToast()');
    // Two favourites, one right after the other, while the way to the computer is slow. Both count at once, and both can be taken back.
    const star = `[${JSON.stringify(v1)},${JSON.stringify(v2)}].map(id=>!!data.jobs.find(j=>j.id===id).starred)`; await p.run(`(()=>{const f=window.realFetch=window.fetch;window.slow={};window.fetch=async(u,o)=>{for(const [part,ms] of Object.entries(slow))if(String(u).includes(part)){if(ms<0)throw new TypeError('x');await new Promise(r=>setTimeout(r,ms));}const a=await f(u,o);if(!window.far||u!=='/api/jobs'||o?.method||a.status!==200)return a;const x=await a.json();return Response.json({...x,jobs:x.jobs.slice(0,2),recent:2,has_more:true},{headers:a.headers});};})();slow['/api/star']=500`);
    await on(v3); await p.type('#diagnoseNote', ''); await p.click(tile(1, 'picture')); await p.click(tile(2, 'picture')); assert.deepEqual(await p.run(flag('liked')), ['版本 1', '版本 2'], 'both at once'); await model({answer: block('x')}); await go(); assert.match((await asked()).content, /【我比較喜歡的】\n版本 1、版本 2\n/);
    await p.until(`${star}.every(Boolean)`, 'both stars are there'); await on(v3); assert.deepEqual(await p.run(flag('liked')), ['版本 1', '版本 2']); await p.click(tile(2, 'picture')); await p.click(tile(1, 'picture')); assert.deepEqual(await p.run(flag('liked')), []); await p.until(`!${star}.some(Boolean)`, 'both stars are gone again'); assert.deepEqual(await p.run(flag('liked')), []); await p.run(`slow={}`);
    // Every picture has a star after one was marked here. The older star still counts when the window comes back.
    for (const n of [1, 2, 3]) await p.run(`setStars(['${[v1, v2, v3][n - 1]}'],true)`); await leave(); await on(v3); await p.click('#diagnoseWay button:nth-child(1)'); await p.until(`${flag('liked')}.length===3`); await p.click(tile(4, 'picture')); await p.until(`!!data.jobs.find(j=>j.id==='${v4}').starred`); await leave(); await on(v3); assert.deepEqual(await p.run(flag('liked')), ['版本 1', '版本 2', '版本 3', '版本 4']); await leave(); await p.run(`setStars(['${v1}','${v2}','${v3}','${v4}'],false)`);
    // The older versions are not loaded yet. The numbers are right all the same, and nothing goes out before all are there. When they do not come, the page says so.
    const lose = `far=true;past.jobs.rows=[];data={...data,jobs:data.jobs.slice(0,2),recent:2,has_more:true}`; await p.run(`slow['/api/families/']=1200;${lose}`); await on(v3); assert.deepEqual(await p.run(names), ['版本 3 的底圖', '版本 3 · 目前', '版本 4 的底圖', '版本 4']); const before = (await model({})).chats;
    await p.click('#diagnoseGo'); assert.deepEqual(await p.run(`[${open},${text('#diagnoseGo')},${hint}.split('\\n')[0],${title}]`), [true, '等圖載入…', '較早的圖載入後，就會自己送出。', '診斷這組圖']); await tidy('it waits for the older ones'); await look('loading'); assert.equal((await model({})).chats, before); await answered(); sent = await asked(); assert.equal(sent.images.length, 4); assert.match(sent.content, /由舊到新共 4 個版本，附上 4 張圖。/);
    await p.run(`slow['/api/families/']=-1;${lose}`); await on(v3); await p.until(`${hint}.startsWith('較早的 2 張沒有載入。現在送出，就只看這裡的。')`); await tidy('the older ones did not come'); await go(); assert.match((await asked()).content, /這組有 4 個版本，這裡是其中 2 個/); assert.match(await p.run(`${turn('.asked-card p')}.textContent`), /較早的 2 張沒有載入，所以沒有一起看。/); await p.run(`slow={};far=false;wholeFamily(familyOf(data.jobs[0]))`); await p.until('data.jobs.length===4');
    // Only the way to one picture went out, and that picture is thrown away. Again means the rest of the group then.
    await on(v3); await p.click('#diagnoseWay button:nth-child(2)'); await go(); await p.run(`archiveNow(['${v3}'],true)`); await p.until(`!data.jobs.some(j=>j.id==='${v3}')`); await press('重新診斷'); await p.until(open); await sleep(200); assert.deepEqual(await p.run(`[${open},${names}]`), [true, ['版本 1', '版本 2', '版本 3']]); await leave(); await p.run(`archiveNow(['${v3}'],false)`); await p.until(`data.jobs.some(j=>j.id==='${v3}')`);
    // The newest one failed, and only that one is ticked. All the tools are there.
    await control({mode: 'oom'}); await p.run(`asPrevious(data.jobs.find(j=>j.id==='${v4}'))`); await send('more snow'); await p.until(`!data.active&&data.jobs[0].status==='failed'`); await control({mode: 'ok'}); await p.run(`noctqBatchView.openVersions('${v3}',null)`); await p.until(shown('.batch-dialog[open] .batch-pick input')); await p.click('.batch-dialog[open] .batch-card:nth-child(1) .batch-pick input');
    assert.deepEqual(await p.run(`['diagnose','folder','trash'].map(x=>!!document.querySelector('.batch-dialog[open] [data-batch-focus='+x+']'))`), [true, true, true]); await p.key('Escape', 27); await p.run(`document.querySelectorAll('dialog[open]').forEach(d=>d.close())`);
    // A diagnosis that waits stands once in the list of what is going on, also when its turn has come. 停止 ends it.
    const line = `[...document.querySelectorAll('#queueList li')].filter(x=>/^診斷/.test(x.querySelector('b')?.textContent)).map(x=>x.querySelector('small').textContent+'|'+x.querySelector('button').textContent)`;
    await p.run(`document.querySelector('#talk').hidden&&document.querySelector('#talkOpen').click()`); await p.click('#talkNew'); await model({answer: '慢慢寫。'.repeat(40), pace: .02}); await p.type('#talkText', '別的問題'); await p.key('Enter', 13); await p.until(`${turn('.answer')}?.textContent.length>4`);
    await on(v3); await p.click('#diagnoseGo'); await p.until(`${turn('.talk-fit')}?.textContent.includes('上一題答完')`); await model({answer: '診斷慢慢寫。'.repeat(80), pace: .05}); await p.run(`document.querySelector('#lineOpen').click()`); await p.until(`${line}.length>0`); assert.deepEqual(await p.run(line), ['對話，等上一題答完|取消']);
    await p.until(`${turn('.answer')}?.textContent.includes('診斷慢慢寫')`, 'its turn has come', 60000); await p.until(`${line}[0]?.includes('正在回答')`); assert.deepEqual(await p.run(line), ['對話，正在回答|停止']); await look('line'); await p.run(`document.querySelector('#queueList li button').click()`); await p.until(ready, 'it is stopped'); await p.run(`document.querySelector('#queueDialog').close()`); await p.until(`${turn('.talk-note')}?.textContent==='已停止'`);
    // The page is loaded again while a diagnosis waits and another conversation is on the panel. It still goes out by itself, once. The list says what each one is about.
    await p.click('#talkNew'); await model({answer: '慢慢寫。'.repeat(80), pace: .02}); await p.type('#talkText', '別的問題'); await p.key('Enter', 13); await p.until(`${turn('.answer')}?.textContent.length>4`); await on(v3); await p.type('#diagnoseNote', '雪地裡的風箏'); await p.click('#diagnoseGo'); await p.until(`${turn('.talk-fit')}?.textContent.includes('上一題答完')`);
    const rows = `[...document.querySelectorAll('.talk-past')].slice(0,2).map(x=>[x.querySelector('span').textContent,x.querySelector('small').textContent,!!x.querySelector('img')])`; await p.click('#talkNew'); await p.until(`document.querySelectorAll('.talk-past').length>2`); assert.deepEqual((await p.run(rows)).sort(), [['別的問題', '回答中…', false], ['診斷：雪地裡的風箏', '等上一題', true]].sort()); await tidy('the list of the conversations'); await look('list');
    await p.run(`[...document.querySelectorAll('.talk-past')].find(x=>x.innerText.includes('別的問題')).click()`); const chats = (await model({})).chats; await p.go(HOME); await model({answer: block('x'), pace: 0}); await p.until(`${ready}&&${turn('.answer')}?.textContent.length>300`, 'the first answer comes to its end', 60000); for (let n = 0; n < 200 && (await model({})).chats === chats; n++) await sleep(100);
    await p.until(ready); assert.equal((await model({})).chats, chats + 1, 'it went out once'); await p.click('#talkNew'); await p.until(`document.querySelectorAll('.talk-past').length>2`); await p.run(`[...document.querySelectorAll('.talk-past')].find(x=>x.innerText.includes('雪地裡的風箏')).click()`); await p.until(`${ready}&&!!${turn('.next-step')}`, 'and it is answered');
    // The model cannot see. The words can go alone.
    await model({vision: false}); await on(v3); await go(); assert.match(await p.run(`${turn('.talk-note')}.textContent`), /這個模型不能看圖/); await tidy('a model that cannot see'); await look('blind'); await press('只送文字'); await p.until(`${ready}&&!!${turn('.next-step')}`, 'the words went alone'); sent = await asked(); assert.equal(sent.images, undefined); assert.match(sent.content, /這次沒有附圖，請看文字和工作台的核對。\n由舊到新共 5 個版本，附上 0 張圖。/); await model({vision: true});
    // Whoever closed the conversation hears in words that it is done, and gets there with one press.
    await model({delay: 1}); await on(v3); await p.click('#diagnoseGo'); await p.until(`!${open}`); await p.click('#talkClose'); await p.until(`${text('#toastText')}==='診斷好了。'&&${shown('#undoArchive')}`, 'it is told'); assert.equal(await p.run(text('#undoLabel')), '看結果'); await tidy('a diagnosis is done'); await look('done'); await p.click('#undoArchive'); await p.until(`!document.querySelector('#talk').hidden&&!!${turn('.next-step')}`); await model({delay: 0});
    p.problems.splice(0, p.problems.length, ...p.problems.filter(x => !/api\/(talk|families)/.test(x))); // The reload and the stops cut their connections.
  },
  async diagnose3() {
    // The diagnosis in a hand: where a finger lands, the keyboard, the way back, a turned phone, and a group of many.
    const model = values => control(values, ollama).then(r => r.json()), look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'diagnose3-' + name + '.png')); } };
    const open = `document.querySelector('#diagnoseDialog').open`, tile = (n, part) => `#diagnosePictures .exhibit:nth-child(${n}) .exhibit-${part}`, ready = `${text('#talkSend')}==='送出'`, turn = part => `document.querySelector('.turn:last-child ${part}')`, seen = e => `(r=>r.width>0&&r.top>=(b=>b.top-1)(document.querySelector('#talkLog').getBoundingClientRect())&&r.bottom<=(b=>b.bottom+1)(document.querySelector('#talkLog').getBoundingClientRect()))(${e}.getBoundingClientRect())`;
    const {press, box: at} = fingersOf(p), tap = async e => { await p.run(`document.querySelector(${JSON.stringify(e)}).scrollIntoView({block:'nearest'})`); await press(await at(e)); await sleep(150); }, lines = e => p.run(`(()=>{const r=document.createRange();r.selectNodeContents(document.querySelector('${e}'));return new Set([...r.getClientRects()].map(x=>Math.round(x.top))).size})()`);
    // One picture is no group, and nothing was changed yet.
    await p.phone(360, 740); await make('a red kite over a stone bridge at sunset'); await p.run('studio.make(false)'); await diagnosis(tap); assert.deepEqual(await p.run(`[${text('#diagnoseTitle')},${text('#diagnoseHint')},document.querySelector('#diagnoseNote').placeholder]`), ['診斷這張圖', '看這張圖和你寫過的字，再寫一句新提示詞。', '想改善哪裡？可以不寫']); await tidy('one picture'); await look('single'); await p.click('#diagnoseShow'); assert.match(await p.run(text('#diagnoseText')), /^我用繪圖模型畫了一張圖/); await p.click('#diagnoseShow'); await p.key('Escape', 27); await p.until(`!${open}`);
    await p.run(`asPrevious(data.jobs[0])`); for (const words of ['風箏大一點', '改成晚上，橋上的燈都亮起來']) await make(words); await control({mode: 'oom'}); await send('風箏再大一點'); await p.until(`!data.active&&data.jobs[0].status==='failed'`); await control({mode: 'ok'}); const [failed, night] = await p.run(`data.jobs.map(j=>j.id)`);
    // Right after a failure the way to the diagnosis is there, and what needs a finished picture is not.
    await p.run(`hideNotice();studio.make(false);studio.show(data.jobs[0])`); await p.until(shown('#deeds>summary')); assert.deepEqual(await p.run(`['#canvasAgain','#canvasStar','#canvasSave','#canvasDrop'].filter(x=>document.querySelector(x).checkVisibility())`), ['#canvasDrop'], 'it can only be put away'); await tidy('after a failure on a phone'); await look('failure'); await tap('#deeds>summary'); await sleep(150); assert.deepEqual(await p.run(deeds), ['canvasDiagnose', 'canvasInfo']); await look('failure-menu'); await phones('after a failure'); await p.phone(360, 740); await p.key('Escape', 27); await p.until(`!document.querySelector('#deeds').open`);
    await p.phone(740, 330); await diagnosis(tap); await p.key('Escape', 27); await p.until(`!${open}`); await p.run('studio.make(true)'); await sleep(120); assert.ok(await p.run(`document.querySelector('#submit').getBoundingClientRect().bottom<=innerHeight`), 'the button to start is in view on the smallest turned phone'); await p.run(`studio.make(false);studio.show(data.jobs[0])`); await p.phone(360, 740); await diagnosis(tap); assert.match(await p.run(`document.querySelector('.exhibit:last-child b').textContent`), /版本 4 · 目前/); await p.key('Escape', 27); await p.until(`!${open}`);
    // A touch on the picture marks it, wherever it lands but on the small sign in the corner. That one shows it large, and the picture is not marked by it.
    await p.run(`studio.show(data.jobs.find(j=>j.id==='${night}'))`); await diagnosis(tap); await sleep(200); assert.equal(await lines('#diagnoseHint'), 1, 'the hint is one line'); await tidy('the window at 360'); await look('window-360');
    const share = await p.run(`(()=>{const v=document.querySelector('${tile(1, 'picture')}'),r=v.getBoundingClientRect();let all=0,mine=0;for(let x=1;x<20;x++)for(let y=1;y<20;y++){all++;if(v.contains(document.elementFromPoint(r.x+r.width*x/20,r.y+r.height*y/20)))mine++;}return [mine/all,r.width]})()`); assert.ok(share[0] > .85 && share[1] > 140, `the picture answers on ${share}`);
    const [x, y, w, h] = await at(tile(2, 'picture')); await press([x + w * .12, y - h * .1]); await sleep(200); assert.deepEqual(await p.run(`(e=>[e.hasAttribute('data-liked'),e.hasAttribute('data-out')])(document.querySelector('.exhibit:nth-child(2)'))`), [true, false], 'a touch right of the middle'); await tap(tile(1, 'large')); await p.until(`document.querySelector('#imagePreview').open`, 'the large view'); await p.key('Escape', 27); await p.until(`!document.querySelector('#imagePreview').open`); assert.equal(await p.run(`document.querySelector('.exhibit:nth-child(1)').hasAttribute('data-liked')`), false); await tap(tile(2, 'picture'));
    // The keyboard is open: the words have the whole width, the buttons stay, and there is something of the pictures as long as there is room.
    const long = '左邊天空的風箏一直太小，不管我寫幾次都沒有變大，而且石橋的細節一直走樣，欄杆的花紋越來越模糊，希望風箏變大，石橋要跟版本 1 一樣清楚。';
    for (const [width, height] of [[360, 410], [390, 460], [320, 300], [844, 190], [740, 200]]) for (const words of ['', long]) { await p.phone(width, height); await p.type('#diagnoseNote', words); if (!words) await p.run(`(e=>{e.value='';e.dispatchEvent(new Event('input'))})(document.querySelector('#diagnoseNote'))`); await sleep(120); await tidy(`the keyboard at ${width}x${height}`); if (words) await look(`keyboard-${width}`);
      const [wide, high, into, strip] = await p.run(`(()=>{const d=document.querySelector('#diagnoseDialog'),n=document.querySelector('#diagnoseNote'),g=document.querySelector('#diagnosePictures');return [n.getBoundingClientRect().width/(d.clientWidth),n.clientHeight,d.scrollHeight-d.clientHeight,g.checkVisibility()?g.clientHeight:null]})()`); assert.ok(wide > (width > 560 ? .5 : .85) && high >= 44 && into <= 1 && (strip === null ? height <= 300 : strip > 60), `the words at ${width}x${height}: ${[wide, high, into, strip]}`); }
    await p.phone(360, 740); await p.run(`document.activeElement.blur()`); await p.type('#diagnoseNote', '風箏太小');
    // The way back leaves the text first, and the window with the next one.
    await p.click('#diagnoseShow'); await p.key('Escape', 27); await sleep(100); assert.deepEqual(await p.run(`[${open},document.querySelector('#diagnosePictures').checkVisibility(),document.querySelector('#diagnoseNote').value]`), [true, true, '風箏太小']);
    // The whole text in the conversation has its way out at hand, however far one has read.
    await model({answer: '主要原因：太含糊。\n\n```\n底圖：版本 3\n把左邊天空的紅色風箏放大，佔滿天空的左半邊，石橋維持原本的樣子\n```', pace: 0}); await tap('#diagnoseGo'); await p.until(`${ready}&&!!${turn('.next-step')}`); await tidy('the names below the pictures'); await look('question'); await phones('the names below the pictures'); await p.phone(360, 740); await sleep(300); // The list has its new height first: it may still move to its end while that arrives.
    await p.run(`[...document.querySelectorAll('.asked-card .text-action')].find(b=>b.textContent==='看送出的全文').click()`); await p.run(`document.querySelector('#talkLog').scrollTop=900`); await sleep(150); assert.equal(await p.run(seen(turn('.asked-text .button'))), true, 'the way out of the text is in view'); await tidy('in the middle of the text'); await look('full-text'); await tap('.asked-text .button'); assert.deepEqual(await p.run(`[${turn('.asked-text')}.hidden,${seen(turn('.asked-card b'))}]`), [true, true], 'and one is back at the question');
    // A turned phone: one press brings the new words and their button into view together.
    const both = `${seen(turn('.next-step p'))}&&${seen(turn('.next-step [data-do=next]'))}`; await p.run(`document.querySelector('#talkLog').scrollTop=1e6`); await sleep(150); await p.run(`addEventListener('resize',()=>document.querySelector('#talkLog').dispatchEvent(new Event('scroll')),{once:true})`); // On a slow phone the page hears of the scrolling before it hears of the new height.
    await p.phone(844, 390); await p.until(both, 'the card stays in view while the phone is turned', 5000); await look('turned-over');
    await p.run(`document.querySelector('#talkLog').scrollTop=0`); await p.until(shown('#talkDown')); await tap('#talkDown'); await p.until(both, 'one press brings the card', 5000); await sleep(300); assert.equal(await p.run(both), true); await tidy('the new words on a turned phone'); await look('turned');
    // Many versions: every picture of the question can be reached, and the name of the current one stays beside its star.
    await p.phone(360, 740); await p.run(`document.querySelector('#talkClose').click();asPrevious(data.jobs.find(j=>j.id==='${night}'))`); await p.run(`quantity.value='8';quantity.oninput()`); await make('更多星星', 8); await p.run(`quantity.value='1';quantity.oninput()`); await p.run(`studio.show(data.jobs[0])`); await diagnosis(tap); await sleep(200); await look('many'); await model({answer: '好', pace: 0}); await tap('#diagnoseGo'); await p.until(`${ready}&&${turn('.answer')}?.textContent==='好'`);
    const pictures = `document.querySelectorAll('.asked-pictures img').length`; assert.equal(await p.run(pictures), 8); await tap('.asked-pictures>.text-action'); assert.deepEqual(await p.run(`[${pictures},!!document.querySelector('.asked-pictures>.text-action')]`), [11, false]); await p.run(`document.querySelector('#talkLog').scrollTop=1e5`); await tidy('all pictures of the question'); await look('all-pictures');
    // From one of them a finger leads to the others.
    const stroke = async (css, by) => { const [x, y] = await p.run(`(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector(${JSON.stringify(css)}).getBoundingClientRect())`), touch = (type, ...at) => p.send('Input.dispatchTouchEvent', {type, touchPoints: at.map(([x, y]) => ({x, y}))}); await touch('touchStart', [x - by / 2, y]); for (let i = 1; i <= 6; i++) await touch('touchMove', [x - by / 2 + by * i / 6, y]); await touch('touchEnd'); };
    await tap('.asked-pictures button:nth-of-type(3)'); await p.until('imagePreview.open&&!imagePreviewPhoto.hidden', 'one of the question, large'); const third = await p.run('imagePreviewPhoto.src'); await stroke('#imagePreviewPhoto', 180); await p.until(`imagePreviewPhoto.src!==${JSON.stringify(third)}&&!imagePreviewPhoto.hidden`, 'another one'); await stroke('#imagePreviewPhoto', -180); await p.until(`imagePreviewPhoto.src===${JSON.stringify(third)}`, 'and back'); await p.key('Escape', 27); await p.until('!imagePreview.open');
    await p.run(`document.querySelector('#talkClose').click();noctqBatchView.openVersions(data.jobs[0].id,null)`); await p.until(shown('.batch-dialog[open] .batch-star')); await sleep(200); assert.deepEqual(await p.run(`(()=>{const card=document.querySelector('.batch-card[aria-current]'),r=document.createRange();r.selectNodeContents(card.querySelector('h3'));const s=card.querySelector('.batch-star').getBoundingClientRect();return [card.querySelector('h3').textContent,[...r.getClientRects()].every(x=>x.right<=s.left+1)]})()`), ['版本 12 · 目前', true]); await tidy('the group at 360'); await look('group-360');
  },
  async full() {
    // A conversation that has more pictures than the model can read. The oldest ones make way for their words, the page says so before and after, and all of them can go along anyhow.
    const model = values => control(values, ollama).then(r => r.json()), look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'full-' + name + '.png')); } };
    const ready = `${text('#talkSend')}==='送出'`, turn = part => `document.querySelector('.turn:last-child ${part}')`, line = text('#talkRoom span'), counts = async () => (await model({})).asked.messages.filter(m => m.role === 'user').map(m => m.images?.length ?? 0), tiles = n => p.until(`document.querySelectorAll('#talkPictures .ref.has-file').length===${n}&&!document.querySelector('#talkPictures .is-coming')`);
    const ask = async (words, answer) => { await model({answer, pace: 0}); await p.type('#talkText', words); await p.click('#talkSend'); await p.until(`${ready}&&(${turn('.answer')}?.textContent??'').includes('${answer}')`, 'the answer: ' + answer); };
    await make('a red kite'); await make('a stone well'); await p.size(1366, 860); await p.click('#deeds>summary'); await p.click('#deedTalk'); await tiles(1); assert.equal(await p.run(shown('#talkRoom')), false, 'there is room');
    // A model that reads so much: two pictures go in, three do not.
    await model({num_ctx: 7500}); await ask('第一張有什麼？', '一口井'); assert.deepEqual(await counts(), [1]); const again = async () => { await p.click('#deeds>summary'); await p.click('#deedTalk'); await tiles(1); };
    await again(); await ask('現在呢？', '還是井'); await again();
    await p.until(`/^這次放不下全部。較早的 \\d 張圖只附文字/.test(${line})`, 'it says so before it is sent'); await p.type('#talkText', '第三次呢？'); await tidy('a full conversation'); await look('before-desktop');
    await p.phone(390, 844); await tidy('a full conversation on the phone'); await look('before-390'); await phones('a full conversation'); await p.phone(390, 844);
    await ask('第三次呢？', '看到了'); let last = (await model({})).asked.messages; assert.equal((await counts())[0], 0, 'the oldest picture makes way'); assert.equal((await counts()).at(-1), 1, 'the new one goes along');
    assert.match(last.find(m => m.role === 'user').content, /第一張有什麼？\n\n（這一題附過 1 張圖，現在放不下，所以沒有附上。第 1 張的提示詞：a stone well）/); assert.match(await p.run(`${turn('.talk-fit p')}.textContent`), /^為了讀得下，較早的 \d 張圖只附文字/);
    await p.run(`document.querySelector('#talkLog').scrollTop=1e6`); await tidy('what stayed out, on the phone'); await look('after-390'); await p.size(1366, 860); await p.touch(false); await tidy('what stayed out'); await look('after-desktop');
    await model({answer: '全部看到了'}); await p.click('.turn:last-child .talk-fit button'); await p.until(`${ready}&&${turn('.answer')}.textContent.includes('全部看到了')`); assert.deepEqual(await counts(), [1, 1, 1], 'all of them, when the person says so'); assert.equal(await p.run(`${turn('.talk-fit')}.hidden`), true);
    // The model says itself that it is too much. The same question goes out again with less. When that does not help either, the page says why, and what one can do.
    await model({refuse: 'request (9000 tokens) exceeds the available context size (7500 tokens)'}); await p.type('#talkText', '再一次'); await p.key('Enter', 13); await p.until(`${ready}&&${turn('.talk-note')}.textContent.length>4`, 'it says why'); await tidy('too much for the model'); await look('refused-desktop');
    assert.equal((await model({})).unloads, 0, 'the model stays'); await model({refuse: '', answer: '這次可以'}); await p.click('.turn:last-child .talk-fit button'); await p.until(`${ready}&&${turn('.answer')}.textContent.includes('這次可以')`, 'less beside it');
  },
  async windows() {
    const opened = id => `document.querySelector('${id}').open`, edge = id => p.run(`(r=>[Math.max(3,r.left/2),r.top+r.height/2,r.top])(document.querySelector('${id}').getBoundingClientRect())`);
    const beside = async (id, what) => { const [x, y] = await edge(id); await p.press(x, y); await p.until(`!${opened(id)}`, what); };
    await p.click('#settingsOpen'); await p.until(opened('#settingsDialog')); const room = await p.run(`(r=>[r.left+8,r.top+8])(document.querySelector('#settingsDialog').getBoundingClientRect())`);
    await p.press(...room); await sleep(100); assert.equal(await p.run(opened('#settingsDialog')), true, 'its own edge is no place beside it'); await beside('#settingsDialog', 'the settings');
    await p.click('#lineOpen').catch(() => {}); if (await p.run(opened('#queueDialog'))) await beside('#queueDialog', 'the line');
    await p.run(`document.querySelector('#trainOpen').click()`); await p.until(opened('#trainDialog')); await beside('#trainDialog', 'the training');
    // A text that is marked, and the button let go beside the window.
    await p.click('#artMenu summary'); await p.click('#styleOpen'); await p.until(opened('#styleDialog')); await p.pick('#styleChoice', 'new');
    await p.type('#recipeSource', 'a look with thick lines'); await p.type('#recipeName', 'Thick'); const field = await p.run(`(r=>[r.left+30,r.top+20])(document.querySelector('#recipeSource').getBoundingClientRect())`), out = await edge('#styleDialog');
    await p.send('Input.dispatchMouseEvent', {type: 'mousePressed', x: field[0], y: field[1], button: 'left', clickCount: 1}); await p.send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: out[0], y: field[1], button: 'left', buttons: 1}); await p.send('Input.dispatchMouseEvent', {type: 'mouseReleased', x: out[0], y: field[1], button: 'left', clickCount: 1});
    await sleep(100); assert.equal(await p.run(opened('#styleDialog')), true, 'the press began in the window');
    // What was not saved comes back.
    await beside('#styleDialog', 'the styles'); await p.until(`/先幫你留著/.test(${text('#toastText')})`, 'a line says that it was kept'); const again = async () => { if (!await p.run(`document.querySelector('#artMenu').open`)) await p.click('#artMenu summary'); await p.click('#styleOpen'); await p.until(opened('#styleDialog')); };
    await again(); if (await p.run(`document.querySelector('#styleChoice').value`) !== 'new') await p.pick('#styleChoice', 'new'); const kept = `[document.querySelector('#recipeSource').value,document.querySelector('#recipeName').value]`; assert.deepEqual(await p.run(kept), ['a look with thick lines', 'Thick']); assert.match(await p.run(text('#recipeNote')), /帶回來了/); await tidy('a look that comes back');
    await p.click('#recipeSave'); await p.until(`/已儲存/.test(${text('#recipeNote')})`); await p.run('hideToast()'); await p.click('#styleClose'); await sleep(100); assert.equal(await p.run(shown('#toast')), false, 'saved, there is nothing to keep');
    await again(); await p.pick('#styleChoice', 'new'); assert.deepEqual(await p.run(kept), ['', ''], 'and nothing comes back twice'); await p.key('Escape', 27);
    // Long names that begin alike: the closed menu shows how each one ends, whatever room it has.
    const ends = async (menu, where) => { await p.run(`document.querySelector('${menu}').add(new Option('清晨山谷木造車站與黃銅燈的水墨淡彩風格長名稱第07號','long'))`); await p.run(`(m=>{m.value='long';})(document.querySelector('${menu}'))`); await sleep(150);
      const [label, words, room] = await p.run(`(m=>{const o=m.selectedOptions[0],c=getComputedStyle(m),x=document.createElement('canvas').getContext('2d');x.font=c.font;return [o.label,x.measureText(o.label).width,m.clientWidth-parseFloat(c.paddingLeft)-parseFloat(c.paddingRight)-12];})(document.querySelector('${menu}'))`); assert.ok(/…/.test(label) && label.endsWith('號') && words <= room, `${where}: ${label}, ${words} in ${room}`); };
    await p.phone(390, 844); await again(); await ends('#styleChoice', 'the styles'); await p.key('Escape', 27); await p.until(`!${opened('#styleDialog')}`); await p.run(`document.querySelector('#trainOpen').click()`); await p.until(opened('#trainDialog')); await sleep(600); await ends('#trainChoice', 'the training'); await p.key('Escape', 27); await p.touch(false); await p.size(1366, 768); await p.go(HOME);
    // The Tab key goes into the menu that was just opened, not into the page behind it.
    await p.click('#moreOpen'); await p.until(shown('#moreBox')); await p.key('Tab', 9); assert.equal(await p.run(`document.querySelector('#moreBox').contains(document.activeElement)`), true, 'into the menu'); await p.key('Escape', 27); await p.until(`!${shown('#moreBox')}`);
    // One group: a picture that was stopped, one that failed and one that stands in the line are shown with the others.
    await make('a hill'); await p.click('#newPicture'); await make('a stone bridge'); await p.click('#canvasEdit'); await make('at night'); await control({steps_delay: .8}); await send('in the snow'); await p.until(shown('#emergencyStop')); await p.until(`data.jobs[0].step>0`); await p.click('#emergencyStop'); await p.until(`!data.active&&data.jobs[0].status==='failed'`);
    await control({steps_delay: .01, mode: 'oom'}); await p.run('hideToast()'); await p.run(`asPrevious(data.jobs.find(j=>j.result))`); await send('in a forest'); await p.until(`!data.active&&data.jobs.length===5&&data.jobs[0].status==='failed'`, 'the job fails'); await control({mode: 'ok'});
    const cells = `[...document.querySelectorAll('#fan .fan-pic')].map(b=>b.querySelector('.lack small')?.textContent??'')`; await p.click('#reel .stacked .tile-count'); await p.until(shown('#fan')); assert.deepEqual(await p.run(cells), ['沒畫成', '已停止', '', '']);
    assert.equal(await p.run(`document.querySelector('#fan .fan-pic').getAttribute('aria-label').startsWith('版本 4，沒畫成：')`), true); await tidy('two of a group were not drawn'); await p.click('#fan .fan-pic:nth-child(2)'); await p.until(shown('#info'), 'why there is no picture'); await p.click('#infoClose');
    await p.click('#reel .stacked .tile-count'); await p.click('.fan-all'); await p.until(opened('.batch-dialog')); assert.deepEqual(await p.run(`[...document.querySelectorAll('.batch-card')].map(c=>c.querySelector('.lack small')?.textContent??'')`), ['沒畫成', '已停止', '', '']);
    assert.match(await p.run(text('.batch-dialog-head [role=status]')), /^4 張，新的在前，2 張沒畫出來/); await tidy('a group with two that were not drawn'); await phones('a group with two that were not drawn'); await p.phone(1366, 860, false).catch(() => {}); await beside('.batch-dialog', 'the group');
    // A group without any picture has its place in the strip too.
    await p.click('#rm1'); await control({mode: 'oom'}); await send('a red fox'); await p.until(`!data.active&&data.jobs.length===6&&data.jobs[0].status==='failed'`); await control({mode: 'ok'}); await p.until(`document.querySelectorAll('#reel .tile.lacks').length===1`, 'the one that failed'); assert.match(await p.run(`document.querySelector('#reel .tile.lacks').getAttribute('aria-label')`), /^沒畫成：/); await tidy('one that failed in the strip');
    // ---- the finger
    await p.phone(390, 844); await p.go(HOME); await p.run('hideToast();closeNotice?.()').catch(() => {});
    const touch = (type, ...points) => p.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y], id) => ({x, y, id}))}), drag = async (a, dy, steps = 8, wait = 16) => { await touch('touchStart', a); for (let i = 1; i <= steps; i++) { await touch('touchMove', [a[0], a[1] + dy * i / steps]); await sleep(wait); } };
    const at = id => p.run(`(r=>[r.left+r.width/2,r.top+22])(document.querySelector('${id}').getBoundingClientRect())`), group = () => p.run(`window.noctqBatchView.openVersions(data.jobs.at(-2).id,document.body)`);
    await group(); await p.until(opened('.batch-dialog')); await sleep(200); let head = await at('.batch-dialog'); await drag(head, 60, 8, 40); assert.match(await p.run(`document.querySelector('.batch-dialog').style.translate`), /^0(px)? \d+px$/, 'it goes along with the finger');
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'pulled.png')); await sleep(150); await touch('touchEnd'); await sleep(350); assert.deepEqual(await p.run(`[${opened('.batch-dialog')},document.querySelector('.batch-dialog').style.translate]`), [true, ''], 'a short pull changes nothing');
    await drag(head, 260); await touch('touchEnd'); await p.until(`!${opened('.batch-dialog')}`, 'a long one closes it'); assert.equal(await p.run(`document.querySelector('.batch-dialog').style.translate`), '');
    // From the pictures too, but a list that is scrolled goes back to its top first.
    await group(); await p.until(opened('.batch-dialog')); await sleep(200); await p.run(`document.querySelector('.batch-grid').scrollTop=60`); let inner = await p.run(`(r=>[r.left+r.width/2,r.top+r.height/2])(document.querySelector('.batch-grid').getBoundingClientRect())`); const scrolled = await p.run(`document.querySelector('.batch-grid').scrollTop`);
    if (scrolled > 0) { await drag(inner, 200); await touch('touchEnd'); await sleep(300); assert.equal(await p.run(opened('.batch-dialog')), true, 'the list scrolls'); } await p.run(`document.querySelector('.batch-grid').scrollTop=0`); await sleep(100);
    // A list that scrolls: the finger that brings it back to its top does not close it, nor a quick one after that. A long and slow one does, and the small bar says when.
    const grid = `document.querySelector('.batch-grid')`; await p.run(`(g=>{const more=document.createElement('div');more.style.height='900px';g.append(more);g.style.maxHeight='300px';g.style.overflowY='auto';})(${grid})`); await sleep(100); assert.ok(await p.run(`${grid}.scrollHeight-${grid}.clientHeight`) > 400, 'a long list'); inner = await p.run(`(r=>[r.left+r.width/2,r.top+40])(${grid}.getBoundingClientRect())`);
    const here = async (yes, why) => { await sleep(380); assert.equal(await p.run(opened('.batch-dialog')), yes, why); }, pulled = `document.querySelector('.batch-dialog').matches('.pulled')`;
    await p.run(`${grid}.scrollTop=50`); await sleep(50); await p.run(`${grid}.scrollTop=0`); await sleep(60); await drag(inner, 230, 10, 40); assert.equal(await p.run(pulled), false, 'right after it scrolled'); await touch('touchEnd'); await here(true, 'it came to its top a moment ago');
    const scrolledLately = async () => { await p.run(`${grid}.scrollTop=50`); await sleep(50); await p.run(`${grid}.scrollTop=0`); await sleep(550); }; await scrolledLately(); let began = Date.now() / 1000; const quick = (type, n, ...points) => p.send('Input.dispatchTouchEvent', {type, timestamp: began + n * .015, touchPoints: points.map(([x, y], id) => ({x, y, id}))}); // The clock of the finger, not the one of a busy computer.
    await quick('touchStart', 0, inner); for (let i = 1; i <= 8; i++) await quick('touchMove', i, [inner[0], inner[1] + 30 * i]); assert.deepEqual(await p.run(`[${pulled},document.querySelector('.batch-dialog').matches('.lets-go')]`), [true, false]); await quick('touchEnd', 9); await here(true, 'a quick one wants to scroll');
    await scrolledLately(); await drag(inner, 80, 8, 50); assert.deepEqual(await p.run(`[${pulled},document.querySelector('.batch-dialog').matches('.lets-go')]`), [true, false]); await touch('touchEnd'); await here(true, 'a list asks for a longer pull');
    await sleep(700); await p.run(`document.querySelector('.batch-dialog input')?.focus()`); head = await at('.batch-dialog'); await p.run(`${grid}.scrollTop=400`); await sleep(50); await drag(head, 200, 8, 30); assert.equal(await p.run(`document.querySelector('.batch-dialog').matches('.pulled.lets-go')`), true, 'the title closes it wherever the list stands'); await drag(head, 1, 1); await touch('touchCancel'); await here(true, 'a finger that is taken away by the system changes nothing');
    await p.run(`document.activeElement.blur();${grid}.scrollTop=0`); await sleep(600); await drag(inner, 240, 10, 40); assert.equal(await p.run(`document.querySelector('.batch-dialog').matches('.lets-go')`), true, 'now it would close'); await touch('touchEnd'); await p.until(`!${opened('.batch-dialog')}`, 'from the pictures');
    // A list that nobody scrolled for a while closes with a short flick from its pictures, also when the thumb goes a bit sideways. A finger that turns back keeps it.
    const flick = async (from, ys, dx = 0) => { began = Date.now() / 1000; await quick('touchStart', 0, from); for (const [i, y] of ys.entries()) await quick('touchMove', i + 1, [from[0] + dx * y, from[1] + y]); const on = await p.run(pulled); await quick('touchEnd', ys.length + 1); return on; };
    const long = async () => { await group(); await p.until(opened('.batch-dialog')); await sleep(200); await p.run(`(g=>{const more=document.createElement('div');more.style.height='900px';g.append(more);g.style.maxHeight='300px';g.style.overflowY='auto';})(${grid})`); await sleep(100); await p.run(`${grid}.scrollTop=0`); await sleep(1700); inner = await p.run(`(r=>[r.left+r.width/2,r.top+40])(${grid}.getBoundingClientRect())`); };
    await long(); assert.equal(await flick(inner, [15, 35, 65, 100, 120, 110, 85, 55]), true, 'it goes along'); await here(true, 'a finger that turns back changes nothing');
    assert.equal(await flick(inner, [2, 8, 16, 28, 42], .7), true, 'it goes along with the thumb'); await p.until(`!${opened('.batch-dialog')}`, 'a short flick is enough');
    await long(); await flick(inner, [2, 6, 10, 14], 1.8); await here(true, 'a finger that goes sideways changes nothing'); head = await at('.batch-dialog'); await drag(head, 75, 8, 40); await sleep(150); await touch('touchEnd'); await p.until(`!${opened('.batch-dialog')}`, 'a slow and short pull at the title');
    await p.click('#settingsOpen'); await p.until(opened('#settingsDialog')); await sleep(200); head = await at('#settingsDialog'); await drag(head, 240); await touch('touchEnd'); await p.until(`!${opened('#settingsDialog')}`, 'the settings as well');
    // Panels, drawers and menus that are no windows. A short pull leaves them, a long one closes them and nothing below them, and the page is not loaded again.
    await p.run(`window.before=1;document.activeElement?.blur()`); const pull = async (box, name, seen = shown(box)) => {
      await p.until(seen, name + ' is open'); await sleep(350); const top = await p.run(`(r=>[r.left+r.width/2,r.top+14])(document.querySelector('${box}').getBoundingClientRect())`); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `pull-${name.replaceAll(' ', '-')}.png`));
      await drag(top, 30, 6, 40); assert.match(await p.run(`document.querySelector('${box}').style.translate`), /^0(px)? \d+(\.\d+)?px$/, name + ' goes along with the finger'); await sleep(150); await touch('touchEnd'); await sleep(350); assert.equal(await p.run(seen), true, name + ': a short pull changes nothing');
      await drag(top, 230); await touch('touchEnd'); await p.until(`!(${seen})`, name + ' closes with a pull'); assert.equal(await p.run(`document.querySelector('${box}').style.translate`), ''); await sleep(100);
    };
    await p.click('#moreOpen'); await pull('#moreBox', 'more');
    await p.click('#moreOpen'); await p.click('#historyToggle'); await pull('#history', 'library');
    await p.run('studio.show(data.jobs.at(-1))'); await p.until(shown('#deeds>summary')); await p.click('#deeds>summary'); await pull('#deeds>.sheet', 'deeds', `document.querySelector('#deeds').open`);
    await p.run('studio.info(true)'); await pull('#info', 'info');
    await p.run('studio.show(data.jobs.at(-1))'); await p.click('#canvasEdit'); await p.run('document.activeElement?.blur()'); await p.until(shown('#setOpen')); if (!await p.run(shown('#setBox'))) await p.click('#setOpen'); await p.click('#artMenu>summary'); await pull('#artMenu>.sheet', 'styles', `document.querySelector('#artMenu').open`);
    assert.equal(await p.run(shown('#setBox')), true, 'the settings below it stay'); await pull('#setBox', 'how to draw'); assert.deepEqual(await p.run(`[window.before,studio.making()]`), [1, true], 'only what lay on top went');
  },
  // The settings in layers: the list of the groups, one group, and what folds away in it. All of it with the keyboard too.
  async settings() {
    const open = `document.querySelector('#settingsDialog').open`, at = `document.activeElement.getAttribute('aria-controls')||document.activeElement.id`, groups = ['drawBox', 'modelBox', 'backupBox', 'phoneBox', 'settingsMore'];
    const seen = `[...document.querySelectorAll('#settingsDialog .layer')].filter(e=>e.checkVisibility()).map(e=>e.id).join()`, chosen = `[...document.querySelectorAll('[aria-current]')].map(e=>e.getAttribute('aria-controls')).join()`, list = shown('.layer-list');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('.layers details details')].length`), 0, 'nothing folds away inside something that folds away');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('.layer')].filter(e=>e.querySelectorAll('.primary').length).length`), 0, 'the one filled button of the window is below its groups');
    await p.click('#settingsOpen'); assert.deepEqual(await p.run(`[${at},${seen},${chosen}]`), ['drawBox', 'drawBox', 'drawBox'], 'what is used most comes first');
    for (const [key, code, id] of [['ArrowDown', 40, 'modelBox'], ['End', 35, 'settingsMore'], ['ArrowUp', 38, 'phoneBox'], ['ArrowUp', 38, 'backupBox'], ['Home', 36, 'drawBox'], ['ArrowUp', 38, 'drawBox'], ['End', 35, 'settingsMore']]) { await p.key(key, code); assert.deepEqual(await p.run(`[${at},${seen},${chosen}]`), [id, id, id], key); }
    await p.key('Tab', 9); assert.equal(await p.run(at), 'motionOff', 'from the list into the group'); await p.key('Escape', 27); await p.until(`!${open}`);
    await p.click('#settingsOpen'); assert.deepEqual(await p.run(`[${at},${seen}]`), ['settingsMore', 'settingsMore'], 'it opens where it was left'); await p.key('Escape', 27);
    // A phone shows the list first, and leaves one layer at a time.
    for (const width of [360, 390]) {
      await p.size(width, 844); await p.click('#settingsOpen'); assert.deepEqual(await p.run(`[${list},${seen},${shown('.layer-back')}]`), [true, '', false], 'the list alone'); await tidy('the list at ' + width);
      const box = await p.run(`(r=>[r.left,innerWidth-r.right,innerHeight-r.bottom])(document.querySelector('#settingsDialog').getBoundingClientRect())`); assert.deepEqual(box, [8, 8, 8], 'at the thumb');
      for (const id of groups) {
        await group(id); assert.deepEqual(await p.run(`[${list},${seen},document.activeElement.className]`), [false, id, 'layer-name'], 'the group alone, and a screen reader begins at its name');
        await p.run(`document.querySelectorAll('#${id} .fold').forEach(f=>f.open=true)`); await tidy(id + ' at ' + width); await p.run(`document.querySelectorAll('#${id} .fold').forEach(f=>f.open=false)`);
        if (id === 'modelBox') { await p.key('Escape', 27); assert.equal(await p.run(open), true, 'Escape leaves only the group'); } else await p.click('.layer-back');
        assert.deepEqual(await p.run(`[${list},${seen},${at}]`), [true, '', id], 'back where one came from');
      }
      await p.key('Escape', 27); await p.until(`!${open}`, 'and now the window');
    }
    await p.size(1366, 768); await p.run(`document.querySelector('[aria-controls=drawBox]').click()`);
  },
  // Every model of the settings file: what is missing, what each one is for, which one has the card, and which one to take.
  async models() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `models-${name}.png`)); } };
    const state = text('#modelState'), how = text('[aria-controls=modelBox] small'), warned = `document.querySelector('#settingsOpen').classList.contains('warned')`, row = name => `[...document.querySelectorAll('#modelList li')].find(x=>x.querySelector('strong').textContent==='${name}')`, rows = `[...document.querySelectorAll('#modelList li')].map(x=>x.querySelector('.mark').textContent+x.querySelector('strong').textContent).join()`;
    const main = path.join(folder, 'main'), put = (file, data) => { fs.mkdirSync(path.dirname(path.join(main, file)), {recursive: true}); fs.writeFileSync(path.join(main, file), data); };
    const head = Buffer.from(JSON.stringify({w: {dtype: 'U8', shape: [64], data_offsets: [0, 64]}})), size = Buffer.alloc(8), whole = (size.writeBigUInt64LE(BigInt(head.length)), Buffer.concat([size, head, Buffer.alloc(64)]));
    const ask = (name, what, body) => p.run(`fetch('/api/training/'+encodeURIComponent('${name}')${what ? `+'/${what}'` : ''}${body ? `,{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:${JSON.stringify(JSON.stringify(body))}}` : ''}).then(r=>r.json())`);
    // Without a training only the one that a new training would take is told. The first answer is late, and nothing is claimed until then.
    await p.run(`(()=>{const real=window.fetch;window.answer={};window.fetch=async(u,...r)=>{const a=window.answer[u];return a===undefined?real(u,...r):typeof a==='number'?(await new Promise(f=>setTimeout(f,a)),real(u,...r)):a===null?Promise.reject(new TypeError('gone')):Response.json({...await real(u,...r).then(x=>x.json()),...a})}})()`);
    await p.run(`answer['/api/models']=700`); await p.click('#settingsOpen'); await group('modelBox'); assert.deepEqual(await p.run(`[${state},${how},${shown('#modelFiles')},${warned}]`), ['正在確認模型有沒有到齊…', '正在確認…', false, false]); await tidy('nothing is known yet');
    await p.until(`${how}==='還缺 5 項'`, 'the files are missing'); await p.run(`delete answer['/api/models']`);
    assert.deepEqual(await p.run(`[${state},${warned},document.querySelector('#settingsOpen').title]`), ['還缺 5 項：生圖模型、VAE、Qwen3-VL 8B · ComfyUI…。補好會自己變綠。', true, '設定\n模型：還缺 5 項'], 'seen from outside');
    assert.equal(await p.run(rows), '✗生圖模型,✗VAE,✗Qwen3-VL 8B · ComfyUI,✗Qwen3-VL 8B Uncensored · ComfyUI,✗Fast · Basalt,✓helper:test · Ollama,✓Second · Ollama', 'what is missing comes first'); assert.deepEqual(await p.run(`[document.querySelector('#modelStyle').selectedOptions[0].text,document.querySelector('#modelWriter').value,${text('#modelFresh')}]`), ['新的訓練', 'ollama', '之後新建的訓練會用這兩個。已經有的訓練不會變。'], 'without a training there is what a new one begins with');
    assert.match(await p.run(`${row('生圖模型')}.innerText`), /用在：畫圖、去背、訓練[^]*NoctQ_V4_int8_convrot\.safetensors[^]*找不到這個檔案。請放進 .*diffusion_models.*下載頁[^]*7\.3 GB/); assert.match(await p.run(`${row('Second · Ollama')}.innerText`), /現在沒有用到[^]*second:35b[^]*23\.9 GB/);
    await tidy('models are missing'); await look('missing'); await p.run(`document.querySelector('#modelFiles').scrollIntoView()`); await tidy('the list'); await look('missing-list');
    // Put there, they are seen without a click. A half one is told as well.
    for (const [place, name] of [['diffusion_models', 'NoctQ_V4_int8_convrot'], ['vae', 'qwen_image_2.1_vae_bf16'], ['text_encoders', 'qwen3vl_8b_int8_convrot']]) put(`comfy/models/${place}/${name}.safetensors`, whole);
    put('comfy/models/text_encoders/other_uncensored.safetensors', whole.subarray(0, 40)); put('models/Fast-35B-Uncensored.basalt', 'x');
    await p.until(`${how}==='還缺 1 項'`, 'the files have come', 20000); assert.match(await p.run(`${row('Qwen3-VL 8B Uncensored · ComfyUI')}.innerText`), /檔案不完整。還在複製就等它做完/);
    put('comfy/models/text_encoders/other_uncensored.safetensors', whole); await p.run(`models.open()`); await p.until(`${how}==='都準備好了'`, 'all of them are there'); assert.deepEqual(await p.run(`[${state},${warned},document.querySelector('#modelState').dataset.verdict]`), ['需要的模型都準備好了。', false, 'yes']); await look('all');
    // The workbench does not answer: that is told, the list stays, and it comes back by itself.
    await p.run(`answer['/api/models']=null;models.open()`); await p.until(`/^讀不到模型的狀態，會自己再試/.test(${state})&&${how}==='讀不到模型的狀態'`, 'no answer'); assert.equal((await p.run(rows)).split(',').length, 7, 'what was known stays'); await tidy('no answer'); await look('no-answer');
    await p.run(`delete answer['/api/models'];models.open()`); await p.until(`${how}==='都準備好了'`, 'it answers again');
    // Who has the card, from the two things that tell it: the lease, and what the engines have loaded.
    const lease = {state: 'warm', environment: 'main', mine: true, task: 'image', label: '生圖', model: 'NoctQ V4', seconds: 5, waiting: []}, use = name => `${row(name)}.querySelector('.on-card')?.textContent`;
    await p.run(`answer['/api/gpu-status']=${JSON.stringify({lease, loaded: ['second:35b']})}`); await p.until(`${use('生圖模型')}==='留在顯示卡'&&${use('Second · Ollama')}==='留在顯示卡'&&!${use('VAE')}`, 'both are kept'); assert.match(await p.run(text('#modelCard')), /^模型仍留在顯存.*\n模型：NoctQ V4$/);
    assert.equal(await p.run(shown('#modelRelease')), true); await tidy('models on the card'); await look('card'); await p.run(`answer['/api/gpu-status']=${JSON.stringify({lease: {...lease, state: 'busy', use: '寫文字', model: 'Fast · Basalt'}, loaded: []})}`); await p.until(`${use('Fast · Basalt')}==='使用中'&&!${use('生圖模型')}&&!${shown('#modelRelease')}`, 'another one works');
    await p.run(`answer['/api/gpu-status']=${JSON.stringify({lease})}`); await p.until(shown('#modelRelease')); await p.run(`delete answer['/api/gpu-status']`); await p.click('#modelRelease'); await p.until(`/釋出/.test(${text('#toastText')})&&!${shown('#modelRelease')}`, 'the card is given back');
    // What is chosen here is what the other windows have, and the list says what each one is for.
    await p.pick('#helper', 'clip'); assert.match(await p.run(`${row('Qwen3-VL 8B Uncensored · ComfyUI')}.innerText`), /用在：補寫、讀圖、看圖核對/); assert.match(await p.run(`${row('Qwen3-VL 8B · ComfyUI')}.innerText`), /用在：畫圖、訓練\n/); assert.equal(await p.run(`withHelper({}).helper`), 'clip'); await p.pick('#helper', 'builtin');
    for (const name of ['水彩', '厚塗人物']) { await ask(name, 'create', {}); await sleep(50); }
    await p.run(`models.open()`); await p.until(`document.querySelectorAll('#modelStyle option').length===3`, 'the trainings are listed'); assert.deepEqual(await p.run(`[...document.querySelectorAll('#modelTraining .choice>select')].map(s=>s.value)`), ['厚塗人物', 'ollama', 'ollama'], 'the newest one is open'); assert.equal(await p.run(text('#modelFresh')), '只改「厚塗人物」。新的訓練用「helper:test · Ollama」寫描述和檢查。');
    await p.pick('#modelStyle', '水彩'); await p.pick('#modelWriter', 'basalt:Fast-35B-Uncensored'); await p.until(`document.querySelector('#modelChecker').value==='basalt:Fast-35B-Uncensored'`, 'one model does both until another one is chosen');
    await p.pick('#modelChecker', 'clip'); await p.until(`${row('Qwen3-VL 8B Uncensored · ComfyUI')}.innerText.includes('檢查描述（水彩）')`); const chosen = async name => { const {settings} = await ask(name); return [settings['描述模型'], settings['檢查模型']]; };
    assert.deepEqual([await chosen('水彩'), await chosen('厚塗人物')], [['basalt:Fast-35B-Uncensored', 'clip'], ['ollama', 'ollama']], 'each training has its own'); assert.match(await p.run(`${row('Fast · Basalt')}.innerText`), /用在：對話、寫描述（水彩）/);
    await p.pick('#modelStyle', '厚塗人物'); assert.equal(await p.run(`document.querySelector('#modelWriter').value`), 'ollama');
    await p.run(`answer['/api/training/'+encodeURIComponent('厚塗人物')+'/settings']=null`); await p.pick('#modelWriter', 'builtin'); await p.until(`/^沒有存下。連不上工作台/.test(${text('#modelNote')})&&document.querySelector('#modelWriter').value==='ollama'`, 'what was not kept is not shown'); await tidy('not kept');
    await p.pick('#modelStyle', '水彩'); assert.equal(await p.run(shown('#modelNote')), false);
    for (const width of [360, 390]) { await p.size(width, 844); await p.run(`document.querySelector('#modelBox').scrollTop=0`); await tidy('models on a phone'); if (width === 390) await look('phone'); await p.run(`document.querySelector('#modelFiles').scrollIntoView()`); await tidy('the list on a phone'); }
    await look('phone-list'); await p.size(1366, 768); await p.run(`document.querySelector('#settingsDialog').close()`);
    // The training window has the same, and the trained names stay with it.
    await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(`document.querySelectorAll('#trainChoice option').length>2`); await p.pick('#trainChoice', '水彩'); await p.until(`document.querySelector('#trainWriter').value==='basalt:Fast-35B-Uncensored'&&document.querySelector('#trainChecker').value==='clip'`, 'the window of the training agrees');
  },
  // How much each model thinks: chosen for the helper, for the conversation and for a training, at each place, and kept.
  async stacks() {
    // Pictures that were drawn at once, and changes of one picture, have one tile each. It shows up to four of them.
    const parts = where => `[...document.querySelectorAll('${where}')].map(t=>t.querySelectorAll('.mosaic>img').length)`;
    // Only the pictures that are on the screen: the library keeps its hidden ones for later.
    const loaded = `[...document.querySelectorAll('.mosaic>img')].filter(i=>i.getClientRects().length).every(i=>i.complete&&i.naturalWidth>0)`;
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(300); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `stacks-${name}.png`)); } };
    // Its parts fill the tile, and they are of one size. Three pictures are one half and two quarters.
    const filled = `[...document.querySelectorAll('.mosaic')].filter(m=>m.getClientRects().length).map(m=>{const all=e=>e.getBoundingClientRect(),o=all(m.parentElement),b=all(m),own=[...m.children].map(all);return Math.abs(b.width-o.width)<=1&&Math.abs(b.height-o.height)<=1&&own.every(r=>Math.abs(r.width-own[0].width)<=1&&Math.abs(r.height-own[0].height)<=1&&r.right<=b.right+1&&r.bottom<=b.bottom+1)})`;
    await p.phone(390, 844); await p.go(HOME);
    await make('a stone bridge');
    await p.go(HOME); await make('a red fox'); await make2('a blue scarf');
    await p.go(HOME); await p.click('#setOpen'); await p.click('#countMenu [data-count="4"]'); await p.click('#setGo'); await make('little boats', 4);
    await p.go(HOME); await p.until(`document.querySelectorAll('#homeRow .sq img').length>0&&${loaded}`, 'the pictures of the row');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#homeRow button.sq')].map(t=>t.querySelectorAll('.mosaic>img').length)`), [4, 2, 0], 'three groups in three squares, and one of them is a single picture');
    await tidy('groups on home'); assert.deepEqual(await p.run(filled), [true, true], 'the parts fill their tile: home'); await look('home');
    await p.click('#homeAll'); await p.until(`document.querySelectorAll('#reel .tile').length===3&&${loaded}`, 'the wall');
    assert.deepEqual(await p.run(parts('#reel .tile')), [4, 2, 0]);
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#reel .tile-count')].filter(e=>!e.hidden).map(e=>e.textContent)`), ['4', '2'], 'and each says how many');
    assert.deepEqual(await p.run(filled), [true, true], 'the parts fill their tile: wall'); await look('wall');
    await p.go(HOME); await p.click('#historyToggle'); await p.until(`document.querySelectorAll('#jobs .job').length===3&&${loaded}`, 'the library');
    assert.deepEqual(await p.run(parts('#jobs .preview')), [4, 2, 0]);
    assert.deepEqual(await p.run(filled), [true, true, true, true], 'the parts fill their tile: library, with the row behind it'); await look('library');
    // A group that gets one more picture is cut anew, and only once.
    await p.go(HOME); await p.click('#homeRow button.sq:nth-child(2)'); await p.until(shown('#canvasEdit')); await make2('a green hat');
    await p.go(HOME); await p.click('#historyToggle'); await p.until(`document.querySelector('#jobs .preview .mosaic.n3')&&${loaded}`, 'the library has the new picture of the group');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#jobs .preview')].map(t=>[t.querySelectorAll('.mosaic').length,t.querySelectorAll('.mosaic>img').length])`), [[1, 3], [1, 4], [0, 0]]);
  },
  async places() {
    // Who is in front: a model finds where things overlap, the person puts them in order, and the page writes the sentences.
    const say = text('#placesSay'), cards = `document.querySelectorAll('#placesList>li').length`, opened = `document.querySelector('#placesDialog').open`, state = text('#placesState'), last = 'data.jobs[0]';
    const fields = `[...document.querySelectorAll('#placesList input')].map(x=>x.value)`, look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `places-${name}.png`)); } };
    const thing = (name, how = 'part', seen = '') => ({name, how, seen}), found = [{things: [thing('藍色花瓶'), thing('黃色檸檬', 'part', '露出來的半顆')]}, {things: [thing('木桌'), thing('黑貓', 'all')]}];
    await p.pick('#helper', 'ollama'); await control({answer: JSON.stringify({places: found})}, ollama);
    await p.phone(390, 844); await p.go(HOME); await p.type('#prompt', '藍色花瓶後面有一顆黃色檸檬，黑貓躲在木桌後面'); await p.run('prompt.blur()');
    await p.click('#setOpen'); await p.until(shown('#placesRow')); assert.equal(await p.run(say), '誰在前面，沒有排'); await look('row');
    await p.click('#placesOpen'); await p.until(opened); assert.equal(await p.run(cards), 0); await tidy('places, empty'); await look('empty');
    await p.click('#placesFind'); await p.until(`${cards}===2`, 'both places are there');
    assert.deepEqual(await p.run(fields), ['藍色花瓶', '黃色檸檬', '露出來的半顆', '木桌', '黑貓']); assert.match(await p.run(state), /找到 2 處/); await tidy('places'); await phones('places'); await look('found');
    // Once more finds nothing new, and leaves alone what the person turned round.
    await p.click('#placesList>li:nth-child(2) .place-up'); assert.deepEqual((await p.run(fields)).slice(3), ['黑貓', '木桌']);
    await p.click('#placesFind'); await p.until(`${state}==='沒有找到別的。'`); assert.equal(await p.run(cards), 2);
    await p.click('#placesList>li:nth-child(2) .place-up');
    // A third thing at the same place, brought between the other two.
    const third = '#placesList>li:nth-child(1) .place-things>li:nth-child(3)'; await p.click('#placesList>li:nth-child(1) .place-more'); await p.type(third + '>input', '白色盤子'); await tidy('three things'); await phones('three things'); await look('three');
    await p.click(third + ' .place-up'); assert.deepEqual((await p.run(fields)).slice(0, 5), ['藍色花瓶', '白色盤子', '', '黃色檸檬', '']); assert.match(await p.run(`noctqPlaces.lines(noctqPlaces.now())`), /^藍色花瓶在白色盤子的前面。白色盤子在黃色檸檬的前面。/);
    await p.type('#placesList>li:nth-child(1) .place-things>li:nth-child(2)>input', ''); await p.type('#placesList>li:nth-child(1) .place-things>li:nth-child(3)>select~input', '露出來的半顆');
    // One of one's own. What is not complete does not count, and is gone when the window closes.
    await p.click('#placesAdd'); assert.equal(await p.run(cards), 3); assert.equal(await p.run(`noctqPlaces.count()`), 2);
    const lines = '最靠近觀看者的是', whole = await p.run(`noctqPlaces.lines(noctqPlaces.now())`);
    assert.equal(whole, '藍色花瓶在黃色檸檬的前面。黃色檸檬有一部分被藍色花瓶擋住，只看得到露出來的半顆，被擋住的部分不畫出來。木桌在黑貓的前面。黑貓被木桌整個擋住，不畫出來。', 'two are in front of all, so none of them is called the nearest'); assert.ok(!whole.includes(lines));
    await p.click('.places-foot .primary'); await p.until(`!${opened}`); assert.equal(await p.run(say), '排好 2 處'); await look('chosen');
    // It is kept with the sentence.
    await p.go(HOME); assert.deepEqual(await p.run(`[prompt.value,noctqPlaces.count()]`), ['藍色花瓶後面有一顆黃色檸檬，黑貓躲在木桌後面', 2]);
    await control({answer: '桌上有柔和的光。'}, ollama); if (await p.run('writeDetails.checked')) await p.run('writeDetails.click()');
    await p.click('#submit'); await p.until(`${last}?.status==='done'`, 'the picture');
    assert.deepEqual(await p.run(`[${last}.options.typed,${last}.prompt,${last}.options.places.length,noctqPlaces.count(),prompt.value]`), ['藍色花瓶後面有一顆黃色檸檬，黑貓躲在木桌後面', '藍色花瓶後面有一顆黃色檸檬，黑貓躲在木桌後面。\n' + whole, 2, 0, ''], 'the picture has them, and the box is empty');
    // Whoever takes the settings back gets them too, without the sentences in the box.
    await p.run(`restore(${last})`); await p.until(`prompt.value!==''`); assert.deepEqual(await p.run(`[prompt.value,noctqPlaces.count()]`), ['藍色花瓶後面有一顆黃色檸檬，黑貓躲在木桌後面', 2]);
    await p.run(`noctqPlaces.open()`); await p.click('#placesClear'); assert.equal(await p.run(cards), 0); await p.click('#undoArchive'); assert.equal(await p.run(cards), 2);
  },

  async effort() {
    const model = values => control(values, ollama).then(r => r.json()), look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `effort-${name}.png`)); } };
    const beside = (id, page = p) => page.run(`(e=>[...e.children].filter(x=>x.checkVisibility()).map(x=>x.localName==='select'?x.value:x.textContent).join())(document.querySelector('#${id}').parentElement)`), value = id => `document.querySelector('#${id}').value`;
    const NONE = '這個模型沒有思考強度', ASK = '查思考強度', fast = 'basalt:Fast-35B-Uncensored', post = (at, body) => p.run(`fetch('/api/${at}',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:${JSON.stringify(JSON.stringify(body))}}).then(r=>r.json())`), training = name => p.run(`fetch('/api/training/'+encodeURIComponent('${name}')).then(r=>r.json()).then(x=>x.settings)`);
    await p.unchosen(); await p.go(HOME); assert.deepEqual(await p.run(`[document.querySelector('#helper').value,document.querySelector('#writer').value,withHelper({}).helper,localStorage.getItem('noctq.helper')]`), [fast, fast, fast, null], 'nobody chose, so the large model in the quicker engine writes'); await p.run(`localStorage.setItem('noctq.helper','builtin')`); await p.go(HOME);
    await model({levels: {'helper:test': {values: ['high', 'low', false], default: 'high'}}, thought: '先想一想'});
    await p.click('#settingsOpen'); await group('modelBox'); await p.until(shown('#modelFiles')); assert.equal(await p.run(value('talkModel')), fast, 'nobody chose, so the quicker engine answers'); await p.pick('#modelTalk', 'ollama'); assert.deepEqual([await beside('helperThink'), await beside('modelTalkThink'), await beside('modelWriterThink')], [NONE, 'off', 'off'], 'what is not possible is said, and without a choice no model thinks');
    // Only what the model has, in the words of the page. Without a choice nothing is sent, as before there was one.
    await p.pick('#helper', 'ollama'); assert.deepEqual(await p.run(`[...document.querySelectorAll('#helperThink option')].map(o=>o.text)`), ['不思考', '思考：低', '思考：高']); assert.deepEqual(await p.run(`[withHelper({}),localStorage['noctq.helperThink']??null]`), [{helper: 'ollama'}, null]);
    await p.pick('#helperThink', 'high'); assert.deepEqual(await p.run(`withHelper({})`), {helper: 'ollama', think: 'high'}); await p.pick('#helper', 'ollama:second:35b'); assert.equal(await beside('helperThink'), NONE); assert.deepEqual(await p.run(`withHelper({})`), {helper: 'ollama:second:35b'});
    await p.pick('#helper', 'ollama'); assert.equal(await beside('helperThink'), 'high', 'each model keeps its own'); assert.equal(await beside('modelTalkThink'), 'off', 'and so does each use');
    // An engine that is closed has not said it yet. It is asked with one press, and a failure is told beside it.
    await p.pick('#modelTalk', fast); assert.equal(await beside('modelTalkThink'), ASK); await tidy('nobody knows yet'); await look('unknown'); const ask = `document.querySelector('#modelTalkThink').parentElement.querySelector('button')`;
    await p.run(`(()=>{const real=window.fetch;window.fetch=async(u,o,...r)=>{if(u!=='/api/models'||o?.method!=='POST'||!/ask/.test(o.body))return real(u,o,...r);window.fetch=real;throw new TypeError('gone')};${ask}.click()})()`);
    await p.until(`/^查不到思考強度。連不上工作台/.test(${text('#modelNote')})&&${ask}.textContent==='${ASK}'&&!${ask}.disabled`, 'it says why'); await tidy('not found out');
    await p.run(`${ask}.focus()`); await p.key(' ', 32); await p.until(`${shown('#modelTalkThink')}&&document.activeElement.id==='modelTalkThink'`, 'the engine has started and said it', 30000); assert.deepEqual(await p.run(`[...document.querySelectorAll('#modelTalkThink option')].map(o=>o.value).join()+${text('#modelNote')}`), 'off,low,high,xhigh');
    await p.pick('#modelTalkThink', 'xhigh'); assert.deepEqual(await p.run(`[${value('talkModel')},${value('talkThink')}]`), [fast, 'xhigh'], 'the conversation has the same'); await p.pick('#modelTalk', 'ollama');
    // Trainings: one that is there, and what a new one begins with.
    await post('training/' + encodeURIComponent('水彩') + '/create', {}); await p.run(`models.open()`); await p.until(`document.querySelectorAll('#modelStyle option').length===2`); assert.deepEqual(await p.run(`[[...document.querySelectorAll('#modelStyle option')].map(o=>o.text),${value('modelStyle')}]`), [['新的訓練', '水彩'], '水彩'], 'the newest one is open');
    await p.pick('#modelCheckerThink', 'high'); await p.until(`fetch('/api/training/'+encodeURIComponent('水彩')).then(r=>r.json()).then(x=>x.settings['檢查思考']['helper:test']==='high')`, 'the training has it'); assert.equal(await beside('modelWriterThink'), 'off');
    await p.pick('#modelStyle', ''); assert.deepEqual([await beside('modelCheckerThink'), await p.run(text('#modelFresh'))], ['off', '之後新建的訓練會用這兩個。已經有的訓練不會變。']); await p.pick('#modelWriter', 'ollama:second:35b'); await p.until(`${value('modelChecker')}==='ollama:second:35b'`, 'one model does both until another one is chosen'); await p.pick('#modelChecker', 'ollama'); await p.until(`${shown('#modelCheckerThink')}`); await p.pick('#modelCheckerThink', 'low');
    await p.until(`fetch('/api/models').then(r=>r.json()).then(x=>x.fresh.checker_thinks['helper:test']==='low')`, 'it is kept'); await tidy('a new training'); await look('fresh');
    await post('training/' + encodeURIComponent('油畫') + '/create', {}); const [old, fresh] = [await training('水彩'), await training('油畫')], four = s => [s['描述模型'], s['檢查模型'], s['描述思考'], s['檢查思考']];
    assert.deepEqual([four(old), four(fresh)], [['ollama', 'ollama', {}, {'helper:test': 'high'}], ['ollama:second:35b', 'ollama', {}, {'helper:test': 'low'}]], 'only a new one begins with it');
    for (const width of [360, 390]) { await p.size(width, 844); await p.run(`document.querySelector('#modelBox').scrollTop=0`); await tidy('the choices at ' + width); } await look('phone'); await p.size(1366, 768); await p.run(`document.querySelector('#settingsDialog').close()`);
    // The conversation: the page says that the model thinks, and the server gets the level. What is chosen there is in the settings too.
    await p.click('#talkOpen'); assert.equal(await beside('talkThink'), 'off'); await p.pick('#talkThink', 'low'); assert.equal(await p.run(value('modelTalkThink')), 'low'); await model({answer: '好的', delay: .3, pace: .4});
    await p.type('#talkText', '在嗎'); await p.key('Enter', 13); await p.until(`document.querySelector('.turn:last-child .talk-wait strong').textContent==='正在思考'`, 'it says that it thinks'); await tidy('it thinks'); await look('talk'); await p.until(`${text('#talkSend')}==='送出'&&document.querySelector('.turn:last-child .answer').textContent==='好的'`, 'the answer without the thought');
    assert.equal((await model({pace: 0, delay: 0})).asked.think, 'low'); for (const width of [360, 390]) { await p.size(width, 844); await tidy('the conversation at ' + width); } await look('talk-phone');
    await p.pick('#talkModel', 'ollama:second:35b'); assert.equal(await beside('talkThink'), '', 'a phone has no room for what is not possible'); await tidy('a model without levels'); await p.size(1366, 768); await p.pick('#talkModel', fast); assert.equal(await beside('talkThink'), 'xhigh'); await p.click('#talkClose');
    // The words for a picture. A picture from before brings back what it was made with, and the choice for the next visit stays.
    await model({answer: 'A small wooden boat on a calm lake at dawn, thin fog above the water, soft light from the left, muted colours and fine grain.'}); await make('a small wooden boat'); assert.deepEqual(await p.run(`[data.jobs[0].options.helper,data.jobs[0].options.think]`), ['ollama', 'high']); assert.equal((await model({})).asked.think, 'high');
    await p.run(`document.querySelector('#helperThink').value='low';document.querySelector('#helperThink').dispatchEvent(new Event('change'))`); await p.run(`restore(data.jobs[0])`); await p.until(`helperThinks()==='high'&&!restoring`, 'as it was made'); assert.deepEqual(await p.run(`JSON.parse(localStorage['noctq.helperThink'])`), {'helper:test': 'low'});
    // Another tab follows at once, and a new visit finds everything. The page knows the levels before anybody asks the engines.
    const q = person(await browser.page(1366, 768)); await q.go(HOME); assert.deepEqual([await q.run(`[helper.value,helperThinks(),${value('talkModel')},${value('talkThink')},LEVELS]`)], [['ollama', 'low', fast, 'xhigh', {ollama: ['off', 'low', 'high'], 'ollama:second:35b': [], [fast]: ['off', 'low', 'high', 'xhigh']}]]);
    await q.run(`(()=>{for(const [id,v] of [['talkModel','ollama'],['talkThink','high'],['helperThink','high'],['helper','builtin']]){const s=document.querySelector('#'+id);s.value=v;s.dispatchEvent(new Event('change'));}})()`);
    await p.until(`${value('talkModel')}==='ollama'&&${value('modelTalk')}==='ollama'&&${value('talkThink')}==='high'&&${value('modelTalkThink')}==='high'&&helper.value==='builtin'&&helperLevels.of('ollama')==='high'`, 'the first tab has it too'); assert.deepEqual(q.problems, []);
    // The window of the training.
    await p.send('Page.bringToFront'); await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(`document.querySelectorAll('#trainChoice option').length>2`); await p.pick('#trainChoice', '水彩'); await p.until(`document.querySelector('#trainName')&&${value('trainChecker')}==='ollama'&&${value('trainCheckerThink')}==='high'`, 'the same as in the settings');
    await p.type('#trainLook', '柔和的水彩'); await p.run(`document.querySelector('#trainModels').scrollIntoView({block:'center'})`).catch(() => {}); await look('training');
  },
  // The switch that lets the phone in, with every answer that Tailscale may give. A stand-in answers, see fake_tailscale.py.
  async connect() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `connect-${name}.png`)); } };
    const home = path.join(folder, 'main', 'tailscale'), say = said => fs.writeFileSync(path.join(home, 'says.json'), JSON.stringify(said)), asked = () => fs.existsSync(path.join(home, 'asked.txt')) ? fs.readFileSync(path.join(home, 'asked.txt'), 'utf8').trim().split('\n').map(x => JSON.parse(x)) : [];
    const state = text('#phoneState'), how = text('[aria-controls=phoneBox] small'), warned = `document.querySelector('[aria-controls=phoneBox]').classList.contains('warned')`, power = shown('#phoneRow'), link = `document.querySelector('#phoneGo').checkVisibility()&&document.querySelector('#phoneGo').href`, URL = 'https://my-pc.yak-bebop.ts.net/';
    const now = said => { say(said); return p.run('phone.look()'); }, both = async (name, what) => { for (const [w, h, size] of [[390, 844, '-phone'], [360, 740, '-small'], [1366, 768, '']]) { await p.size(w, h); if (w < 800 && !await p.run(shown('#phoneBox'))) await group('phoneBox'); await tidy(what + ' at ' + w); await look(name + size); } };
    // Neither the page nor the settings run Tailscale. Only a look at this group does.
    await p.click('#settingsOpen'); await p.until(`${how}==='還沒打開'`); await sleep(300); assert.deepEqual(asked(), []);
    // Tailscale answers too late once, as on a busy computer. The next answer comes without a press.
    await p.run(`(()=>{const real=window.fetch;window.fetch=async(u,...r)=>{const a=await real(u,...r);if(u!=='/api/phone'||!r[0]?.method)return a;window.fetch=real;return Response.json({...await a.json(),state:'silent',link:''});};})()`);
    await group('phoneBox'); await p.until(`/^Tailscale 沒有回應。/.test(${state})&&${shown('#phoneAgain')}`, 'no answer in time'); await p.until(`/^要先登入 Tailscale。/.test(${state})`, 'not logged in'); assert.deepEqual(await p.run(`[${power},${link},${warned}]`), [false, false, false]); await both('login', 'not logged in');
    // What the person does in the other program is seen without a click.
    say({state: 'NeedsLogin', auth: 'https://login.tailscale.com/a/123', linger: 2}); await p.until(`${link}==='https://login.tailscale.com/a/123'`, 'the way to log in');
    for (const [name, words] of [['NeedsMachineAuth', '這台電腦要等你核准'], ['Stopped', 'Tailscale 現在沒有連線'], ['Starting', 'Tailscale 正在連線'], ['InUseOtherUser', '別的 Windows 帳號正在用']]) { await now({state: name}); await p.until(`${state}.startsWith('${words}')`, name); assert.equal(await p.run(power), false); await tidy(name); }
    await look('starting'); await now({down: true}); await p.until(`/^連不上 Tailscale。/.test(${state})&&/Failed to connect/.test(${text('#phoneSaid')})`, 'it does not run'); await both('not-running', 'it does not run');
    await now({https: false}); await p.until(power, 'ready'); assert.match(await p.run(state), /^還沒有打開。/); assert.equal(await p.run(`document.querySelector('#phoneOn').checked`), false); await both('off', 'switched off');
    const quiet = asked().length; await sleep(4500); assert.equal(asked().length, quiet, 'as long as nothing has to change, nobody asks'); assert.equal(asked().some(words => words[0] === 'serve'), false);
    // Tailscale wants the person to agree first: its words, its link, and it goes on by itself afterwards.
    await p.click('#phoneOn'); await p.until(`/^還差一步/.test(${state})`, 'one more step'); assert.equal(await p.run(link), 'https://login.tailscale.com/f/serve?node=nTEST00CNTRL'); assert.match(await p.run(text('#phoneSaid')), /^Serve is not enabled on your tailnet\.\nTo enable, visit:\n/);
    assert.deepEqual(await p.run(`[${how},${warned},document.querySelector('#settingsOpen').title.split('\\n').at(-1),${shown('#phoneCard')}]`), ['還差一步', true, '從手機連線：還差一步', false], 'seen from outside'); await both('consent', 'one more step');
    say({}); await p.until(shown('#phoneCard'), 'it goes on by itself'); assert.deepEqual(await p.run(`[${text('#phoneUrl')},${how},${warned},${shown('#phoneSaid')},${shown('#phoneHere')},document.querySelector('#phoneOn').checked]`), [URL, '已打開', false, false, false, true]);
    assert.equal(await p.run(`(p=>p.getAttribute('d').split('M').length-1)(document.querySelector('#phoneCode path'))===qrCode('${URL}').flat().filter(Boolean).length`), true, 'the code is the one of this address'); await both('on', 'switched on'); await weights('switched on');
    await p.run(`navigator.clipboard.writeText=async t=>{window.copied=t}`); await p.click('#phoneCopy'); await p.until(`window.copied==='${URL}'`); await p.until(`(t=>{const r=t.getBoundingClientRect(),e=document.elementsFromPoint(r.x+r.width/2,r.y+r.height/2);return !t.hidden&&t.contains(e[0])||getComputedStyle(t).pointerEvents==='none'&&t.closest('dialog[open]')?.id==='settingsDialog';})(document.querySelector('#toast'))`, 'the message lies on the settings');
    for (const fold of ['怎麼設定', '誰連得進來']) { await p.run(`[...document.querySelectorAll('#phoneBox .fold')].find(f=>f.textContent.includes('${fold}')).open=true`); } await both('folds', 'the notes'); await p.run(`document.querySelectorAll('#phoneBox .fold').forEach(f=>f.open=false)`);
    // It is on, and Tailscale is not: the group says so, and the gear as well.
    await p.key('Escape', 27); say({state: 'Stopped'}); await p.click('#settingsOpen'); await p.until(`${how}==='Tailscale 沒有連線'&&${warned}`, 'told beside the name'); assert.deepEqual(await p.run(`[${power},${shown('#phoneCard')}]`), [true, false]); await both('stopped', 'on without a connection');
    // Off counts at once. What is left in Tailscale is cleared as soon as that can be done.
    await p.click('#phoneOn'); await p.until(`/^已經關掉，手機連不進來了。Tailscale 裡還留著一條設定/.test(${state})`, 'off'); await tidy('something is left'); await look('left'); await now({}); await p.until(`/^還沒有打開。/.test(${state})`, 'cleared'); assert.equal(fs.readFileSync(path.join(home, 'serves.json'), 'utf8'), '{}');
    say({fail: 'error: Access denied: serve config denied'}); await p.click('#phoneOn'); await p.until(`/^沒有打開。/.test(${state})&&/Access denied/.test(${text('#phoneSaid')})`, 'refused'); await both('failed', 'refused');
    say({}); await p.click('#phoneAgain'); await p.until(shown('#phoneCard'), 'once more'); await p.click('#phoneOn'); await p.until(`/^還沒有打開。/.test(${state})`);
    // A press while the page is just looking is not lost.
    say({hang: 1}); await p.run('phone.look()'); await sleep(200); say({}); await p.click('#phoneOn'); assert.equal(await p.run(state), '正在打開…'); await p.until(shown('#phoneCard'), 'pressed during a look'); await p.click('#phoneOn'); await p.until(`/^還沒有打開。/.test(${state})`);
    // The program is gone, or was never there. And the workbench does not answer.
    fs.renameSync(path.join(folder, 'main', 'tailscale.cmd'), path.join(folder, 'main', 'gone.cmd')); await p.key('Escape', 27); await p.click('#settingsOpen'); await p.until(`/^這台電腦還沒有 Tailscale。/.test(${state})`, 'not installed'); assert.deepEqual(await p.run(`[${power},${link}]`), [false, 'https://tailscale.com/download/windows']); await both('missing', 'not installed');
    fs.renameSync(path.join(folder, 'main', 'gone.cmd'), path.join(folder, 'main', 'tailscale.cmd')); await p.until(power, 'installed a moment ago');
    await p.run(`(()=>{const real=window.fetch;window.fetch=(u,...r)=>u==='/api/phone'?Promise.reject(new TypeError('gone')):real(u,...r)})()`); await p.click('#phoneOn'); await p.until(`/^連不上工作台。/.test(${state})&&!document.querySelector('#phoneOn').checked&&${shown('#phoneAgain')}`, 'no answer'); await tidy('no answer');
  },
  // The whole page through the address of the private network, on a phone.
  async away() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `away-${name}.png`)); } };
    const {url} = way, turned = on => p.until(`phoneState.textContent.startsWith('${on ? '已經打開' : '已經關掉'}')`);
    await p.click('#settingsOpen'); await group('phoneBox'); await p.until(shown('#phoneRow')); await p.click('#phoneOn'); await turned(true); await p.size(390, 844); await p.touch(true);
    await p.go(url); assert.deepEqual(await p.run(`[location.origin,isSecureContext,location.hostname]`), ['https://my-pc.yak-bebop.ts.net', true, 'my-pc.yak-bebop.ts.net']); await tidy('the start on a phone'); await look('start'); await p.touch(false);
    await make('a small wooden boat'); await tidy('a picture on a phone'); await look('picture'); assert.equal(await p.run(`document.querySelector('#canvasPhoto').src.startsWith('${url}')`), true);
    // What asks for the address by itself: the figures of the card, the picture of the library, a selection with its mask, and the package.
    assert.equal(await p.run(`fetch('/api/gpu-status').then(r=>r.status)`), 200); await p.click('#historyToggle'); await p.until(`[...document.querySelectorAll('#jobs img')].some(i=>i.naturalWidth>0)`, 'the library has its pictures'); await tidy('the library on a phone'); await look('library'); await p.click('#historyClose');
    await p.file('#file1', [path.join(folder, 'base.png')]); await p.until(shown('#thumb1')); await p.click('#regionPanel summary'); await p.click('#drawOpen'); await p.until(`document.querySelector('#drawDialog').open&&document.querySelector('#drawCanvas').width>0&&!document.querySelector('#drawPaint').disabled`); await sleep(300);
    const [left, top, wide, high] = await p.run(`(r=>[r.left,r.top,r.width,r.height])(document.querySelector('#drawCanvas').getBoundingClientRect())`); await p.drag([left + wide * .4, top + high * .4], [left + wide * .6, top + high * .6]); await p.until(`/可修改/.test(${text('#maskStats')})`); await p.click('#drawApply'); await p.until(`!document.querySelector('#drawDialog').open`);
    await make('Change the middle to a red ball'); await look('selection'); assert.deepEqual(await p.run(`Promise.all([fetch('/api/jobs/'+data.jobs[0].id+'/mask'),fetch('/api/jobs/'+data.jobs[0].id+'/replay-package',{method:'POST',headers:{'X-NoctQ-Board':'1','X-NoctQ-Replay':'1'}})]).then(all=>all.map(r=>r.status))`), [200, 200], 'the mask and the package');
    // What only the computer can do stays, and says so.
    await isle.open(); await isle.press('rare'); await p.until(shown('#comfyHome')); assert.match(await p.run(text('#comfyHome')), /只在電腦上打得開/); await tidy('the card on a phone'); await look('card'); await isle.shut();
    await p.run(`workflowInspector.show(data.jobs[0])`); await p.until(shown('#graphOpen'), 'the workflow is there'); assert.equal(await p.run(shown('#graphAway')), true); await tidy('the workflow on a phone'); await look('workflow'); await p.run(`document.querySelector('#workflowInspector').close()`);
    for (const [w, h] of [[360, 740], [390, 844]]) { await p.size(w, h); await p.click('#settingsOpen'); await p.until(`${text('[aria-controls=phoneBox] small')}==='已打開'`, 'told beside the name'); await tidy('the list at ' + w); await look('settings-' + w); await group('phoneBox'); await p.until(`${shown('#phoneCard')}&&${shown('#phoneHere')}`); await tidy('the switch at ' + w); await look('switch-' + w); if (w === 360) await p.run(`document.querySelector('#settingsDialog').close()`); }
    // Off from here: it closes the way that the page has come.
    assert.deepEqual(p.problems, [], 'nothing went wrong until here'); await p.click('#phoneOn'); await turned(false); assert.match(await p.run(text('#phoneState')), /要到電腦上用原本的網址才能再打開/); await look('closed');
    assert.equal(await p.run(`fetch('/api/jobs').then(r=>r.status)`), 400); await p.size(1366, 768); await p.go(HERE); assert.equal(await p.run(`data.jobs.length`), 2, 'and the computer goes on'); p.problems.length = 0;
  },
  // A phone in the middle of something: its network goes, or its screen. The computer works on, and the page finds out by itself.
  async gone() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `gone-${name}.png`)); } };
    const says = text('#runtimeState'), done = async (n, what) => { for (const end = Date.now() + 30000; Date.now() < end; await sleep(100)) if ((await (await fetch(HERE + 'api/jobs')).json()).jobs.filter(j => j.status === 'done').length >= n) return; throw Error(what); };
    const back = async (n, what) => { await p.until(`${finished(n)}&&${shown('#canvasPhoto')}&&document.querySelector('#canvasPhoto').src.includes(data.jobs[0].id)&&document.querySelector('#canvasPhoto').naturalWidth>0`, what, 8000); };
    const model = values => control(values, ollama).then(r => r.json()); await p.size(390, 844);
    // No network while a picture is drawn.
    await control({steps_delay: .15}); await send('a small wooden boat'); await p.until(`!!data.active`); way.cut(); await p.until(`${says}==='連不上工作台，正在重連'`, 'it says what is the matter'); await tidy('without a network'); await look('lost');
    await done(1, 'the computer goes on without the phone'); await sleep(1500); way.join(); await back(1, 'the picture is there without a click'); await p.until(`${says}==='工作台閒置'`); await tidy('back again'); await look('back');
    // The screen goes off: the page stands still, and its connections are gone when it wakes up.
    await send('a red kite over the sea'); await p.until(`!!data.active`); await p.send('Page.setWebLifecycleState', {state: 'frozen'}); way.cut(); await done(2, 'also while the page sleeps'); way.join(); await p.send('Page.setWebLifecycleState', {state: 'active'});
    assert.equal(await p.run(`document.visibilityState`), 'hidden'); const other = person(await browser.page(390, 844)); await other.send('Page.bringToFront'); await p.send('Page.bringToFront'); await p.until(`document.visibilityState==='visible'`); await back(2, 'it wakes up with the picture');
    // The answer to the sending is lost, and the picture is not. The page does not claim that nothing was sent, and the words stay until the workbench says that they arrived.
    await control({steps_delay: .01}); way.lose('POST /api/jobs'); await send('a quiet harbour'); await p.until(`/^連不上工作台。無法確認是否已送出，請先看圖庫/.test(${text('#error')})`, 'it is not sure'); await look('unsure'); assert.equal(await p.run(`prompt.value`), 'a quiet harbour'); await p.click('#error .text-action'); assert.deepEqual(await p.run(`[${shown('#history')},${shown('#error')},prompt.value]`), [true, false, 'a quiet harbour'], 'one press leads to the list, and the words stay'); await p.click('#historyClose');
    await done(3, 'it had arrived'); await p.until(`data.jobs.length===3&&data.jobs[0].status==='done'`, 'and is found in the list', 8000); await p.until(`prompt.value===''&&!${shown('#error')}&&document.body.innerText.includes('剛才那句已經送出了。')`, 'then the box is empty and says why', 8000);
    // A photo as the camera of a phone stores it: lying on its side, with a note that says so.
    await p.file('#file1', [path.join(folder, 'camera.jpg')]); await p.until(shown('#thumb1'), 'the photo of the phone'); await p.type('#prompt', 'make it an evening'); await make('', 1); await p.hover('#home'); await tidy('an edited photo'); await look('photo');
    assert.equal(await p.run(`document.querySelector('#canvasPhoto').naturalHeight>document.querySelector('#canvasPhoto').naturalWidth`), true, 'it stands as it was taken');
    // A conversation: what has come stays and says that it is not all.
    const turn = part => `(document.querySelector('.turn:last-child ${part}')?.textContent??'')`; await model({answer: '第一句。' + '然後還有下一句。'.repeat(60), pace: .02, delay: 0}); await p.click('#talkOpen'); await p.until(shown('.talk-hello'));
    await p.type('#talkText', '說長一點'); await p.click('#talkSend'); await p.until(`${turn('.answer')}.length>40`, 'it comes word by word'); way.cut(); await p.until(`/連線斷了，正在接回去。電腦上會繼續寫。/.test(${turn('')})`, 'it is cut off, and says so'); assert.equal(await p.run(`${turn('.answer')}.length>40`), true); await tidy('a part of an answer'); await look('talk');
    // The computer went on with it, so nobody asks again.
    way.join(); await p.until(`!pollingError&&${turn('.answer')}.length===${4 + 8 * 60}&&!/連線/.test(${turn('')})&&document.querySelector('#talkSend').textContent==='送出'`, 'the whole answer comes by itself'); await model({answer: '這次說完了。', pace: 0}); await p.key('Escape', 27); await p.run(`document.querySelector('#talkClose')?.click()`);
    // A backup is followed to its end, however long the phone was away.
    await p.run(`(()=>{const real=window.fetch,wait=window.setTimeout;window.ended=false;window.followed=0;window.setTimeout=(f,ms,...r)=>wait(f,ms===1000||ms===5000?30:ms,...r);window.fetch=async(u,...r)=>{const a=await real(u,...r);if(!String(u).startsWith('/api/backup')||window.ended)return a;window.followed++;return Response.json({...await a.json(),folder:'D:/there',running:{do:'backup',done:3,total:9,text:'圖片'}});};})()`);
    await p.click('#settingsOpen'); await group('backupBox'); await p.until(`/^正在備份/.test(${text('#backupNote')})`); await p.run(`document.querySelector('#backupNow').onclick()`); await p.until('window.followed>4'); way.cut(); await sleep(1500); const before = await p.run('window.followed'); way.join(); await p.until(`window.followed>${before}`, 'it is looked after again', 8000); await p.run('window.ended=true'); await p.until(`!/^正在備份/.test(${text('#backupNote')})`, 'the end is told', 8000);
    // The switch itself.
    await p.run(`document.querySelector('#settingsDialog').close()`); await p.click('#settingsOpen'); await group('phoneBox'); await p.until(shown('#phoneCard')); way.cut(); await p.run('phone.look()'); await p.until(`/^連不上工作台。/.test(${text('#phoneState')})`); way.join(); await p.until(`/^已經打開/.test(${text('#phoneState')})&&${shown('#phoneCard')}`, 'it looks again by itself', 9000);
    p.problems.length = 0; // The lost requests.
  },
  // The i beside a function says what it is for: under the mouse, with the keyboard and on a tap.
  async tips() {
    const bubble = `document.querySelector('#tipBubble')`, gone = `!${bubble}`;
    const inside = `(()=>{const r=${bubble}.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight})()`;
    await p.until(`/。/.test(document.querySelector('#presetTip').ariaLabel)`, 'the sizes say what they are for');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('.tip')].filter(x=>!/^說明：./.test(x.ariaLabel)||/。。|：。|undefined/.test(x.ariaLabel)).map(x=>x.outerHTML)`), [], 'every i has words');
    await p.hover('#presetTip'); await p.until(shown('#tipBubble'), 'the mouse shows it'); assert.equal(await p.run(inside), true); await tidy('a tip');
    assert.equal(await p.run(`${bubble}.textContent`), await p.run(`document.querySelector('#presetTip').ariaLabel.slice(3)`));
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'tip.png'));
    await p.hover('#prompt'); await p.until(gone, 'and it leaves with the mouse');
    // In a dialog the first Escape closes only the bubble.
    await p.click('#settingsOpen'); await p.run(`document.querySelector('#settingsDialog .tip').focus({focusVisible:true})`);
    await p.until(shown('#tipBubble'), 'the keyboard shows it'); assert.equal(await p.run(inside), true); await tidy('a tip in a dialog');
    await p.key('Escape', 27); assert.deepEqual(await p.run(`[${gone},document.querySelector('#settingsDialog').open]`), [true, true]);
    await p.key('Escape', 27); await p.until(`!document.querySelector('#settingsDialog').open`);
    await p.click('#artMenu summary'); await p.click('#artMenu .tip'); await p.until(shown('#tipBubble')); assert.equal(await p.run(`document.querySelector('#artMenu').open`), true, 'the menu stays open');
    await p.size(390, 844); await sleep(200); await p.run(`document.querySelector('#artMenu').open=true`);
    await p.click('#artMenu .tip'); await p.until(shown('#tipBubble')); assert.equal(await p.run(inside), true, 'it fits on a phone'); await tidy('a tip on a phone');
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'tip-phone.png'));
  },
  // Jobs that start from one button, and the kinds of background.
  async kinds() {
    await guess();
    const last = `data.jobs[0]`, option = key => p.run(`${last}.options.${key}??null`), menu = () => p.click('#deeds summary');
    const background = async value => { await p.click('#exampleMenu summary'); await tidy('more'); await p.click(value); await p.key('Escape', 27); };
    const started = async (count, what) => { await p.until(finished(count), what); await p.until(`${shown('#canvasPhoto')}&&document.querySelector('#canvasPhoto').src.includes(data.jobs[0].id)`, what + ' is on the canvas'); };
    await background('#backdropTile');
    assert.match(await p.run(text('#backdropChip')), /無縫圖樣/);
    await make('blue waves on cloth');
    assert.equal(await option('backdrop'), 'tile');
    await menu(); assert.deepEqual(await p.run(`[...document.querySelectorAll('#deeds .deed')].filter(e=>e.checkVisibility()).map(e=>e.id)`), [], 'nothing that would break the seam is offered'); await tidy('a pattern'); await p.key('Escape', 27);
    await p.click('#viewTiles');
    assert.match(await p.run(`getComputedStyle(document.querySelector('#canvasTiles')).backgroundImage`), /\/image\//);
    await tidy('tiles');
    await p.click('#viewTiles');
    await background('text=透明');
    await make('a paper boat');
    assert.equal(await option('backdrop'), 'none');
    assert.equal(await p.run(`document.querySelector('#canvasPhoto').classList.contains('clear')&&!!document.querySelector('#reel .clear')`), true, 'a checkerboard shows what is see-through');
    assert.equal(await p.run(`(()=>{const r=document.querySelector('#canvasPhoto').getBoundingClientRect();return Math.abs(r.width/r.height-16/9)<.02})()`), true, 'the checkerboard ends with the picture');
    assert.equal(await p.run(shown('#backdropChip')), false, 'it was for that picture');
    await make('a wooden house by a lake');
    assert.equal(await option('backdrop'), null);
    await p.type('#prompt', 'half a thought');
    await menu(); await tidy('deeds');
    assert.match(await p.run(text('#refineNote')), /2736 × 1536/);
    await p.click('#refineNow');
    await started(4, 'the refined picture');
    assert.equal(await option('refine'), true);
    assert.match(await p.run(text('#canvasSize')), /2736 × 1536/);
    assert.equal(await p.run(`studio.box('new').text`), 'half a thought', 'the draft is left alone');
    await p.click('#canvasCompare');
    await p.until(shown('.v154-compare-controls'), 'a larger version of the same picture gets the slider');
    await tidy('refined compare');
    await p.key('Escape', 27);
    await p.click('#canvasInfo');
    await p.click('text=再精修一次');
    await started(5, 'the picture refined again');
    await p.until(`!${shown('#emergencyStop')}`);
    await p.key('Escape', 27);
    await p.run(`studio.show(data.jobs.find(j=>asked(j)==='a wooden house by a lake'&&!j.reference_url))`);
    await p.until(`document.querySelector('#canvasPhoto').naturalWidth===1920`);
    await menu(); await p.click('text=9:16');
    await started(6, 'the extended picture');
    assert.deepEqual([await option('extend'), await option('extend_only')], ['9:16', true]);
    await p.click('#canvasInfo');
    assert.match(await p.run(text('#infoNotes')), /原圖的像素/);
    assert.match(await p.run(text('#infoPrompt')), /灰色區域/, 'the panel has the words the model got');
    await p.click('#infoClose');
    // The same from the box, with a picture from disk and no words.
    await p.type('#prompt', ' '); await p.key('Backspace', 8);
    await p.file('#file1', [path.join(folder, 'base.png')]);
    await p.until(shown('#thumb1'));
    await p.until(`document.querySelector('#size').options[4].disabled`, 'the shape it has already is not offered');
    assert.equal(await p.run(`document.querySelector('#submit').disabled`), true);
    await p.pick('#size', '1:1');
    assert.match(await p.run(text('#sizenote')), /延伸到/);
    assert.equal(await p.run(text('#submit')), '開始延伸');
    await background('#backdropNone');
    assert.equal(await p.run(`document.querySelector('#size').value`), '', 'one of the two at a time');
    assert.equal(await p.run(text('#submit')), '開始去背');
    await tidy('cut out');
    await control({steps_delay: .2});
    await p.click('#submit');
    await p.until(`!!data.active&&data.jobs[0].preview>0&&${shown('#isleMark .i-chip img')}`, 'the picture so far'); await isle.open(); await isle.press('sent'); await p.until(shown('.i-sent'), 'the words the model gets are shown while it draws');
    assert.match(await p.run(text('.i-sent')), /transparent background/);
    await tidy('sent words'); await phones('sent words'); assert.equal(await p.run(shown('.i-sent')), true, 'they stay unfolded'); await control({steps_delay: .02}); await isle.shut();
    await started(7, 'the picture without its background');
    assert.deepEqual([await option('backdrop'), await option('cutout_only')], ['none', true]);
    assert.equal(await p.run(`document.querySelector('#submit').disabled`), true, 'a second click does nothing');
    await p.click('#canvasInfo'); await p.click('text=套用同樣設定');
    await p.until(`${text('#submit')}==='開始去背'&&!document.querySelector('#submit').disabled`, 'the settings come back');
    await p.click('#canvasInfo').catch(() => { });
    await p.run(`workflowInspector.show(data.jobs[0])`);
    await p.until(shown('#graphFields'), 'the workflow can be read');
    await guessed(4);
  },
  // The local model looks at the finished picture and says what is missing.
  async followed() {
    const seen = (...points) => control({seen: JSON.stringify({points: points.map(([want, seen, verdict]) => ({want, seen, verdict}))})});
    const answered = `data.jobs[0].result?.followed&&!data.looking`;
    await seen(['一隻狐狸', '一隻狐狸', 'yes']);
    await make('一隻狐狸');
    await p.until(answered, 'the picture is compared');
    assert.equal(await p.run(shown('#canvasChecks')), false, 'nothing to say about a picture that fits');
    assert.deepEqual(await p.run(`[${text('#aboutWords')},${shown('#said')}]`), ['一隻狐狸', false], 'the words are below the picture, and no line about a comparison that found nothing');
    await p.click('#canvasInfo');
    assert.match(await p.run(text('#infoPoints')), /✓一隻狐狸$/);
    await tidy('all there');
    await seen(['兩隻狐狸', '只有一隻狐狸', 'no'], ['雪地', '雪地', 'yes'], ['左手舉起', '看不清楚', 'unsure'], ...[1, 2, 3, 4, 5, 6].map(n => [`第 ${n} 棵長滿雪的樹`, '看得到', 'yes']));
    await p.size(1400, 520); // A low window: the panel has room to scroll.
    const still = await p.run(room), facts = `Math.round(document.querySelector('#infoFacts').getBoundingClientRect().top)`;
    await p.click('#infoLook'); await p.hover('#infoFacts'); const read = await p.run(facts);
    await p.until(`/只有一隻狐狸/.test(${text('#infoPoints')})&&!data.looking`, 'it looks again');
    assert.equal(await p.run(`document.querySelectorAll('#infoPoints li').length`), 9);
    assert.equal(await p.run(room), still, 'a long answer leaves the picture alone');
    assert.ok(Math.abs(await p.run(facts) - read) < 3, 'what is being read stays where it is');
    await p.size(1400, 900);
    assert.deepEqual(await p.run(`[document.querySelector('#canvasFrame').getBoundingClientRect().right<=document.querySelector('#info').getBoundingClientRect().left+1,${shown('#info')}]`), [true, true], 'the panel lies over the words, which it says itself, and never over the picture');
    assert.match(await p.run(text('#saidPoints')), /^✗兩隻狐狸看到的是：只有一隻狐狸？/, 'what is missing comes first');
    assert.equal(await p.run(`!!document.querySelector('#reel .tile.warned')`), true, 'the strip marks it');
    await tidy('something is missing');
    await p.key('Escape', 27);
    // New work does not wait for the model that looks.
    await control({steps_delay: 1.5});
    await p.until('!data.looking', 'the last look is over');
    await p.click('#canvasInfo'); await p.click('#infoLook');
    await p.until(`!!data.looking?.now&&/正在看圖/.test(${text('#infoLookNote')})&&/看圖核對中/.test(${text('#runtimeState')})`, 'the page says what the card does');
    await tidy('looking');
    await p.key('Escape', 27);
    await control({steps_delay: .01, seen: 'no JSON'});
    const start = Date.now();
    await make('a green teapot');
    assert.ok(Date.now() - start < 9000, 'the new picture came first');
    await p.until(`data.looking?.failed?.id===data.jobs.find(j=>j.prompt!=='a green teapot').id`, 'both were looked at');
    await p.run(`studio.show(data.jobs.find(j=>j.id===data.looking.failed.id))`);
    await p.click('#canvasInfo');
    assert.match(await p.run(text('#infoLookNote')), /沒有核對成功/);
    await p.key('Escape', 27);
    await p.click('#settingsOpen');
    await p.until(`document.querySelector('#settingsDialog').open`);
    await p.click('#followCheck');
    await tidy('settings');
    await p.key('Escape', 27);
    await make('a yellow lighthouse');
    assert.deepEqual(await p.run(`[data.jobs[0].options.follow??null,data.jobs[0].result.followed??null]`), [null, null], 'it can be turned off');
  },
  // A picture that misses something is drawn once more. Both stay, and the page leads from one to the other.
  async redraw() {
    const answer = (...points) => JSON.stringify({points: points.map(([want, seen, verdict]) => ({want, seen, verdict}))});
    const without = answer(['風箏', '只有一條線', 'no']), complete = answer(['風箏', '在天空中央', 'yes']);
    await control({seen: [without, complete], steps_delay: .15}); // Slow enough for the page to see it at work.
    await make('小孩放風箏');
    await p.until(`data.jobs.length===2&&!!data.redrawing`, 'it starts by itself');
    await control({steps_delay: .01});
    await p.until(finished(2), 'the second picture is ready');
    await p.until(`studio.current()===data.jobs[0].id`, 'the page moves on to the new one');
    await p.until(`${isle.says}==='畫好了'`); await isle.open(); assert.match(await p.run(text('#isleSub')), /上一張沒有照做「風箏」，所以補畫了這張/);
    await tidy('drawn again, on the page of the island'); await isle.press('first'); await p.until(`studio.current()===data.jobs[1].id&&!${shown('#isleSheet')}`, 'the one before is a press away');
    await p.run(`studio.show(data.jobs[0])`); await p.until(`studio.current()===data.jobs[0].id`);
    await tidy('drawn again');
    await p.until(`data.jobs[0].result?.followed?.level==='ok'&&!data.looking`, 'the second one is compared as well');
    assert.equal(await p.run(shown('#canvasRedraw')), false);
    await p.click('#canvasInfo');
    assert.match(await p.run(text('#infoNotes')), /這張是補畫的。第一張沒有照做：風箏。/);
    assert.match(await p.run(text('#infoPrompt')), /畫面中必須清楚看到：風箏。$/);
    assert.equal(await p.run(text('#infoRedraw')), '看第一張');
    await tidy('info of the second');
    await p.click('#infoRedraw');
    await p.until(`studio.current()===data.jobs[1].id&&${text('#infoRedraw')}==='看補畫的那張'`, 'the first one leads back');
    assert.equal(await p.run(shown('#canvasRedraw')), false, 'one repeat is enough');
    await p.key('Escape', 27);
    // The user sends something else while the page repeats a picture that nobody asked for.
    await control({seen: [without, complete], steps_delay: .15});
    await send('小孩放風箏');
    await p.until(`!!data.redrawing&&data.jobs.length===4&&/補畫中/.test(${text('#runtimeState')})`, 'the page says that it repeats', 40000);
    await tidy('repeating');
    await isle.open(); assert.match(await p.run(text('#isleSub')), /^自動重畫/); assert.equal(await p.run(`document.querySelector('#isleWay [aria-current]')?.checkVisibility()`), true);
    await p.click('#isleFoot [data-act=show]'); await p.until(`!!data.active&&studio.current()===data.active`, 'the island leads to the picture that is drawn');
    await p.click('#home');
    await control({steps_delay: .01});
    await make('a green teapot');
    assert.equal(await p.run(`data.jobs.length===4&&data.jobs[0].prompt.startsWith('a green teapot')&&!data.jobs.some(j=>j.status!=='done')`), true, 'the repeat made way and left nothing');
    // By hand, when it is turned off.
    await p.click('#settingsOpen');
    await p.until(`document.querySelector('#settingsDialog').open`);
    await p.click('#redrawCheck');
    await tidy('settings');
    await p.key('Escape', 27);
    await control({seen: [without]});
    await make('小孩放風箏');
    await p.until(shown('#canvasRedraw'), 'the button is beside the warning');
    await sleep(500);
    assert.equal(await p.run(`data.active`), null, 'nothing starts by itself');
    await tidy('by hand');
    assert.equal(await p.run(text('#canvasRedraw')), '現在補'); for (const [w, h] of [[390, 844], [360, 640], [1366, 768]]) { await p.size(w, h); await sleep(150); await tidy('one line for the result, ' + w); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `result-${w}.png`)); }
    await p.click('#canvasRedraw');
    await p.until(`data.jobs.length===6&&${finished(6)}&&studio.current()===data.jobs[0].id`, 'the second one is on the canvas');
    assert.deepEqual(await p.run(`data.jobs[0].options.missed`), ['風箏']);
    // Up to three times by itself. Only a better one comes to the front, and the line offers the others.
    await p.until('!data.looking'); await p.run(`redrawCheck.checked=true;redrawCheck.dispatchEvent(new Event('change'))`); await p.pick('#redrawTimes', '2'); await control({seen: [without], steps_delay: .1}); await make('小孩放風箏');
    const said = `[${shown('#repairSays')}&&${text('#repairSays')},${shown('#canvasRedraw')}&&${text('#canvasRedraw')}]`;
    await p.until(`!!data.redrawing&&JSON.stringify(${said})==='["正在再畫一張","不用了"]'`, 'the line says what goes on'); await tidy('drawn once more'); const first = await p.run('studio.current()');
    await p.until(`JSON.stringify(${said})==='["正在再畫一張，第 2 次","不用了"]'`, 'the second time', 40000); await p.click('#canvasRedraw'); await control({steps_delay: .01}); await p.until('!data.active&&!data.looking&&data.jobs.length===8', 'it ends, and leaves nothing');
    assert.deepEqual(await p.run(`[studio.current(),${said},families(data.jobs).find(f=>f.id===familyOf(data.jobs[0])).shown.id,data.jobs[0].result.behind]`), [first, [false, '看第二張'], first, true], 'the first one stays in front');
    await p.click('#canvasRedraw'); await p.until(`studio.current()!=='${first}'`, 'the second one is a press away');
    // A broken one is drawn once more at once.
    await p.run(`{const x=document.querySelector('#mendCheck');x.checked=true;x.onchange();}`); await control({mode: 'black once', seen: [complete]}); await send('小孩放風箏'); await p.until(`data.jobs.length===10&&${finished(10)}&&studio.current()===data.jobs[0].id&&!data.looking`, 'the good one is on the canvas'); assert.deepEqual(await p.run(`[data.jobs[0].options.round,${shown('#said')}]`), [0, false]);
    // What is missing in a picture that was changed since is added to the newest one.
    await control({seen: [without]}); await p.run(`redrawCheck.checked=false;redrawCheck.dispatchEvent(new Event('change'))`); await make('小孩放風箏'); await p.until(shown('#canvasRedraw')); const old = await p.run('data.jobs[0].id');
    await control({seen: [complete]}); await p.click('#canvasEdit'); await make('大衣改成紅色'); await p.until('!data.looking'); await p.run(`studio.show(data.jobs.find(j=>j.id==='${old}'))`); await p.click('#canvasRedraw'); await sleep(400); assert.deepEqual(await p.run('[prompt.value,data.jobs.findIndex(j=>j.id===previous?.id),studio.making()]'), ['補上風箏', 0, true]);
  },
  async size() {
    await guess();
    const note = () => p.run(text('#sizenote')), fill = (id, value) => p.run(`{const x=document.querySelector('${id}');x.value='${value}';x.dispatchEvent(new Event('input',{bubbles:true}));}`);
    const pick = value => p.run(`{const x=document.querySelector('#aspect');x.value='${value}';x.onchange();}`), look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `size-${name}.png`)); } };
    await p.click('#setOpen'); assert.equal(await p.run(shown('#ownRow')), false);
    // A phone that is held upright: one press, no numbers to type. From there the own size begins with these numbers.
    await p.click('#shapeQuick [data-pick=phone]'); assert.deepEqual(await p.run(`[wantedAspect,document.querySelector('#shapeQuick [data-pick=phone]').getAttribute('aria-pressed'),${shown('#ownRow')}]`), ['820x1200', 'true', false]); assert.match(await note(), /存成 820 × 1200/); await tidy('the size of a phone'); await look('phone-on-a-computer');
    await pick('own'); assert.equal(await p.run(`document.querySelector('#ownWidth').value+'x'+document.querySelector('#ownHeight').value`), '820x1200');
    await pick('9:16'); await pick('own');
    assert.equal(await p.run(`document.querySelector('#ownWidth').value+'x'+document.querySelector('#ownHeight').value+document.activeElement.id`), '1088x1920ownWidth', 'it begins with the size that was there');
    await fill('#ownWidth', '820'); await fill('#ownHeight', '1200');
    assert.match(await note(), /^先畫 1184 × 1728，存成 820 × 1200/);
    await tidy('a typed size'); await look('own');
    // A size that cannot be drawn says what can, and nothing is sent.
    await fill('#ownHeight', '9000');
    assert.match(await note(), /256 到 4096/);
    assert.equal(await p.run(`document.querySelector('#ownWidth').getAttribute('aria-invalid')`), 'true');
    await p.type('#prompt', 'a red fox'); await p.click('#setOpen'); assert.equal(await p.run(shown('#ownRow')), false, 'the field is put away'); await p.click('#submit'); await sleep(300);
    assert.match(await p.run(`document.querySelector('#ownWidth').validationMessage+document.activeElement.id`), /256 到 4096.*ownWidth$/, 'it says why nothing was sent');
    assert.equal(await p.run('data.jobs.length'), 0);
    // A half number keeps the fields, and another shape is free again.
    await fill('#ownWidth', '820.5'); assert.equal(await p.run(shown('#ownRow')), true); assert.match(await note(), /256 到 4096/);
    await pick('16:9'); assert.equal(await p.run(`document.querySelector('#form').checkValidity()`), true, 'a hidden field stops nothing');
    await pick('own'); await fill('#ownWidth', '820'); await fill('#ownHeight', '1200');
    // Enter in the width goes on to the height, and then to the words.
    await p.run(`document.querySelector('#ownWidth').focus()`); await p.key('Enter', 13); assert.equal(await p.run('document.activeElement.id'), 'ownHeight');
    await p.key('Enter', 13); assert.equal(await p.run('document.activeElement.id'), 'prompt'); assert.equal(await p.run('data.jobs.length'), 0, 'nothing was sent');
    await p.click('#submit'); await p.until(finished(1), 'the picture');
    assert.deepEqual(await p.run(`[data.jobs[0].result.size,data.jobs[0].options.aspect]`), [[820, 1200], '820x1200']);
    // On a phone too, and the choice stays after a visit.
    await p.phone(390, 844); await p.go(await p.run('location.href')); await p.run(`studio.make(true)`); await p.until(shown('#setOpen')); if (!await p.run(shown('#setBox'))) await p.click('#setOpen'); await p.until(shown('#shapeQuick')); await p.click('#shapeQuick [data-pick=phone]'); assert.equal(await p.run('wantedAspect'), '820x1200'); await tidy('the size of this phone'); await look('phone');
    await p.go(await p.run('location.href')); await p.until(`document.querySelector('#aspect').value==='phone'`, 'the phone is kept'); await p.phone(1366, 860, false).catch(() => {}); await p.go(await p.run('location.href')); await p.run(`studio.make(true)`); if (!await p.run(shown('#setBox'))) await p.click('#setOpen'); await pick('own');
    // Larger than the model draws: no more detail, and the line says so.
    await fill('#ownWidth', '2400'); await fill('#ownHeight', '3600');
    assert.match(await note(), /再放大成 2400 × 3600，細節不會變多/);
    // The choice stays after a visit, and an old picture brings its size back.
    await p.go(await p.run('location.href')); await p.until(`document.querySelector('#aspect').value==='own'`, 'the choice is kept');
    assert.equal(await p.run(`document.querySelector('#ownWidth').value`), '2400');
    await pick('1:1'); assert.equal(await p.run(shown('#ownRow')), false);
    await p.run(`restore(data.jobs[0])`); await p.until(`document.querySelector('#aspect').value==='phone'&&wantedAspect==='820x1200'`, 'the size of the old picture'); await pick('own');
    await p.size(390, 844); await tidy('a typed size on a phone'); await look('own-phone'); await p.size(1366, 860);
    // A second picture makes the result no smaller, and the settings say the size that comes.
    await p.file('#file1', [path.join(folder, 'base.png')]); await p.until(shown('#thumb1'));
    await p.until(`/原圖 1280 × 960 → 輸出約 1280 × 960$/.test(${text('#sizenote')})`, 'alone');
    await p.file('#file2', [path.join(folder, 'small.png')]); await p.until(shown('#thumb2')); await sleep(100);
    assert.match(await note(), /原圖 1280 × 960 → 輸出約 1280 × 960/);
    // The clock while it is drawn starts at the time that stood there, or tells none where none is known.
    const clocks = [];
    for (const value of ['quality', 'draft']) {
      await p.run(`(x=>{x.value='${value}';x.onchange();})(document.querySelector('#preset'))`); await p.type('#prompt', 'wear the hat of pic2'); const before = await p.run('measuredSeconds()');
      await p.until(`(s=>s==null?s:Math.round(s))(taskSteps.expected())===${before}`, 'the line of the steps says the same time, or that nobody knows it');
      await make('wear the hat of pic2'); clocks.push([before, await p.run('measuredFor(data.jobs[0])')]);
      if (clocks.length === 1) assert.deepEqual(await p.run(`(j=>[j.result.size,j.options.helper_size,j.helpers.length])(data.jobs[0])`), [[1280, 960], 'original', 1]);
    }
    assert.deepEqual(clocks, [[30, 30], [null, null]]);
    // Sent from another page: the size of the picture that it changes is known when that one is in the list.
    assert.deepEqual(await p.run(`(([,k])=>[measuredFor({...k,id:'elsewhere'}),measuredFor({...k,id:'elsewhere',options:{...k.options,previous:k.id}})])(data.jobs)`), [null, 30]);
    await guessed(2);
  },
  async steps() {
    const choose = value => p.run(`{const x=document.querySelector('#preset');x.value=${JSON.stringify(value)};x.onchange();}`);
    const last = 'data.jobs[0]', open = async () => { await p.click('#exampleMenu summary'); await p.until(`document.querySelector('#exampleMenu').open`); };
    const sizes = () => p.run(`[...document.querySelector('#preset').options].map(x=>x.value).join()`);
    assert.equal(await sizes(), 'ultra,quality,draft', 'with every step the small size saves time');
    await make('a red fox');
    assert.deepEqual(await p.run(`[${last}.result.steps,${last}.options.turbo??null]`), [25, null], 'every step is the usual way');
    // The fast way on request. The choice stays in sight and one click takes it back.
    await open();
    await tidy('the page of the rest, with the steps');
    await p.click('label:has([name="steps"][value="turbo"])');
    await p.click('#exampleMenu summary');
    assert.equal(await p.run(shown('#stepsChip')), true);
    await tidy('the fast way');
    assert.equal(await sizes(), 'ultra,quality', 'the small size saves no time with eight steps');
    // A choice that was made stays, also when it no longer saves time.
    await p.click('#stepsChip'); assert.equal(await p.run(shown('#stepsChip')), false);
    await choose('draft');
    await p.run(`document.querySelector('[name="steps"][value="turbo"]').click()`);
    assert.equal(await sizes() + await p.run(`document.querySelector('#preset').value`), 'ultra,quality,draftdraft');
    await choose('quality');
    assert.equal(await sizes(), 'ultra,quality');
    await make('a blue owl');
    assert.deepEqual(await p.run(`[${last}.result.steps,${last}.options.turbo]`), [8, true]);
    await p.click('#canvasInfo');
    assert.match(await p.run(text('#infoDeep')), /步數8（加速）/);
    await p.key('Escape', 27);
    // Own words to avoid need every step, and the page says so.
    await open();
    await p.type('#negativeText', 'clouds');
    assert.match(await p.run(text('#stepsHint')), /完整步數/);
    assert.equal(await p.run(`document.querySelector('[name="steps"][value="all"]').checked`), true);
    await p.click('#negativeReset');
    assert.equal(await p.run(`document.querySelector('[name="steps"][value="turbo"]').checked`), true);
    await p.click('#exampleMenu summary');
    // The choice is kept. A page that was saved before every step became the usual way gets the new ways once, and a length that somebody chose stays.
    const kept = () => p.run(`[allSteps,lengths.new]`), again = async change => { await p.run(`{const s=JSON.parse(localStorage.getItem(storage));(${change})(s);save=()=>{};localStorage.setItem(storage,JSON.stringify(s));}`); await p.go(await p.run('location.href')); await p.until(`typeof allSteps==='boolean'&&data.jobs.length>1`); };
    await again('s=>{}'); assert.deepEqual(await kept(), [false, '400-600']);
    await again(`s=>{delete s.defaults;delete s.writer;s.allSteps=false;s.lengths={new:'usual',look:'usual',edit:'usual'};}`); assert.deepEqual(await kept(), [true, '400-600'], 'an older page gets the new ways');
    await again(`s=>{delete s.defaults;s.lengths={new:'800-1000',look:'usual',edit:'usual'};}`); assert.deepEqual(await kept(), [true, '800-1000'], 'a chosen length stays');
    // Taking the settings of an older picture back gives the same picture again.
    await p.run(`restore(data.jobs.find(j=>j.options.typed==='a red fox'))`);
    await p.until(`!${shown('#stepsChip')}`, 'the older picture had every step');
    await p.run(`restore(data.jobs.find(j=>j.options.typed==='a blue owl'))`);
    await p.until(shown('#stepsChip'), 'and this one did not');
    // The buttons under the picture take the short way too.
    await p.run(`studio.show(data.jobs.find(j=>j.options.typed==='a red fox'))`);
    await p.run(`document.querySelector('#cutoutNow').click()`);
    await p.until(finished(3));
    assert.deepEqual(await p.run(`[${last}.result.steps,${last}.options.turbo,${last}.options.backdrop]`), [8, true, 'none']);
    // 40 steps: the third way, for a picture that is worth a longer wait.
    await open(); await p.click('label:has([name="steps"][value="fine"])'); await p.click('#exampleMenu summary');
    assert.equal(await p.run(text('#stepsChip')), '40 步 ×');
    await tidy('the way with 40 steps');
    await p.go(HOME); assert.equal(await p.run('fineSteps'), true, 'the choice is kept');
    await make('a grey heron');
    assert.deepEqual(await p.run(`[${last}.result.steps,${last}.options.fine,${last}.options.turbo??null]`), [40, true, null]);
    await p.click('#stepsChip'); assert.equal(await p.run(shown('#stepsChip')), false);
    // A change takes the fast way by itself: it follows the words better. It has a choice of its own, and the one for new pictures stays.
    await make2('make the heron run'); assert.deepEqual(await p.run(`[${last}.result.steps,${last}.options.turbo,!!${last}.reference_url]`), [8, true, true], 'a change is quick');
    await p.click('#canvasEdit'); assert.equal(await p.run(shown('#stepsChip')), false, 'the usual way of a change needs no word');
    await p.run(`document.querySelector('[name="steps"][value="all"]').click()`); assert.equal(await p.run(text('#stepsChip')), '完整 ×'); await tidy('a change with every step');
    await make('make it blue'); assert.deepEqual(await p.run(`[${last}.result.steps,${last}.options.turbo??null]`), [25, null], 'every step on request');
    await p.go(HOME); assert.deepEqual(await p.run('[editSteps,pickedSteps(true),pickedSteps(false)]'), ['all', 'all', 'all'], 'kept, and new pictures have their own');
    await p.run(`studio.show(data.jobs[0])`); await p.click('#canvasEdit'); await p.click('#stepsChip'); assert.deepEqual(await p.run(`[${shown('#stepsChip')},editSteps,allSteps,fineSteps]`), [false, 'turbo', true, false]);
    await p.run(`restore(data.jobs.find(j=>(j.options.typed||j.prompt)==='make it blue'))`); await p.until(`editSteps==='all'`, 'the settings of an older change come back'); await p.run(`restore(data.jobs.find(j=>(j.options.typed||j.prompt)==='make the heron run'))`); await p.until(`editSteps==='turbo'`, 'and those of this one');
      },
  // The same page on a phone.
  // The steps of a task and the model of each one: the line in the settings, what it opens, the list of a picture, and the table in the settings.
  async way() {
    // The words of the line, also while the settings are shut.
    const line = `[...document.querySelectorAll('#wayBox :is(.w,.u)')].map(e=>e.textContent.trim()).filter(Boolean).join(' ')`, plan = `document.querySelector('#wayPlan').innerText.replace(/\\s+/g,' ').trim()`, list = `[...document.querySelectorAll('#infoWayList li')].map(x=>x.querySelector('b').textContent+':'+x.classList[0]).join()`;
    const sizes = [[390, 844], [360, 740], [1366, 860]], size = async ([w, h]) => { if (w < 821) await p.phone(w, h); else { await p.touch(false); await p.size(w, h); } await sleep(250); };
    const see = async name => { // Every size of it: nothing lies on anything else, nothing is cut off, and a finger finds it.
      for (const [w, h] of sizes) {
        await size([w, h]); await p.run(`{const x=document.querySelector('#infoWay');if(x.checkVisibility())x.scrollIntoView();}`); await tidy(`${name} at ${w}`);
        assert.deepEqual(await p.run(OVERLAPS), [], `${name} at ${w}`); if (w < 821) assert.deepEqual(await p.run(SMALL), [], `${name} at ${w}`);
        assert.deepEqual(await p.run(`[...document.querySelectorAll('.way-line,.way-line *,.way-list *,.way-uses *,.way-head *,.way-instead *')].filter(e=>e.checkVisibility()&&!e.closest('svg,.visually-hidden,.m')&&e.clientWidth&&e.scrollWidth>e.clientWidth+1).map(e=>e.className+' '+e.textContent.slice(0,20))`), [], `no text is cut off: ${name} at ${w}`);
        if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `way-${name.replaceAll(' ', '-')}-${w}x${h}.png`));
      }
      await weights(name);
    };
    const settings = async () => { if (!await p.run(shown('#setBox'))) await p.click('#setOpen'); await p.until(shown('.way-line')); }; // The line is the last one in there.
    const writer = id => p.run(`{const x=document.querySelector('#helper');x.value='${id}';x.dispatchEvent(new Event('change'));}`);
    const high = `[...document.querySelectorAll('.way-line,#wayBox')].map(e=>Math.round(e.getBoundingClientRect().height)).join()`, said = `[...document.querySelectorAll('.way-line .w>b')].filter(b=>b.checkVisibility()).map(b=>b.textContent).join()`;
    // Everything that this place shows to an eye while the test goes on, once each.
    const names = place => p.run(`{const all=window.names=new Set(),look=()=>{const e=document.querySelector(${JSON.stringify(place)});if(e?.checkVisibility({visibilityProperty:true}))all.add(e.textContent);if(window.names===all)requestAnimationFrame(look);};look();}`);
    // Nothing was typed and nothing is on the card: the time and the load stand there already.
    await p.until(`/補寫.*畫圖.*核對 約 \\d+ 秒 先載入/.test(${line})`, 'the line before a word is typed');
    assert.equal(await p.run(text('#sizenote')), '1920 × 1080', 'the size has no time any more');
    // A large writer needs the card for itself. The line changes at once, and names the model and both loads.
    await p.run(`HELPERS.ollama='Qwen3.6-35B · Ollama'`); await p.type('#prompt', '黃昏的舊月台，穿紅洋裝的女子提著棕色皮箱'); await writer('ollama');
    await p.until(`/28 秒 補寫 Qwen3.6-35B 12 秒 畫圖.*核對.*換 2 次模型/.test(${line})`, 'the line with a large writer');
    assert.match(await p.run(text('#shortTextNote')), /^由 Qwen3\.6-35B · Ollama 寫，約多 \d+ 秒$/, 'this page of the settings covers the line, so it says it too');
    await settings(); await see('the line'); assert.equal(await p.run(`document.querySelector('.way-line').dataset.tight`), '', 'a computer has room for every word'); await size(sizes[0]); assert.equal(await p.run(high), '44,44', 'a finger finds it');
    assert.equal(await p.run(shown('.way-line .go svg')), true, 'an arrow says that there is more');
    // Four pictures: the count stands beside the word, and on a small phone the words of the steps are still there.
    const many = n => p.run(`{quantity.value=${n};quantity.dispatchEvent(new Event('input',{bubbles:true}));quantity.dispatchEvent(new Event('change',{bubbles:true}));}`);
    await many(4); await p.until(`/畫圖 ×4/.test(${line})`, 'four of them'); await size(sizes[1]); assert.match(await p.run(said), /^補寫.*,畫圖/); await see('four pictures'); await many(1); await p.until(`!/×4/.test(${line})`); await size(sizes[0]);
    // It is seen as soon as the settings are open, above the button that starts.
    assert.equal(await p.run(`document.querySelector('#wayBox').getBoundingClientRect().bottom<=document.querySelector('#setGo').getBoundingClientRect().top+1`), true);
    // A press shows the list, and what one could choose instead.
    await p.click('#wayBox button'); await p.until(`document.querySelector('#wayDialog').open`);
    assert.match(await p.run(plan), /約 .+畫好 換 2 次模型，共 40 秒/); assert.match(await p.run(plan), /載入 Qwen3\.6-35B · Ollama.*補寫 Qwen3\.6-35B · Ollama.*載入 NoctQ V4.*畫圖 NoctQ V4.*收尾.*核對/); assert.match(await p.run(plan), /改用 Qwen3-VL 8B 寫 約 \d+ 秒 改用/); assert.match(await p.run(plan), /1920 × 1080/, 'the size is here on a phone');
    await see('the plan');
    await p.phone(844, 390); await sleep(250); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'way-the-plan-844x390.png'));
    assert.equal(await p.run(`document.querySelector('#wayPlan .way-do').getBoundingClientRect().bottom<=document.querySelector('#wayDialog').getBoundingClientRect().bottom`), true, 'on a turned phone too nobody has to look for the other choice'); await size(sizes[2]);
    await p.click('#wayPlan .way-do'); await p.until(`/^約 .+畫好 (先載入模型|不用換)/.test(${plan})&&!document.querySelector('#wayPlan .way-instead')`, 'the other choice'); assert.equal(await p.run('helper.value'), 'builtin');
    // From there to the table of all tasks. It follows what is chosen.
    await p.click('#wayPlan .way-more'); const row = key => `document.querySelector('#wayUses [data-key=${key}]')`;
    await p.until(`!document.querySelector('#wayDialog').open&&document.querySelectorAll('#wayUses details').length===12`, 'the table'); // Without a pose model that row is not there.
    assert.match(await p.run(`${row('write')}.innerText`), /補寫細節\s+Qwen3-VL 8B · ComfyUI/); assert.match(await p.run(`${row('train')}.innerText`), /用整張卡/);
    await writer('ollama'); await p.until(`/Qwen3.6-35B · Ollama/.test(${row('write')}.innerText)&&/要離開\\s*約 40 秒/.test(${row('write')}.innerText)`, 'the table follows the choice');
    await size(sizes[0]); assert.match(await p.run(`${row('write')}.innerText`), /要換模型\s*約 40 秒/, 'on a phone no heading says who has to leave'); assert.match(await p.run(`${row('look')}.innerText`), /多載入\s*約 \d+ 秒/, 'the image model is forgotten during the check, as long as KEEPS_LAST is off'); await size(sizes[2]);
    await p.run(`${row('write')}.open=true`); assert.match(await p.run(`${row('write')}.innerText.replace(/\\s+/g,' ')`), /28 秒 補寫.*12 秒 畫圖.*改用 Qwen3-VL 8B/);
    await see('the table'); await p.run(`${row('test')}.scrollIntoView({block:'center'});${row('test')}.open=true`); await see('the end of the table');
    await p.run(`{const x=document.querySelector('#modelWriter');x.value='ollama';x.dispatchEvent(new Event('change'));}`); await p.until(`/${'(換|輪流)'}/.test(${row('tell')}.innerText+${row('test')}.innerText)`, 'the training too');
    await p.key('Escape', 27); await p.until(`!document.querySelector('#settingsDialog').open`); await size(sizes[2]);
    // Opened again after another choice, it never shows the one before.
    const table = async () => { await p.click('#wayBox button'); await p.until(`document.querySelector('#wayDialog').open`); await p.click('#wayPlan .way-more'); await p.until(`${row('write')}?.checkVisibility()`); }, leave = async () => { await p.key('Escape', 27); await p.until(`!document.querySelector('#settingsDialog').open`); };
    await writer('builtin'); await p.until(`!/Qwen/.test(${line})`); await names('#wayUses [data-key=write] .u'); await table(); await p.until(`names.size>0`); await sleep(400); assert.deepEqual(await p.run('[...names]'), ['Qwen3-VL 8B · ComfyUI']); await leave();
    await writer('ollama'); await p.until(`/換 2 次/.test(${line})`);
    // While it is drawn: the step of the moment moves, the others wait.
    await control({steps_delay: .9}); await control({delay: 2.5, answer: '黃昏的舊月台，穿紅洋裝的女子提著棕色皮箱，站在月台邊。夕陽從左側照來，主要顏色是紅與棕。'}, ollama); await p.click('#submit');
    // Nothing is typed any more. A line about yet another picture would look like a second clock for this one, so its room stays empty until there is a word.
    await p.until(`data.active&&${line}===''`, 'no line about the next one'); const space = `Math.round(document.querySelector('#wayBox').getBoundingClientRect().height)`; await size(sizes[0]); await p.click('#setOpen'); const kept = await p.run(space); assert.equal(kept, 44); await size(sizes[2]);
    await p.type('#prompt', '河邊的風車'); await p.until(`/等顯卡 .*輪到起算/.test(${line})`, 'the next one waits for it, and its time counts from its turn');
    await size(sizes[0]); await settings(); assert.equal(await p.run(space), kept, 'its room was kept'); await size(sizes[1]); assert.match(await p.run(said), /補寫.*畫圖/, 'a small phone still says which steps there are'); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'way-the-next-one-waits-360x740.png')); await size(sizes[2]);
    await p.run(`studio.show(data.jobs.find(j=>j.id===data.active))`); await p.run(`document.querySelector('#canvasInfo').click()`); await p.until(shown('#infoWayList li')); assert.equal(await p.run(`document.querySelector('#infoWay').open`), true, 'open while it runs');
    // Nobody touches anything, and no row moves: neither when the steps are counted nor when the picture is there.
    await p.run(`{window.tops=new Set();const e=q=>document.querySelector(q);window.watch=setInterval(()=>{if(innerWidth!==1366||!e('#infoWayList li')?.checkVisibility())return;const body=e('#infoFacts').parentElement,from=body.getBoundingClientRect().top-body.scrollTop;tops.add([...document.querySelectorAll('#infoWayList li')].map(x=>Math.round(x.getBoundingClientRect().top-from)).join());},50);}`);
    assert.equal(await p.run(`getComputedStyle(document.querySelector('#infoWayList .load .b i'),'::after').transform`), 'none', 'the pattern of a load is uncovered and not squeezed');
    assert.equal(await p.run(`taskSteps.remains(taskSteps.of(data.jobs.find(j=>j.id===data.active)))>20`), true, 'the drawing has its time from the beginning');
    await p.until(`/^載入:done,補寫:done,載入:done,畫圖:now,收尾:next,核對:next$/.test(${list})`, 'the steps of the running picture');
    const count = `document.querySelector('#infoWayList .now small').textContent`; await p.until(`/^[1-9]\\d* \\/ 25 步 · \\d+%$/.test(${count})`, 'the steps of the sampler');
    assert.deepEqual(await p.run(`(()=>{const rows=taskSteps.of(data.jobs[0]),now=taskSteps.present(rows);return [now.words,now.state,taskSteps.remains(rows)>0]})()`), ['畫圖', 'now', true], 'what another part of the page asks');
    await see('it is drawn'); await size(sizes[2]); await control({steps_delay: .02});
    await p.until(finished(1)); await p.until(`/核對:done$/.test(${list})`, 'the check is over too');
    assert.equal((await p.run(`(clearInterval(watch),[...tops])`)).length, 1, 'no row has moved: ' + await p.run(`[...tops].join(' | ')`)); assert.equal(await p.run(`document.querySelectorAll('#infoWayList [aria-current]').length`), 0, 'no step is the current one any more');
    assert.match(await p.run(text('#infoWaySum')), /^用了 .+，換 2 次模型/); assert.equal(await p.run(list), '載入:done,補寫:done,載入:done,畫圖:done,收尾:done,核對:done');
    assert.equal(await p.run(`document.querySelector('#infoWayList .load small').textContent`), 'helper:test · Ollama', 'the name that it had then'); await see('it is there'); await size(sizes[2]);
    assert.doesNotMatch(await p.run(text('#infoTimings')), /秒|沿用/, 'the times are not said twice');
    // Closed it is one line, which says how long it took.
    await p.click('#infoWay summary'); assert.equal(await p.run(`document.querySelector('#infoWay').open`), false); await see('one line about it'); await size(sizes[2]); await p.click('#infoClose');
    // The large model writes for the next one in the line too. The line says so before that one is sent, and the list of the first one says for how many.
    const next = () => p.run(`studio.goFor('new')`); await next(); await control({delay: 5}, ollama); await p.click('#submit'); await p.until(`data.active&&prompt.value===''`); const both = await p.run('data.active');
    await p.type('#prompt', '山上的小屋'); await p.until(`/等顯卡 .*補寫 一起寫 .*畫圖/.test(${line})`, 'its words come with the others'); await p.click('#submit'); await p.until(finished(3)); await control({delay: 0}, ollama);
    await p.run(`studio.show(data.jobs.find(j=>j.id==='${both}'))`); await p.run(`document.querySelector('#canvasInfo').click()`); await p.until(shown('#infoWay')); await p.click('#infoWay summary'); await p.until(shown('#infoWayList li'));
    assert.match(await p.run(`document.querySelector('#infoWayList').innerText.replace(/\\s+/g,' ')`), /補寫 2 份 .*連排隊中的 1 件一起寫/); assert.equal(await p.run(`taskSteps.of(data.jobs[0]).some(r=>r.key==='load')`), false, 'nothing was loaded for the second one');
    await see('it wrote for the next one'); await size(sizes[2]); await p.click('#infoWay summary'); await p.click('#infoClose'); await next(); await p.type('#prompt', '河邊的風車');
    // Somebody works in the page of ComfyUI. Nobody touches ours, and after a while it says that it does not know any more what is there.
    await writer('builtin'); await p.until(`/寫好了.*不用換/.test(${line})`, 'the words are written ahead, and the models are there');
    const last = Object.values(await (await fetch(`http://127.0.0.1:${comfy}/history?max_items=1`)).json())[0].prompt[2]; await fetch(`http://127.0.0.1:${comfy}/prompt`, {method: 'POST', body: JSON.stringify({prompt: last})});
    await p.until(`/可能先載入/.test(${line})`, 'the page asks by itself', 40000);
    // It writes ahead once more, so it knows again. The mark of what is on the card goes when it has left.
    await p.type('#prompt', '，清晨有霧'); await p.until(`/寫好了.*不用換/.test(${line})`, 'our own work was the last'); await table(); await p.until(`!!document.querySelector('.way-seats .on')`, 'the picture models are there'); await p.run(`fetch('/api/gpu-release',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:'{}'})`); await p.until(`document.querySelector('.way-seats')&&!document.querySelector('.way-seats .on')`, 'and now they are not', 15000); await leave();
    // Stopped: the step where it ended, and what was not reached.
    await control({steps_delay: .4}); await p.click('#canvasEdit').catch(() => {}); await p.type('#prompt', '一座橋'); await p.click('#submit'); await p.until(`data.jobs[0].step>1`); await p.click('#emergencyStop'); await p.until(`data.jobs[0].status==='failed'&&!data.active`, 'it is stopped');
    await p.run(`studio.show(data.jobs[0])`); await p.run(`document.querySelector('#canvasInfo').click()`); await p.until(shown('#infoWayList li')); assert.match(await p.run(list), /(畫圖|改圖):halt,收尾:none(,核對:none)?$/); await see('it was stopped'); await size(sizes[2]);
    // A picture from before this was kept has the sums of its stages, and says nothing about loads.
    const old = await p.run(`(()=>{const rows=taskSteps.of({id:'x',options:{},result:{timing:{wait:0,write:41.2,prepare:9.4,sample:12,decode:1,save:.5,total:64}}});return [rows.map(r=>r.key).join(),taskSteps.used(rows)]})()`); assert.deepEqual(old, ['write,load,draw,end', '用了 1 分 4 秒']);
    // A page that was just opened does not know the models of a training yet. It says nothing about them until it does. The large model was chosen for them above.
    await p.go(HOME); await p.until('lastBoardRead>0'); await names('#wayUses [data-key=tell] .u'); await p.run(`openSettings('modelBox')`); await p.until('names.size>0', 'the row of the training', 20000); await sleep(1500); assert.deepEqual(await p.run('[...names]'), [await p.run('HELPERS.ollama')]);
  },
  async styles() {
    const look = key => `.look:has([value="${key}"])`, label = `${text('#artLabel')}`, last = 'data.jobs[0]';
    const open = async () => { await p.click('#artMenu summary'); await p.until(`document.querySelector('#artMenu').open`); };
    // A new picture: the style joins the words and stays for the next picture.
    await open();
    await tidy('style list');
    await p.run(`document.querySelector('#artLooks').lastChild.scrollIntoView()`);
    await p.until(`document.querySelectorAll('#artLooks .look').length>=15&&[...document.querySelectorAll('#artLooks img')].every(i=>i.naturalWidth>0)`, 'every style shows its example');
    await p.click(look('s:ink'));
    await p.until(`!document.querySelector('#artMenu').open`, 'the list closes after a choice');
    assert.equal(await p.run(label), '水墨畫');
    assert.equal(await p.run(`document.querySelector('#submit').disabled`), true, 'a new picture still needs words');
    await make('a red fox');
    assert.deepEqual(await p.run(`[${last}.options.style.name,${last}.options.typed??${last}.prompt,${label}]`), ['水墨畫', 'a red fox', '水墨畫']);
    await p.click('#canvasInfo');
    assert.match(await p.run(text('#infoFacts')), /畫風水墨畫/);
    await p.key('Escape', 27);
    // An edit: a new style alone is enough. The picture that came out wears it, so the same style is not drawn a second time by itself.
    await p.click('#canvasEdit');
    await p.until('!!slots[0]');
    await p.type('#prompt', ' '); await p.run(`(()=>{prompt.value='';prompt.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await open(); await p.click(look('s:oil'));
    assert.equal(await p.run(text('#submit')), '開始改畫風');
    assert.match(await p.run(`document.querySelector('#writeDetails').closest('label').title`), /換成這種畫風的樣子/);
    await tidy('style for an edit');
    await make('');
    assert.ok(await p.run(`${last}.options.style_details?.length`), 'the writer says how the picture looks in that style');
    assert.deepEqual(await p.run(`[${last}.prompt,${last}.options.style_only,${last}.reference_url!==null,${label}]`), ['改成油畫', true, true, '油畫']);
    assert.equal(await p.run(`document.querySelector('#submit').disabled`), true, 'the same style once more needs words');
    await p.click('#canvasInfo');
    assert.match(await p.run(text('#infoFacts')), /類型改畫風/);
    // The settings of that job come back without its title in the prompt. The style and the base are the same as before, so only the message and the open panel tell that they are back.
    await p.click('text=套用同樣設定');
    await p.until(`/已帶回設定/.test(${text('#toast')})&&${shown('#form')}`, 'the settings are back');
    assert.deepEqual(await p.run(`[${label},!!slots[0]]`), ['油畫', true], 'the style comes back');
    assert.equal(await p.run(`prompt.value`), '');
    await p.run(`document.querySelector('#info').hidden||document.querySelector('#infoClose').click()`);
    // A selection takes the chosen style too.
    if (await p.run(`document.querySelector('#setBox').hidden`)) await p.click('#setOpen');
    await p.run(`(()=>{regionFile=new File(['x'],'m.png');controls(true)})()`);
    assert.deepEqual(await p.run(`[${shown('#artMenu')},!!artNow()]`), [true, true]);
    await p.run(`(()=>{regionFile=null;controls(true)})()`);
    assert.equal(await p.run(shown('#artMenu')), true);
    await p.click('#rm1');
    // An own style with a field.
    await open(); await p.click('#styleOpen');
    await p.until(`document.querySelector('#styleDialog').open`);
    await p.pick('#styleChoice', 'new');
    await p.run(`document.querySelector('#styleDialog details').open=true`);
    await p.type('#recipeName', '季節卡片'); await p.type('#recipeSource', '一張[季節]主題的卡片，用[畫風]畫成。');
    await p.run(`[...document.querySelectorAll('#styleDialog button')].find(b=>/另存/.test(b.textContent)).click()`);
    await tidy('own style'); await phones('own style');
    await p.run(`(()=>{for(const [k,v] of [['季節','冬天'],['畫風','水彩']]){const i=document.querySelector('#styleDialog [data-key="'+k+'"]');i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}))}})()`);
    assert.equal(await p.run(`document.querySelector('#styleDialog [data-key="畫風"]').list.options.length>=15`), true, 'the field offers the names of the styles');
    await p.click('text=用這個畫風');
    assert.equal(await p.run(label), '季節卡片');
    await make('');
    assert.deepEqual(await p.run(`[${last}.options.style.text,${last}.prompt]`), ['一張冬天主題的卡片，用水彩畫成。', '季節卡片']);
    // A field that is empty holds nothing up. The page says that it will be filled.
    await open();
    await p.run(`(()=>{const i=document.querySelector('#artFields [data-key="季節"]');i.value='';i.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await tidy('fields of a style');
    await p.until(`/自己補：季節/.test(${text('#artNote')})`, 'the page says what will be filled'); await p.type('#prompt', '一隻貓');
    assert.deepEqual(await p.run(`[document.querySelector('#submit').disabled,${text('#submit')},/畫風的空格會自己補：季節/.test(${text('#addsSays')})]`), [false, '開始畫', true]);
    // It is still there after a reload.
    await p.run('save()'); await p.go(HOME);
    await p.until(`${label}==='季節卡片'`, 'the draft keeps the style');
    assert.equal(await p.run(`art.values['畫風']`), '水彩');
  },
  // An edit goes on in the style of its picture. Only the person takes it off.
  async worn() {
    const look = key => `.look:has([value="${key}"])`, label = text('#artLabel'), last = 'data.jobs[0]', said = `${last}.options`;
    const open = async () => { await p.click('#artMenu summary'); await p.until(`document.querySelector('#artMenu').open`); };
    const words = async () => (await p.run(`fetch('/image/'+${last}.id).then(r=>r.arrayBuffer()).then(b=>new TextDecoder().decode(b))`));
    await make('a white owl');
    const owl = await p.run(`${last}.id`);
    await open(); await p.click(look('s:ink')); await make('a red fox');
    const fox = await p.run(`${last}.id`);
    // Nobody chose a style for the new pictures now, yet the edit has the one of the fox.
    await open(); await p.click(look('')); assert.equal(await p.run(label), '不套用');
    await p.run('artPicked=false');
    await p.click('#backToLook'); await p.click('#canvasEdit'); await p.until('!!slots[0]');
    assert.match(await p.run(text('#toastText')), /會維持它的畫風「水墨畫」/);
    assert.deepEqual(await p.run(`[${label},${text('#submit')},document.querySelector('#submit').disabled]`), ['水墨畫', '開始改', true]);
    await open(); assert.match(await p.run(text('#artNote')), /已經是這個畫風/); await tidy('a style that stays'); await p.click('#artMenu summary');
    for (const wish of ['wave a paw', 'close its eyes']) { // It does not go after one picture.
      await make(wish);
      assert.deepEqual(await p.run(`[${said}.kept,${said}.style.name,${said}.style_only??false,${label}]`), [true, '水墨畫', false, '水墨畫'], wish);
      assert.match(await words(), /wave a paw|close its eyes/); assert.equal(await p.run(`kindName(${last})`), '改圖', 'it is called what it is');
    }
    // After a reload too.
    await p.run('save()'); await p.go(HOME); await p.click('#homeOn'); await p.until(`${label}==='水墨畫'`, 'the style after a reload');
    // Without its base picture the page goes on as before.
    if (await p.run(shown('#rm1'))) { await p.click('#rm1'); await p.until(`${label}==='不套用'`, 'the choice from before'); }
    // The same style once more is a wish of its own: everything is drawn anew.
    await p.run(`studio.show(data.jobs.find(j=>j.id==='${fox}'))`); await p.click('#canvasEdit'); await p.until(`${label}==='水墨畫'`);
    await open(); await p.click(look('s:ink'));
    await p.until(`${text('#submit')}==='開始改畫風'`, 'chosen once more');
    await make('');
    assert.deepEqual(await p.run(`[${said}.style_only,${said}.kept??null]`), [true, null]);
    // Taken off, it stays off in the pictures that follow.
    await open(); await p.click(look('')); await make('like a photo');
    assert.deepEqual(await p.run(`[${said}.style??null,${said}.wears??null]`), [null, null]);
    await make('at night'); assert.deepEqual(await p.run(`[${said}.style??null,${label}]`), [null, '不套用']);
    // A picture of another kind says that it is going to change, with a way out.
    await p.click('#rm1'); await open(); await p.click(look('s:ink'));
    await p.run(`studio.show(data.jobs.find(j=>j.id==='${owl}'))`); await p.click('#canvasEdit');
    assert.match(await p.run(text('#toastText')), /會改成「水墨畫」畫風/);
    await p.type('#prompt', 'open its wings'); assert.equal(await p.run(text('#submit')), '改圖並換畫風');
    assert.equal(await p.run(text('#undoLabel')), '不換畫風'); await p.click('#undoArchive'); assert.deepEqual(await p.run(`[${label},${text('#submit')}]`), ['不套用', '開始改']);
    // A style that new pictures were drawn in is none for a picture without one. It waits, and comes back when that picture leaves.
    if (await p.run(shown('#rm1'))) await p.click('#rm1'); await open(); await p.click(look('s:ink')); await make('a grey heron'); await p.run(`document.querySelector('#newPicture').checkVisibility()&&document.querySelector('#newPicture').click()`);
    assert.equal(await p.run(label), '水墨畫'); await p.run(`studio.show(data.jobs.find(j=>j.id==='${owl}'))`); await p.click('#canvasEdit');
    assert.deepEqual(await p.run(`[${label},${text('#submit')},${text('#undoLabel')}]`), ['不套用', '開始改', '套用畫風']); assert.match(await p.run(text('#toastText')), /維持這張圖原本的樣子，.*「水墨畫」先收起來/); await tidy('a style that waits');
    assert.equal(await p.run(`/留白就只改畫風/.test(prompt.placeholder)`), false); await p.click('#undoArchive'); assert.deepEqual(await p.run(`[${label},${text('#submit')}]`), ['水墨畫', '開始改畫風'], 'one press puts it on');
    await open(); await p.click(look('')); assert.match(await p.run(text('#artNote')), /維持這張圖原本的樣子/); await make('spread both wings'); assert.deepEqual(await p.run(`[${said}.style??null,kindName(${last})]`), [null, '改圖']);
    // The same for a file of one's own, and looking at pictures with and without a style goes along with each of them.
    if (await p.run(shown('#rm1'))) await p.click('#rm1'); await open(); await p.click(look('s:ink')); await make('a grey crane'); await p.run(`document.querySelector('#newPicture').checkVisibility()&&document.querySelector('#newPicture').click()`);
    await p.run(`fetch('/image/${owl}').then(r=>r.blob()).then(b=>addFile(0,new File([b],'mine.png',{type:'image/png'})))`); await p.until(`${label}==='不套用'&&/先收起來/.test(${text('#toastText')})`, 'the style waits for a file too'); assert.equal(await p.run(text('#submit')), '開始改');
    await p.click('#rm1'); await p.until(`${label}==='水墨畫'`, 'and comes back for new pictures');
    // Chosen for this very picture, it stays.
    await open(); await p.click(look('s:oil')); await p.run(`fetch('/image/${owl}').then(r=>r.blob()).then(b=>addFile(0,new File([b],'mine.png',{type:'image/png'})))`); await p.until(`${text('#submit')}==='開始改畫風'`); await p.type('#prompt', 'open its wings'); await make('open its wings'); assert.deepEqual(await p.run(`[${said}.style.name,${said}.kept??null,kindName(${last})]`), ['油畫', null, '改圖並換畫風']);
    // The message on a phone: no keys, and no taller than two rows.
    for (const [width, height] of [[390, 844], [360, 640], [844, 390]]) {
      await p.phone(width, height); await p.run(`toast('已移到垃圾桶。這張圖和它的設定都會留著。',true)`); await sleep(80);
      const [high, wide, room, keys, button] = await p.run(`(()=>{const r=document.querySelector('#toast').getBoundingClientRect(),b=document.querySelector('#undoArchive').getBoundingClientRect();return [r.height,r.width,document.querySelector('.bar').getBoundingClientRect().width,${shown('#toast kbd')},b.height];})()`);
      assert.ok(high <= 72 && wide > 270 && wide >= room - 1, `${width}x${height}: ${wide}x${high}, the bar is ${room}`); // It takes the place of the bar, beside the round button.
      assert.equal(keys, false); assert.ok(button < 48, 'the button has one row');
      if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `toast-${width}.png`));
    }
    await p.touch(false);
  },
  async looks() {
    const label = text('#artLabel'), last = 'data.jobs[0]', shot = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, name + '.png')); } }, shots = `document.querySelectorAll('#recipeShots .shot').length`;
    const files = [path.join(folder, 'base.png'), path.join(folder, 'small.png')];
    const open = async () => { await p.click('#artMenu summary'); await p.until(`document.querySelector('#artMenu').open`); };
    const change = async button => { await open(); await p.click(button); await p.until(`document.querySelector('#styleDialog').open`); }, edit = () => change('#artEdit');
    const cover = name => `document.querySelector('#artOwn .look:has([value="m:${name}"]) img')`;
    // Two pictures and a name are enough for a look of one's own.
    await open(); assert.equal(await p.run(shown('#artOwnRow')), false, 'nothing to change yet'); await p.key('Escape', 27);
    await change('#styleOpen');
    assert.deepEqual(await p.run(`[document.querySelector('#styleChoice').value,document.querySelector('#recipeEdit').open]`), ['new', true], 'a new look starts empty');
    await p.file('#shotFile', files);
    await p.until(`${shots}===2&&!${shown('#shotAdd')}`, 'two pictures, and no room for a third');
    assert.match(await p.run(`document.querySelector('#recipeSource').value`), /和參考圖相同的畫法/);
    await p.type('#recipeName', '我的畫風');
    await tidy('a look with pictures');
    await p.click('text=另存範本');
    await p.until(`/已儲存/.test(${text('#recipeNote')})`);
    await p.click('text=用這個畫風');
    assert.equal(await p.run(label), '我的畫風');
    await open();
    assert.match(await p.run(text('#artNote')), /附上 2 張參考圖/);
    await p.until(`${cover('我的畫風')}?.naturalWidth>0`, 'the list shows the picture');
    assert.equal(await p.run(`${cover('我的畫風')}.src===location.origin+ownNamed('我的畫風').pictures[0]`), true, 'the first style picture stands for the look');
    assert.deepEqual(await p.run(`[${text('#artOwnName')},${shown('#artEdit')},${shown('#artLora')}]`), ['我的畫風', true, false], 'it can be changed, and it has no files to choose from');
    await tidy('the list with an own picture');
    await p.key('Escape', 27);
    await make('a red fox');
    assert.deepEqual(await p.run(`[${last}.style_urls.length,${last}.reference_url??null,${label}]`), [2, null, '我的畫風']);
    await p.click('#canvasInfo');
    assert.equal(await p.run(`document.querySelectorAll('#infoRefs img').length`), 2);
    await p.key('Escape', 27);
    // The result on the canvas can stand for the look instead. The style pictures stay as they are.
    await p.click('#canvasEdit'); await edit();
    assert.deepEqual(await p.run(`[document.querySelector('#recipeName').value,document.querySelector('#recipeEdit').open]`), ['我的畫風', true], 'its name and words are open at once');
    assert.equal(await p.run(text('[for=styleChoice]')), '要編輯的畫風');
    await p.click('#coverNow');
    await p.until(`/儲存後生效/.test(${text('#recipeNote')})&&document.querySelector('#coverPick img').naturalWidth>0`);
    await tidy('the preview of a look');
    await p.click('text=更新範本');
    await p.until(`/已儲存/.test(${text('#recipeNote')})`);
    await p.click('#styleClose'); await open();
    await p.until(`${cover('我的畫風')}?.src===location.origin+ownNamed('我的畫風').cover`, 'the chosen preview is in the list');
    assert.equal(await p.run(`ownNamed('我的畫風').pictures.length`), 2);
    await p.key('Escape', 27);
    // The pictures are still there after a reload, and an edit leaves them out.
    await p.run('save()'); await p.go(HOME);
    await p.until(`${label}==='我的畫風'&&artPictures().length===2`, 'the pictures outlive the page');
    await p.file('#file1', [files[1]]); await p.until(shown('#thumb1')); await p.click('#undoArchive'); // it waits until it is asked for
    await open(); assert.match(await p.run(text('#artNote')), /不附參考圖/); await p.key('Escape', 27);
    await p.click('#rm1');
    // One picture less, for this time only: the saved look keeps both.
    await edit();
    await p.until(`${shots}===2`);
    await p.run(`document.querySelector('#recipeEdit').open=true`);
    await p.click('#recipeShots .shot button');
    await p.click('text=用這個畫風');
    assert.deepEqual(await p.run(`[art.key,artPictures().length,ownNamed('我的畫風').pictures.length]`), ['once', 1, 2]);
    await p.run('save()'); await p.until(`lookPictures.read('once').then(x=>x.length===1&&x[0] instanceof Blob)`, 'the picture is stored'); await p.go(HOME);
    await p.until(`art.key==='once'&&artPictures().length===1`, 'a look for one time keeps its picture too');
    // A look that was changed and not saved says so, and one press saves it as it is used.
    const said = text('#toastText'), offer = `${shown('#undoArchive')}&&${text('#undoLabel')}==='存起來'`;
    await p.run(`setArt({key:'m:我的畫風',values:{}})`); await edit(); await p.type('#recipeSource', '粗黑線條'); await p.click('text=用這個畫風');
    await p.until(offer); assert.equal(await p.run(said), '已選畫風「我的畫風」。只用這一次，還沒存。'); await tidy('a look that is not saved'); await shot('style-unsaved');
    assert.deepEqual(await p.run(`[art.key,ownLooks.find(x=>x.name==='我的畫風').text==='粗黑線條']`), ['once', false]);
    await p.click('#undoArchive'); await p.until(`art.key==='m:我的畫風'&&/已儲存/.test(${said})`, 'it is saved and in use');
    assert.deepEqual(await p.run(`[ownLooks.filter(x=>x.name==='我的畫風').map(x=>x.text),artPictures().length]`), [['粗黑線條'], 2], 'the look that was open has the new words and its pictures');
    // Unchanged, it is only chosen.
    await edit(); await p.click('text=用這個畫風'); await p.until(`/尚未送出/.test(${said})`); assert.equal(await p.run(shown('#undoArchive')), false);
    // Without a name the window comes back with everything in it.
    await change('#styleOpen'); await p.pick('#styleChoice', 'new'); await p.type('#recipeSource', '水彩，[天氣]的光線'); await p.type('#recipeFields input', '雨天'); await p.click('text=用這個畫風');
    await p.until(offer); await p.click('#undoArchive'); await p.until(`document.querySelector('#styleDialog').open`);
    assert.deepEqual(await p.run(`[document.querySelector('#recipeSource').value,document.querySelector('#recipeFields input').value,document.activeElement.id,${text('#recipeNote')}]`), ['水彩，[天氣]的光線', '雨天', 'recipeName', '取個名稱，按「另存範本」。']);
    // The name of another look is not taken over.
    await p.type('#recipeName', '我的畫風'); await p.click('text=用這個畫風'); await p.until(offer); await p.click('#undoArchive'); await p.until(`/已經有同名的畫風/.test(${text('#recipeNote')})`);
    assert.equal(await p.run(`ownLooks.find(x=>x.name==='我的畫風').text`), '粗黑線條');
    await p.type('#recipeName', '雨天水彩'); await p.click('text=用這個畫風'); await p.until(offer); await p.click('#undoArchive');
    await p.until(`art.key==='m:雨天水彩'&&artNow().text==='水彩，雨天的光線'`, 'a new look keeps its field, and what was filled in stays');
    assert.equal(await p.run(`ownLooks.find(x=>x.name==='雨天水彩').text`), '水彩，[天氣]的光線');
    // The settings of the first job bring the saved look back.
    await p.click('#canvasInfo').catch(() => {});
    await p.run(`restore(data.jobs.find(j=>j.style_urls?.length===2))`);
    await p.until(`art.once?.name==='我的畫風'`, 'with the words it had then'); await p.run(`setArt({key:'m:我的畫風',values:{}})`);
    // A look that is deleted goes to the trash as a whole.
    await edit();
    await p.run(`document.querySelector('#recipeEdit').open=true`);
    await p.click('#recipeDelete'); await p.click('#recipeDelete');
    await p.until(`!ownNamed('我的畫風')&&/已刪除/.test(${text('#recipeNote')})`); assert.deepEqual(Object.keys(disk()), ['雨天水彩']); assert.deepEqual(fs.readdirSync(path.join(styles, '.trash', '我的畫風', '畫風圖')).sort(), ['參考圖-1.png', '參考圖-2.png', '預覽.jpg']);
    // A look of words alone gets its first result as the preview.
    await p.pick('#styleChoice', 'new');
    await p.type('#recipeName', '只有文字'); await p.type('#recipeSource', 'thin pencil lines');
    await p.click('#recipeSoft');
    await p.click('text=另存範本'); await p.until(`/已儲存/.test(${text('#recipeNote')})`);
    await p.click('text=用這個畫風');
    await open(); assert.equal(await p.run(`!!${cover('只有文字')}`), false); await p.key('Escape', 27);
    await make('a blue boat');
    await p.until(`!!ownNamed('只有文字').cover`, 'the first result is the preview');
    await open(); await p.until(`${cover('只有文字')}?.naturalWidth>0`); await tidy('a look with its first result'); await p.key('Escape', 27);
    // Soft colouring belongs to the look: the job has it, the settings bring it back, and the dialog shows it.
    assert.deepEqual(await p.run(`[${last}.options.style.soft,${last}.result.shaped]`), [true, false]);
    await p.run(`setArt(NO_ART);restore(${last})`);
    await p.until(`art.key==='m:只有文字'&&artNow().soft===true`);
    await edit(); assert.equal(await p.run(`document.querySelector('#recipeSoft').checked`), true);
    await p.pick('#styleChoice', 'preset'); assert.equal(await p.run(`document.querySelector('#recipeSoft').checked`), false);
    // A trained style: a file without words changes none of the person's, goes to the job with its strength, and comes back with the settings.
    await p.pick('#styleChoice', 'new');
    await p.until(`document.querySelectorAll('#recipeLora option').length===6`, 'the trained styles');
    assert.equal(await p.run(`document.querySelector('#strengthRow').hidden`), true);
    await p.type('#recipeName', '練過的'); await p.type('#recipeSource', 'NQ thick paint'); await p.pick('#recipeLora', 'mine-600.safetensors');
    await p.run(`(()=>{const s=document.querySelector('#recipeStrength');s.value='0.8';s.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    assert.deepEqual(await p.run(`[document.querySelector('#strengthRow').hidden,document.querySelector('#strengthValue').textContent,document.querySelector('#recipeSource').value]`), [false, '0.8', 'NQ thick paint']);
    await tidy('a trained style');
    await p.click('text=另存範本'); await p.until(`/已儲存/.test(${text('#recipeNote')})`);
    await p.click('text=用這個畫風'); await make('a green boat');
    assert.deepEqual(await p.run(`[${last}.options.style.lora,${last}.options.style.strength]`), ['mine-600.safetensors', .8]);
    await p.run(`setArt(NO_ART);restore(${last})`);
    await p.until(`art.key==='m:練過的'&&artNow().strength===.8`);
    const picked = `document.querySelector('#loraRows :checked')?.value`, words = `document.querySelector('#recipeSource').value`;
    await edit(); assert.equal(await p.run(picked), 'mine-600.safetensors');
    // A file from anywhere: the path is asked for, a copy stays here, and the look remembers where it came from.
    const from = text('#loraFrom'), head = JSON.stringify({ __metadata__: { noctq_name: '外面的', noctq_look: 'NQO wash' } });
    const size = Buffer.alloc(8), away = path.join(folder, '雲端.safetensors'); size.writeUInt32LE(Buffer.byteLength(head));
    await p.run(`document.querySelector('#recipeEdit').open=true`); await p.pick('#recipeLora', '+'); await p.until(shown('#recipePath')); await tidy('the path of a style file');
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'style-path.png'));
    await p.type('#recipePath', away); await p.click('#recipeFetch'); await p.until(`/找不到這個檔案/.test(${text('#recipeNote')})`, 'a missing file is said in words');
    assert.match(p.problems.splice(0).join(), /^[^,]*400[^,]*style-file[^,]*$/, 'and the browser logs nothing else');
    fs.writeFileSync(away, Buffer.concat([size, Buffer.from(head)]));
    await p.click('#recipeFetch'); await p.until(`${picked}==='雲端.safetensors'`, 'the copy is chosen'); fs.unlinkSync(away);
    assert.ok((await p.run(from)).includes(away)); assert.equal(await p.run(words), 'NQO wash', 'the file is used with the words it was trained with');
    await p.click('#loraRows .lora-row:nth-child(1) label'); assert.deepEqual(await p.run(`[${picked},${words}]`), ['mine-600.safetensors', 'NQ thick paint'], 'the words of the person stay with the others');
    await p.click('#loraRows .lora-row:nth-child(2) label'); assert.deepEqual(await p.run(`[${picked},${words},${text('#sourceFor')}]`), ['雲端.safetensors', 'NQO wash', '用「雲端」時']);
    await tidy('a style file from a path'); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'style-source.png'));
    await p.click('text=更新範本'); await p.until(`/已儲存/.test(${text('#recipeNote')})`);
    await p.click('text=用這個畫風'); await make('a red boat');
    assert.deepEqual(await p.run(`[${last}.options.style.lora,${last}.options.style.text,'source' in ${last}.options.style]`), ['雲端.safetensors', 'NQO wash', false], 'the path stays in the browser');
    // The menu changes the file of the look. The settings of a picture bring its own file back for one time, and the look keeps what was chosen.
    const now = `[artNow().lora??'',artNow().text,artNow().strength??1]`, chosen = `inTurn(()=>askLooks()).then(x=>x.styles.find(x=>x.name==='練過的').lora??'')`;
    await open(); assert.deepEqual(await p.run(`[...document.querySelector('#artLora').options].map(o=>o.value)`), ['mine-600.safetensors', '雲端.safetensors', '']);
    const take = async n => { await p.click('#artLora'); await p.click(`#artLora option:nth-child(${n})`); };
    await take(1); assert.deepEqual(await p.run(now), ['mine-600.safetensors', 'NQ thick paint', .8]); await tidy('a look with several files');
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'style-pick.png'));
    await p.key('Escape', 27); await p.run(`setArt(NO_ART);restore(${last})`);
    await p.until(`art.key==='m:練過的'&&artNow().lora==='雲端.safetensors'`); assert.deepEqual([...await p.run(now), await p.run(chosen)], ['雲端.safetensors', 'NQO wash', 1, 'mine-600.safetensors']);
    await p.run('save()'); await p.go(HOME); await p.until(`artNow()?.lora==='雲端.safetensors'`, 'that choice outlives the page');
    await open(); await take(3); assert.deepEqual([...await p.run(now), await p.run(chosen)], ['', 'NQ thick paint', 1, '']);
    await take(2); await p.run(`document.querySelector('#artMenu').open=false`);
    await edit(); await p.until(`/不見了/.test(${from})`, 'the stand-in does not list the copy, so the look says where to get it again');
    await p.pick('#recipeLora', '+'); assert.equal(await p.run(`document.querySelector('#recipePath').value`), away);
    await p.pick('#recipeLora', 'other.safetensors'); assert.equal(await p.run(`document.querySelector('#loraFrom').hidden`), true, 'another file has another source');
    await p.click('#loraRows [aria-label="拿掉 other"]'); assert.equal(await p.run(`document.querySelectorAll('#loraRows .lora-row').length`), 3, 'a file can be taken off the look');
    // The whole look as one file: only what is here can go along. It comes back after the look is deleted.
    const has = `ownNamed('練過的')`;
    await p.file('#coverFile', [files[0]]); await p.until(`/儲存後生效/.test(${text('#recipeNote')})`); await p.click('#loraRows .lora-row:nth-child(2) label'); await p.click('text=更新範本'); await p.until(`/已儲存/.test(${text('#recipeNote')})`);
    await control({loras: ['mine-600.safetensors', '雲端.safetensors']});
    await p.click('#styleExport'); await p.until(`document.querySelectorAll('#packLoras .pack-row').length===2`);
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#packLoras input')].map(x=>[x.checked,x.disabled])`), [[false, true], [true, false]], 'a file that another folder holds stays here');
    assert.equal(await p.run(`document.querySelector('#packTrainingRow').hidden`), true, 'nothing was trained here');
    const whole = path.join(folder, '練過的.zip'); fs.writeFileSync(whole, await exported(async () => { if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'style-export.png')); }));
    await p.click('#recipeDelete'); await p.click('#recipeDelete'); await p.until(`!${has}&&/已刪除/.test(${text('#recipeNote')})`);
    await upload('#styleImport', whole); await p.until(`/已匯入/.test(${text('#recipeNote')})`, 'the look is back');
    assert.deepEqual(await p.run(`[${has}.text,${has}.lora,${has}.loras.length,${has}.loras[0].text,!!${has}.cover,document.querySelector('#recipeName').value]`), ['NQ thick paint', '雲端.safetensors', 1, 'NQO wash', true, '練過的']);
    await upload('#styleImport', whole); await p.until(`/已匯入/.test(${text('#recipeNote')})`); assert.deepEqual(Object.keys(disk()).sort(), ['只有文字', '練過的', '雨天水彩'], 'the same look twice is one look');
  },
  // A look of one's own is a folder on this computer: every change of it, also from two tabs, and a disk that says no.
  async folders() {
    const files = ['base.png', 'small.png'].map(x => path.join(folder, x)), said = text('#recipeNote'), unsaved = text('#recipeUnsaved'), url = HOME;
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `folders-${name}.png`)); };
    const menu = async q => { await q.send('Page.bringToFront'); if (!await q.run(shown('#artMenu summary'))) await q.hover('#artMenu summary'); await q.run(`document.querySelector('#artMenu').open=true`); }, open = async (q, button = '#artEdit') => { await menu(q); await q.until(shown(button)); await q.click(button); await q.until(`document.querySelector('#styleDialog').open`); };
    const pick = async (q, name) => { await menu(q); await q.until(`!!document.querySelector('[name=art-look][value="m:${name}"]')`); await q.run(`document.querySelector('[name=art-look][value="m:${name}"]').click()`); await q.until(`artEntry()?.name===${JSON.stringify(name)}`); };
    const save = async (q, button) => { await q.run(`${said}=''`); await q.click('text=' + button); await q.until(`/^已儲存/.test(${said})`); }, odd = '夜/雨: 誰?.';
    await open(p, '#styleOpen'); assert.equal(await p.run(unsaved), '');
    await p.file('#shotFile', files); await p.until(`document.querySelectorAll('#recipeShots .shot').length===2`);
    assert.match(await p.run(unsaved), /^這個畫風還沒儲存，.+只會用這一次。要留下來，先在「名稱與內容」填名稱，再按「另存範本」。$/);
    await p.type('#recipeName', odd); await p.type('#recipeSource', '下雨的夜景'); await tidy('a look that is not saved'); await look('unsaved');
    await save(p, '另存範本'); assert.equal(await p.run(unsaved), '', 'now it is');
    assert.deepEqual([disk()['夜雨 誰'][0].name, disk()['夜雨 誰'][1]], [odd, ['參考圖-1.png', '參考圖-2.png']]);
    // The window says so as soon as anything differs from what was saved, and the message after it too.
    await p.type('#recipeSource', '下雪的夜景'); assert.match(await p.run(unsaved), /^改過的內容還沒儲存，.+先按「更新範本」。$/);
    await p.type('#recipeSource', '下雨的夜景'); assert.equal(await p.run(unsaved), '');
    await p.click('#recipeSoft'); assert.deepEqual(await p.run(`[/還沒儲存/.test(${unsaved}),${said}]`), [true, ''], 'and the word about the last save is gone'); await look('changed');
    await p.click('text=用這個畫風'); assert.deepEqual(await p.run(`[art.key,/只用這一次/.test(${text('#toastText')})]`), ['once', true]);
    await menu(p); assert.match(await p.run(text('#artNote')), /^這個畫風沒有儲存，只用這一次。會附上 2 張參考圖。/); await p.key('Escape', 27);
    assert.equal(disk()['夜雨 誰'][0].soft, false);
    // Another name makes a second one, with its pictures, as before. A pin stays where it was.
    await pick(p, odd); await open(p); await p.click('.v154-favorites button');
    await p.type('#recipeName', '晨'); await save(p, '另存範本');
    assert.deepEqual([Object.keys(disk()).sort(), disk()['晨'][1]], [['夜雨 誰', '晨'], ['參考圖-1.png', '參考圖-2.png']]);
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#styleChoice optgroup')].map(g=>g.label+':'+g.children.length)`), ['釘選:1', '其他:18']);
    await p.click('#styleClose');
    // Two tabs with the same look. The second one is told, and nothing of the first is lost.
    const q = person(await browser.page(1366, 768)); await q.go(url);
    await pick(q, odd); await open(q); await pick(p, odd); await open(p);
    await p.type('#recipeSource', '第一個分頁'); await save(p, '更新範本');
    await q.send('Page.bringToFront'); await q.type('#recipeSource', '第二個分頁'); await q.click('text=更新範本');
    await q.until(`${said}==='另一個分頁已變更範本，請重開這個視窗。'`); assert.deepEqual([disk()['夜雨 誰'][0].text, await q.run(`document.querySelector('#recipeSource').value`)], ['第一個分頁', '第二個分頁'], 'what was typed is still in the window');
    await q.click('#recipeDelete'); await q.click('#recipeDelete'); await q.until(`${said}==='另一個分頁已變更範本，請重開這個視窗。'`); assert.ok(disk()['夜雨 誰']);
    assert.match(q.problems.splice(0).join(), /^[^,]*409[^,]*styles\/save[^,]*,[^,]*409[^,]*styles\/delete[^,]*$/);
    await q.click('#styleClose'); await open(q); assert.equal(await q.run(`document.querySelector('#recipeSource').value`), '第一個分頁');
    await q.type('#recipeSource', '第二個分頁'); await save(q, '更新範本'); assert.equal(disk()['夜雨 誰'][0].text, '第二個分頁');
    // Both add a file at the same moment, from the menu. Each of them is there.
    await q.click('#styleClose'); await p.send('Page.bringToFront'); await p.click('#styleClose');
    await Promise.all([p.run(`changeLook('${odd}',x=>withLora(x,'mine-600.safetensors'))`), q.run(`changeLook('${odd}',x=>withLora(x,'other.safetensors'))`)]);
    assert.deepEqual(disk()['夜雨 誰'][0].loras.map(x => x.file).sort(), ['mine-600.safetensors', 'other.safetensors']);
    for (const one of [p, q]) { await one.until(`ownNamed('${odd}').loras.length===2`, 'both tabs hear of it'); one.problems.splice(0); }
    // A preview that comes while the window is open is no change of somebody else.
    await pick(p, '晨'); await open(p); for (const n of [1, 2]) await p.click('#recipeShots .shot button'); await save(p, '更新範本'); assert.deepEqual(disk()['晨'][1], []);
    await p.run(`(async()=>{const i=new Image();i.src='/static/style-ink.jpg';await i.decode();await firstCover('晨',i);})()`); assert.deepEqual(disk()['晨'][1], ['預覽.jpg']);
    await p.type('#recipeSource', '清晨'); await save(p, '更新範本'); assert.deepEqual([disk()['晨'][0].text, disk()['晨'][1]], ['清晨', ['預覽.jpg']]);
    // A name with braces keeps its pictures, also after a reload.
    await p.click('#styleClose'); await open(p, '#styleOpen'); await p.file('#shotFile', files); await p.until(`document.querySelectorAll('#recipeShots .shot').length===2`);
    await p.type('#recipeName', '{厚塗} 人物'); await save(p, '另存範本'); await p.click('#styleClose'); await p.go(url); await pick(p, '{厚塗} 人物');
    await p.until(`document.querySelector('#artOwn .look:has([value="m:{厚塗} 人物"]) img')?.naturalWidth>0`, 'the picture of the name with braces');
    // Another tab deletes it, or changes it, while the window is open. What the window shows can still be used, for this time.
    await open(p); await q.run(`readOwnLooks().then(()=>deleteLook(ownNamed('{厚塗} 人物')))`); await p.until(`!ownNamed('{厚塗} 人物')`);
    await p.click('text=用這個畫風'); assert.deepEqual(await p.run(`[art.key,artNow()?.name,/只用這一次/.test(${text('#toastText')})]`), ['once', '{厚塗} 人物', true]); assert.deepEqual(p.problems, []);
    await pick(p, '晨'); await open(p); await q.run(`changeLook('晨',x=>({...x,text:'別的分頁'}))`); await p.until(`ownNamed('晨').text==='別的分頁'`);
    await p.click('text=用這個畫風'); assert.deepEqual(await p.run(`[art.key,artNow().text]`), ['once', '清晨'], 'the words that the window showed'); await pick(p, '晨'); await open(p);
    // Another program gives it another name. The draft that means the old name lets go of it.
    await p.click('#styleClose'); await p.run(`askLooks('/save',{was:'晨',name:'黃昏',version:ownNamed('晨').version})`); assert.deepEqual(Object.keys(disk()).sort(), ['夜雨 誰', '黃昏']);
    await menu(p); await p.until(`!!document.querySelector('[value="m:黃昏"]')&&!document.querySelector('[value="m:晨"]')&&${text('#artLabel')}==='不套用'`);
    // The disk says no. The words stay in the window, and the next try works.
    const aside = async (from, to) => { for (let n = 0; ; n++) try { return fs.renameSync(from, to); } catch (e) { if (n > 50) throw e; await sleep(50); } };
    await open(p, '#styleOpen'); await p.type('#recipeName', '新的'); await p.type('#recipeSource', '沒有空間');
    await aside(styles, styles + '-aside'); fs.writeFileSync(styles, '');
    await p.click('text=另存範本'); await p.until(`/^畫風的資料夾沒有變更/.test(${said})`); assert.equal(await p.run(`document.querySelector('#recipeSource').value`), '沒有空間');
    assert.match(p.problems.splice(0).filter(x => !/404.+styles\/%E6%99%A8/.test(x)).join(), /^[^,]*500[^,]*styles\/save[^,]*$/, 'the menu may have asked for the preview at its old address, and nothing else went wrong');
    fs.unlinkSync(styles); await aside(styles + '-aside', styles);
    await save(p, '另存範本'); assert.equal(disk()['新的'][0].text, '沒有空間');
    // Out as one file and back in, with the odd name and the pictures.
    await p.click('#styleClose'); await pick(p, odd); await open(p); const before = disk()['夜雨 誰'];
    await p.click('#styleExport'); const packed = path.join(folder, 'odd.zip'); fs.writeFileSync(packed, await exported());
    await p.click('#recipeDelete'); await p.click('#recipeDelete'); await p.until(`${said}==='已刪除。'`); assert.ok(!disk()['夜雨 誰']);
    await p.go(url); assert.equal(await p.run(`!!ownNamed('${odd}')`), false, 'it stays away');
    await open(p, '#styleOpen'); await upload('#styleImport', packed); await p.until(`/^已匯入/.test(${said})`);
    const back = disk()['夜雨 誰']; assert.deepEqual([back[0].name, back[0].text, back[1]], [odd, before[0].text, before[1]]);
    assert.deepEqual(q.problems, []);
  },
  // Files that somebody changed by hand, or that a disk damaged. The page starts, shows the others and names those.
  async broken() {
    const put = (name, content) => { fs.mkdirSync(path.join(styles, name), {recursive: true}); fs.writeFileSync(path.join(styles, name, '畫風.json'), typeof content === 'string' ? content : JSON.stringify(content)); };
    const names = `ownLooks.map(x=>x.name).join()`, note = text('#artBroken'), good = {name: '好的', text: '用水彩畫', soft: false, lora: null, loras: []};
    const open = async () => { await p.go(HOME); await p.click('#artMenu summary'); await p.until(`document.querySelector('#artMenu').open`); };
    put('好的', good); await open(); assert.deepEqual(await p.run(`[${names},document.querySelector('#artBroken').hidden]`), ['好的', true]);
    const bad = {'只有記號': {...good, text: '\ufeff'}, '斷掉': '{"name": "斷掉", ', '錯的種類': {...good, name: '錯的種類', loras: [{file: 5}]}, '數字': {...good, name: 5}, '無限': '{"name":"無限","text":"a","loras":[{"file":"a.safetensors","strength":1e999}]}'};
    for (const [name, content] of Object.entries(bad)) { // Each of them alone.
      put(name, content); await open(); assert.equal(await p.run(names), '好的', name); assert.ok((await p.run(note)).startsWith(`讀不出來的畫風：「${name}」。`), name);
      assert.ok(await p.run(`${shown('#artBroken')}&&!!document.querySelector('[value="m:好的"]')`)); fs.rmSync(path.join(styles, name), {recursive: true, maxRetries: 20}); // The workbench may be reading it.
    }
    for (const [name, content] of Object.entries(bad)) put(name, content);
    await open(); for (const name of Object.keys(bad)) assert.ok((await p.run(note)).includes(`「${name}」`), name); await tidy('styles that cannot be read');
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'looks-broken.png'));
    // The others can be used, and a picture is drawn. A file that is repaired is back when the menu opens again.
    await p.run(`document.querySelector('[value="m:好的"]').click()`); await p.key('Escape', 27); await make('a red fox'); assert.equal(await p.run(`data.jobs[0].options.style.name`), '好的');
    put('斷掉', {...good, name: '斷掉', text: '修好了'}); await p.click('#artMenu summary'); await p.until(`${names}==='好的,斷掉'&&!${note}.includes('「斷掉」')&&${note}.includes('「數字」')`);
    // Should the page itself not be able to take one, that one alone is left out.
    assert.deepEqual(await p.run(`(()=>{const x=ownLooks[0];takeLooks({styles:[{...x,folder:'a',version:'1',text:'\\ufeff'},x],broken:['b']});return [${names},brokenLooks];})()`), ['好的', ['b', 'a']]);
    // A style without words from elsewhere is refused in words, before anything is written.
    assert.match(await p.run(`takeLook({name:'外來的',text:'\\ufeff',soft:false,lora:null,loras:[],pictures:[]}).catch(e=>e.message)`), /都必須填寫/); assert.equal(fs.readdirSync(styles).length, 6);
  },
  // What a browser kept before the looks had folders goes there once, and nothing on the way may get lost.
  async moved() {
    const url = HOME, OLD = 'noctq.styleTemplates.v1', NOTE = 'noctq.styleTemplates.moved', PINS = 'noctq-style-pins-v154';
    const small = fs.readFileSync(path.join(folder, 'small.png')).toString('base64'), base = fs.readFileSync(path.join(folder, 'base.png')).toString('base64');
    // Written the way the page before wrote it, on a page that has nothing to move yet.
    const keep = (q, list, pictures, more = '') => q.run(`(async()=>{localStorage.setItem('${OLD}',${JSON.stringify(JSON.stringify(list))});
      for(const [key,files] of ${JSON.stringify(Object.entries(pictures))})await lookPictures.put(key,files.map(x=>new File([Uint8Array.from(atob(x),c=>c.charCodeAt(0))],'a.png',{type:'image/png'})));${more}})()`);
    const held = (q, keys) => q.run(`Promise.all(${JSON.stringify(keys)}.map(async k=>Promise.all((await lookPictures.read(k)).map(bytes)))).then(x=>JSON.stringify([localStorage.getItem('${OLD}'),x]))`);
    const go = async q => { await q.go(url); await q.run('looksReady'); }, toast = text('#toastText');
    const spoil = async (q, code) => (await q.send('Page.addScriptToEvaluateOnNewDocument', {source: code})).identifier, mend = (q, identifier) => q.send('Page.removeScriptToEvaluateOnNewDocument', {identifier});
    const whole = () => Object.fromEntries(fs.readdirSync(styles, {recursive: true, withFileTypes: true}).filter(f => f.isFile()).map(f => path.join(f.parentPath, f.name)).sort().map(f => [path.relative(styles, f), fs.readFileSync(f).toString('base64')]));
    const names = q => q.run(`ownLooks.map(x=>x.name)`), says = f => (({name, text, soft, lora, loras}) => ({name, text, soft, lora, loras}))(disk()[f][0]);
    const shot = (f, n) => fs.readFileSync(path.join(styles, f, '畫風圖', n)).toString('base64');
    const mine = [{name: '水彩', text: '透明的水彩\n', soft: true}, {name: '日/夜: 誰?', text: '[主題] 夜景'},
      {name: '結尾.', text: '墨線', loras: [{file: 'mine-600.safetensors', strength: .8, text: 'NQ', soft: true, source: 'E:\\雲端\\a.safetensors'}, {file: 'b.safetensors', strength: 1}], lora: 'mine-600.safetensors'},
      {name: '舊的', text: '油彩', lora: 'old.safetensors', strength: .5, source: 'D:\\old.safetensors'}];
    const shots = {'m:水彩': [small, base], 'c:m:水彩': [small], 'm:日/夜: 誰?': [base], 'c:m:舊的': [base]}, keys = Object.keys(shots);
    await keep(p, mine, shots, `art={key:'m:水彩',values:{}};save();`);
    const before = await held(p, keys);
    // 1. The disk refuses one of them, and the storage of the browser fails for the pictures of another. Both wait, the others go.
    let bad = await spoil(p, `(()=>{const real=window.fetch,get=IDBObjectStore.prototype.get;
      window.fetch=(u,o)=>u==='/api/styles/add'&&JSON.parse(o.body).name==='水彩'?Promise.resolve(new Response('{"error":"畫風的資料夾沒有變更：No space left on device"}',{status:500})):real(u,o);
      IDBObjectStore.prototype.get=function(k){if(k==='c:m:舊的')throw new DOMException('broken');return get.call(this,k);};})()`);
    await go(p);
    assert.match(await p.run(toast), /「水彩」、「舊的」還沒有搬到.+還在這個瀏覽器裡/); assert.deepEqual(await names(p), ['日/夜: 誰?', '結尾.']);
    await mend(p, bad);
    // 2. Cut off: the folder is written, but the page ends before it hears of that.
    bad = await spoil(p, `(()=>{const real=window.fetch;window.fetch=(u,o)=>u==='/api/styles/add'?real(u,o).then(()=>new Promise(()=>{})):real(u,o);})()`);
    await p.go(url); for (let i = 0; i < 200 && !disk()['水彩']; i++) await sleep(50);
    assert.deepEqual(Object.keys(disk()).sort(), ['日夜 誰', '水彩', '結尾'].sort()); await mend(p, bad);
    await go(p);
    assert.deepEqual(await names(p), ['日/夜: 誰?', '結尾.', '水彩', '舊的'], 'the rest goes on, and nothing came twice');
    assert.deepEqual(['水彩', '日夜 誰', '結尾', '舊的'].map(says), [{name: '水彩', text: '透明的水彩\n', soft: true, lora: null, loras: []}, {name: '日/夜: 誰?', text: '[主題] 夜景', soft: false, lora: null, loras: []},
      {name: '結尾.', text: '墨線', soft: false, lora: 'mine-600.safetensors', loras: [{file: 'mine-600.safetensors', strength: .8, text: 'NQ', soft: true, source: 'E:\\雲端\\a.safetensors'}, {file: 'b.safetensors', strength: 1, text: '', soft: false}]},
      {name: '舊的', text: '油彩', soft: false, lora: 'old.safetensors', loras: [{file: 'old.safetensors', strength: .5, text: '', soft: false, source: 'D:\\old.safetensors'}]}]);
    assert.deepEqual([shot('水彩', '預覽.png'), shot('水彩', '參考圖-1.png'), shot('水彩', '參考圖-2.png'), shot('日夜 誰', '參考圖-1.png'), shot('舊的', '預覽.png')].map(x => [small, base].indexOf(x)), [0, 0, 1, 1, 1], 'the pictures byte for byte');
    assert.equal(Object.values(disk()).flatMap(x => x[1]).length, 5);
    assert.deepEqual(await p.run(`[${text('#artLabel')},artPictures().length]`), ['水彩', 2], 'the draft still means it');
    assert.equal(await held(p, keys), before, 'the browser keeps what it had');
    // 3. Done twice, also after the note about it was lost.
    const after = whole(); await go(p); assert.deepEqual(whole(), after);
    await p.run(`localStorage.removeItem('${NOTE}')`); await go(p); assert.deepEqual(whole(), after, 'the same is there already');
    // 4. What the person deletes stays away.
    await p.run(`deleteLook(ownNamed('水彩'))`); await go(p); assert.deepEqual(await names(p), ['日/夜: 誰?', '結尾.', '舊的']);
    // 5. A page from before that was still open changes one: it comes beside the other.
    await keep(p, [...mine.map(x => x.name === '舊的' ? {...x, text: '厚的油彩'} : x), {name: '\u001c記號', text: '\u0085'}], {}); await go(p);
    assert.deepEqual(await names(p), ['日/夜: 誰?', '結尾.', '舊的', '舊的-2', '\u001c記號'], 'also one whose words are only a sign that nobody sees'); assert.equal(says('記號').text, '\u0085'); assert.deepEqual([says('舊的').text, says('舊的-2').text, shot('舊的-2', '預覽.png') === base], ['油彩', '厚的油彩', true]);
    // 6. Another browser with two tabs at once. One look is the same, one has the name of another, and several wait. A picture that nobody can read stays behind, its look does not.
    const other = await launch(folder, 2, way?.flags);
    try {
      const q = await other.page(1366, 768), more = [1, 2, 3].map(n => ({name: '同時 ' + n, text: 'text ' + n}));
      await q.go(url); const r = await other.page(1366, 768);
      await keep(q, [mine[2], {name: '舊的', text: '另一種油彩'}, {name: '舊的-3', text: '第三種'}, ...more], {'m:舊的': [small], 'm:同時 1': [base, small]}, `art={key:'m:舊的',values:{}};save();localStorage.setItem('${PINS}','["舊的","同時 2"]');`);
      const lost = `(()=>{const real=FileReader.prototype.readAsDataURL;FileReader.prototype.readAsDataURL=function(f){f.size===${Buffer.from(base, 'base64').length}?this.onerror(new Event('error')):real.call(this,f);};})()`;
      await spoil(q, lost); await spoil(r, lost);
      await Promise.all([q, r].map(x => x.send('Page.navigate', {url})));
      for (const one of [q, r]) { await one.send('Page.bringToFront'); await one.until('!!studio&&lastBoardRead>0', 'the tab in front is ready'); await one.run('looksReady'); } // The one behind does not ask for the jobs.
      const all = ['日/夜: 誰?', '結尾.', '舊的', '舊的-2', '\u001c記號', '舊的-4', '舊的-3', '同時 1', '同時 2', '同時 3'];
      for (const one of [q, r]) {
        assert.deepEqual(await names(one), all, 'every look once, and none got a name that another one had here');
        await one.until(`${text('#artLabel')}==='舊的-4'&&artNow().text==='另一種油彩'&&artPictures().length===1`, 'the draft means the look of this browser');
      }
      assert.deepEqual([await q.run(`localStorage.getItem('${PINS}')`), says('舊的').text, says('同時 1').text, disk()['同時 1'][1]], ['["舊的-4","同時 2"]', '油彩', 'text 1', ['參考圖-1.png']]);
      assert.equal((await Promise.all([q, r].map(x => x.run(toast)))).filter(x => /「同時 1」有圖片讀不出來/.test(x)).length, 1, 'the tab that moved it says so');
      assert.deepEqual([...q.problems, ...r.problems], []);
    } finally { await other.close(); }
    await p.click('#artMenu summary'); await p.until(`ownLooks.length===10&&document.querySelectorAll('#artOwn .look').length===12`, 'the menu asks for what another browser brought');
    await tidy('the menu with looks that came over'); await p.until(`[...document.querySelectorAll('#artOwn .look img')].filter(i=>i.naturalWidth>0).length>=5`, 'with their pictures');
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'looks-menu.png'));
  },
  // From a few pictures to a style in the list. The training itself needs the real card, so its files are put here.
  async training() {
    const all = async deed => { if (!await p.run(`document.querySelector('#trainAll').open`)) await p.click('#trainAll>summary'); await p.click(deed); }; // What can be done to all pictures hangs from one button.
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `training-${name}.png`)); } };
    const go = text('#trainGo'), words = n => `document.querySelectorAll('.train-card textarea')[${n}]`, loras = path.join(folder, 'main', 'comfy', 'output', 'loras');
    const open = async () => { await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(`document.querySelector('#trainDialog').open`); };
    const change = (element, value) => p.run(`(()=>{const e=${element};e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change'));})()`);
    await open();
    await p.until(shown('#trainName'), 'nothing is trained yet, so it asks for a name'); await tidy('a new training'); await look('new');
    await p.type('#trainName', '厚塗人物'); await p.click('text=建立');
    await p.until(`document.querySelector('#trainWriter').value==='ollama:mine-qwen4:32k'&&document.querySelector('#trainLength').value==='rich'`, 'a new training begins with the model that the settings name for it');
    assert.equal(await p.run(`document.querySelector('#trainChecker').value`), 'ollama:mine-qwen4:32k', 'and the same one checks');
    assert.equal(await p.run(`document.querySelector('#trainDrafts').value`), '3', 'and with several drafts'); await change(`document.querySelector('#trainDrafts')`, '1'); await p.until(shown('#trainFix'), 'one draft is corrected as before');
    await p.pick('#trainWriter', 'builtin'); await p.pick('#trainChecker', 'builtin'); await p.pick('#trainLength', 'usual');
    await p.until(`${go}==='加入圖片'`, 'it asks for pictures'); await tidy('no pictures'); await look('empty');
    await p.file('#trainFile', [path.join(folder, 'base.png'), path.join(folder, 'small.png')]);
    await p.until(`document.querySelectorAll('.train-card').length===2&&/^讓模型寫描述 · 2 張/.test(${go})&&!document.querySelector('#trainGo').hidden`, 'both pictures are there');
    // To ask a service that does not run takes seconds. An answer about the model from before the last choice is no answer, and the new one does not wait for it.
    const lacks = text('#trainNeeds summary'); await p.pick('#trainWriter', 'ollama'); await p.until(`/^✗ 還缺 5 項：寫描述和檢查的模型、ComfyUI/.test(${lacks})`, 'Ollama does not run');
    await p.run(`(()=>{const real=window.fetch;window.held=[];window.fetch=async(u,...r)=>{const a=await real(u,...r);if(/needs$/.test(u)&&window.held)await new Promise(go=>held.push(go));return a;};})()`);
    await p.pick('#trainWriter', 'clip'); await p.until(`held.length>0`); await p.run(`(window.late=held,window.held=null)`);
    await p.pick('#trainWriter', 'builtin'); await p.until(`/^✗ 還缺 4 項：ComfyUI/.test(${lacks})`, 'the built-in one is the text model that every training needs', 6000);
    await p.run(`late.forEach(go=>go())`); await sleep(200); assert.match(await p.run(lacks), /^✗ 還缺 4 項：ComfyUI/, 'the late answer changes nothing');
    // With the switch one press does all of it. It belongs to the training, and it is off at first.
    assert.equal(await p.run(`document.querySelector('#trainStraight').checked`), false);
    await p.click('#trainStraight'); await p.until(`${go}==='寫描述並訓練 · 2 張'&&/然後直接開始訓練，訓練約 \\d+ 分鐘/.test(${text('#trainNote')})`, 'it says what one press will do');
    await tidy('the training begins by itself'); await look('straight');
    await p.click('#trainStraight'); await p.until(`${go}==='讓模型寫描述 · 2 張'`);
    await p.file('#trainFile', [path.join(folder, 'base.png')]);
    await p.until(`/1 張已經有了/.test(${text('#trainNote')})`, 'the same picture is not added twice');
    // A whole folder: every shape of picture, with the words beside it. What is no picture stays out.
    const whole = path.join(folder, 'whole folder'), cards = `document.querySelectorAll('.train-card').length`;
    await p.file('#trainFolder', [whole]);
    await p.until(`${cards}===4&&/跳過 1 個/.test(${text('#trainNote')})`, 'the folder below it is read too');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('.train-card')].map(c=>c.querySelector('img').alt+'|'+c.querySelector('textarea').value)`),
      ['base.png|', 'small.png|', 'tall-2.png|直的圖，旁邊有描述', 'tall.png|'], 'two folders may hold the same name');
    await p.until(`[...document.querySelectorAll('.train-card img:not([hidden])')].every(i=>i.naturalWidth>0)`); await tidy('pictures of every shape'); await look('folder');
    await sleep(8600); assert.match(await p.run(text('#trainNote')), /跳過 1 個/, 'what was left out stays to be read');
    for (const n of [3, 2]) { await p.click(`.train-card:nth-child(${n + 1}) .icon`); await p.until(`${cards}===${n}`); }
    const at = await p.run(`(()=>{const r=document.querySelector('#trainGrid').getBoundingClientRect();return [r.x+40,r.y+40]})()`);
    for (const type of ['dragEnter', 'dragOver', 'drop']) await p.send('Input.dispatchDragEvent', {type, x: at[0], y: at[1], data: {items: [], files: [path.join(whole, 'more')], dragOperationsMask: 1}});
    await p.until(`${cards}===3`, 'a folder can be dropped'); await p.click('.train-card:nth-child(3) .icon'); await p.until(`${cards}===2`);
    await change(words(0), '我寫的描述');
    // A click shows a picture large, also before its subject is cut out.
    const large = `document.querySelector('#picPhoto')`, title = text('#picTitle'), isOpen = `document.querySelector('#picDialog').open`;
    // Closed is not yet over: a moment later the page empties the picture and scrolls back to its card, and a click in between misses.
    const isGone = `(!${isOpen}&&!${large}.hasAttribute('src'))`;
    await p.click('.train-pair'); await p.until(`${isOpen}&&${large}.naturalWidth===1280`, 'the picture, large');
    assert.deepEqual([await p.run(title), await p.run(text('#picAt')).then(t => t.slice(0, 9)), await p.run(`document.querySelector('#picBack').disabled`)], ['base.png', '第 1 / 2 張', true]);
    assert.equal(await p.run(`document.querySelector('#picPanel textarea').value`), '我寫的描述', 'its words stand beside it');
    await tidy('a picture in large'); await look('picture');
    // The arrows and the arrow keys go through the pictures. In the words the keys move the caret.
    await p.click('#picNext'); await p.until(`${title}==='small.png'&&${large}.naturalWidth>0&&!${large}.hidden`, 'the next one');
    // So does a finger: to the right is the one before.
    const stroke = async (css, by) => { const [x, y] = await p.run(`(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector(${JSON.stringify(css)}).getBoundingClientRect())`), touch = (type, ...at) => p.send('Input.dispatchTouchEvent', {type, touchPoints: at.map(([x, y]) => ({x, y}))}); await touch('touchStart', [x - by / 2, y]); for (let i = 1; i <= 6; i++) await touch('touchMove', [x - by / 2 + by * i / 6, y]); await touch('touchEnd'); };
    await stroke('#picPhoto', 160); await p.until(`${title}==='base.png'&&!${large}.hidden`, 'to the right: the one before'); await stroke('#picPhoto', -160); await p.until(`${title}==='small.png'&&${large}.naturalWidth>0&&!${large}.hidden`, 'to the left: the next one');
    assert.equal(await p.run(`document.querySelector('#picNext').disabled`), true); await p.key('ArrowLeft', 37); await p.until(`${title}==='base.png'`, 'and back with a key, although the button that had the focus is off');
    await p.click('#picPanel textarea'); await p.key('ArrowRight', 39); assert.equal(await p.run(title), 'base.png');
    // The small pictures below lead to any of them, and say which one still needs something.
    assert.deepEqual(await p.run(`[...document.querySelectorAll('.pic-thumb')].map(b=>[b.ariaLabel,b.ariaCurrent])`), [['base.png', 'true'], ['small.png，還沒有描述', null]]);
    await p.click('.pic-thumb:nth-child(2)'); await p.until(`${title}==='small.png'&&${text('#picWrite')}==='讓模型寫描述'&&document.querySelector('#picCheck').hidden`, 'one without words has only the writing');
    await p.click('.pic-thumb:nth-child(1)'); await p.until(`${title}==='base.png'&&${text('#picWrite')}==='重寫描述'`);
    // What holds for the training is a switch, and the card says the same.
    await p.click('#picExam'); await p.until(`document.querySelector('#picExam').checked&&document.querySelector('#picOnly').disabled&&/考題/.test(document.querySelector('#picDesk .row').textContent)`, 'kept for the test');
    await p.click('#picExam'); await p.until(`!document.querySelector('#picExam').checked&&!document.querySelector('#picOnly').disabled`);
    await p.click('#picOnly'); await p.until(`!document.querySelector('#picOnly').checked&&/連背景一起學/.test(${text('#picOnlyNote')})`); await p.click('#picOnly'); await p.until(`document.querySelector('#picOnly').checked`);
    // Words that are typed here are those of the card, also when the arrow comes right after them.
    await p.run(`(()=>{const e=document.querySelector('#picPanel textarea');e.value='在大圖旁邊改的';e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await p.click('#picNext'); await p.until(`${title}==='small.png'`); assert.equal(await p.run(words(0) + '.value'), '在大圖旁邊改的'); await p.click('#picBack'); await p.until(`${title}==='base.png'`);
    // Words that did not arrive: the reason shows here, they stay on the screen, and they are sent once more.
    const said = `document.querySelector('#picDialog #toast')`;
    await p.run(`window.realFetch=fetch;window.fetch=(u,o)=>/words$/.test(u)?Promise.reject(new TypeError('x')):realFetch(u,o)`);
    await change(`document.querySelector('#picPanel textarea')`, '我寫的描述'); await p.click('#picNext'); await p.until(`${said}?.hidden===false&&${said}.classList.contains('failed')`, 'why it was not saved');
    await p.run('window.fetch=realFetch'); await p.click('#toastClose'); await p.click('#picExam'); await p.until(`document.querySelector('#picExam').checked`); await p.click('#picExam');
    await p.until(`fetch('/api/training/'+encodeURIComponent(document.querySelector('#trainChoice').value)).then(r=>r.json()).then(x=>x.pictures[0].words==='我寫的描述')`, 'saved after all'); assert.equal(await p.run(words(0) + '.value'), '我寫的描述');
    // One that is taken out makes room for the next, and can be brought back from here.
    await p.until(`${title}==='small.png'&&!document.querySelector('#picExam').checked`); await p.click('#picDrop'); await p.until(`${title}==='base.png'&&/1 張/.test(${text('#picAt')})&&document.querySelector('#picStrip').hidden`, 'the other one');
    await p.click('#picDialog #undoArchive'); await p.until(`/2 張/.test(${text('#picAt')})&&!document.querySelector('#picStrip').hidden&&${cards}===2`, 'it is back');
    await p.key('Escape', 27); await p.until(`${isGone}&&document.querySelector('#trainDialog').open&&document.activeElement.className==='train-pair'`, 'back to the pictures');
    const extra = `document.querySelector('#trainCutNow')`, menu = n => `.train-card:nth-child(${n}) .train-menu`;
    const items = n => p.run(`[...document.querySelectorAll('${menu(n)} .deed')].filter(b=>!b.hidden).map(b=>b.querySelector('span').textContent)`);
    const deed = async (n, name) => {
      await p.click(`${menu(n)} summary`); await sleep(150); // The open menu scrolls into view.
      await p.click(`${menu(n)} .deed:nth-of-type(${1 + await p.run(`[...document.querySelectorAll('${menu(n)} .deed')].findIndex(b=>b.querySelector('span').textContent==='${name}')`)})`);
    };
    // Words and subjects are two steps, and either can come first.
    await p.until(`${go}==='讓模型寫描述 · 1 張'&&!${extra}.hidden&&${extra}.textContent==='先去背 · 2 張'`);
    await p.click('#trainCut'); await p.until(`${extra}.hidden`, 'nothing is cut out when all of the picture is learned');
    await p.click('#trainCut'); await p.until(`!${extra}.hidden`);
    assert.deepEqual(await items(1), ['重寫描述', '檢查描述', '清空描述', '替這張去背', '這張不去背', '留作考題']);
    await p.click(`${menu(2)} summary`); await tidy('the menu of a picture'); await look('menu');
    await p.key('Escape', 27); assert.deepEqual(await p.run(`[document.querySelector('#trainDialog').open,!!document.querySelector('.train-menu[open]')]`), [true, false], 'Escape closes the menu first');
    await deed(2, '這張不去背'); await p.until(`${extra}.textContent==='先去背 · 1 張'&&/不去背/.test(${text('.train-card:nth-child(2) .row')})`, 'one picture is learned whole');
    await deed(2, '這張也去背'); await p.until(`${extra}.textContent==='先去背 · 2 張'`);
    await deed(1, '替這張去背'); await p.until(`${extra}.textContent==='先去背 · 1 張'&&!${extra}.hidden`, 'one picture is cut out alone');
    await p.click('#trainCutNow'); await p.until(`${extra}.hidden&&!document.querySelector('#trainGo').hidden&&${go}==='讓模型寫描述 · 1 張'`, 'the others follow');
    await p.click('#trainGo');
    await p.until(`/^開始訓練/.test(${go})&&!document.querySelector('#trainGo').hidden&&${words(1)}.value!==''`, 'the model wrote what was missing');
    assert.equal(await p.run(`${words(0)}.value`), '我寫的描述', 'words of the person stay');
    // One slider for all pictures. A click shows one of them large, and a wrong one is asked for again.
    await p.until(`document.querySelector('#trainSlide').checkVisibility()&&[...document.querySelectorAll('.train-pair .clear')].every(i=>i.naturalWidth>0)`, 'both subjects are cut out');
    const line = `getComputedStyle(document.querySelector('.train-pair .clear')).clipPath`, half = await p.run(line);
    await p.run(`(()=>{const e=document.querySelector('#trainSplit');e.value=80;e.dispatchEvent(new Event('input'));})()`);
    assert.notEqual(await p.run(line), half, 'the slider moves the line in the pictures');
    assert.deepEqual([await p.run(`${text('#trainSlide')}.trim().split(/\\s+/)`), await p.run(line)], [['去背後', '原圖'], 'inset(0px 20% 0px 0px)'], 'each name is on the side that it names');
    await tidy('pictures with words'); await look('pictures');
    await p.click('.train-pair'); await p.until(`${isOpen}&&!${large}.hidden&&!document.querySelector('#picCut').hidden`, 'the picture, large');
    const plain = await p.run(`${large}.src`); await p.click('#picCut'); await p.until(`${large}.src!==${JSON.stringify(plain)}&&!${large}.hidden&&document.querySelector('#picCut').ariaPressed==='true'`, 'only its subject, in the same place');
    await tidy('a cutout in large'); await look('cutout');
    await p.size(390, 844); await tidy('a picture in large on a phone'); await look('picture-phone');
    await p.run(`document.querySelector('#picDialog').scrollTo(0,9999)`); await look('picture-phone-end'); await p.size(1366, 768); await p.click('#picWhole'); await p.until(`${large}.src===${JSON.stringify(plain)}`);
    await p.key('Escape', 27); await p.until(isGone);
    const cutout = `document.querySelector('.train-card:nth-child(2) .clear').src`, wrong = await p.run(cutout);
    await deed(2, '重做去背'); await p.until(`${cutout}!==${JSON.stringify(wrong)}&&!document.querySelector('#trainGo').hidden`, 'it is cut out again');
    // Words can be written again too, and the old ones come back.
    await deed(1, '重寫描述'); await p.until(`${words(0)}.value!=='我寫的描述'&&${words(0)}.value!==''&&!document.querySelector('#trainGo').hidden`, 'the model wrote it again');
    const turn = `document.querySelector('.train-card .train-turn')`;
    assert.deepEqual(await p.run(`[${turn}.textContent,${turn}.lastChild.disabled]`), ['‹2/2›', true]); await tidy('two versions of the words');
    await p.click('.train-card .train-turn button'); await p.until(`${words(0)}.value==='我寫的描述'`, 'the old words are back');
    await p.click('.train-card .train-turn button:last-child'); await p.until(`${words(0)}.value!=='我寫的描述'&&${turn}.lastChild.disabled`, 'and the new ones again');
    await p.click('.train-card .train-turn button'); await p.until(`${words(0)}.value==='我寫的描述'`);
    await p.run(`(()=>{const [back,on]=${turn}.querySelectorAll('button');for(let n=0;n<4;n++){on.click();back.click();}})()`); await sleep(600);
    assert.deepEqual(await p.run(`[${words(0)}.value,${turn}.textContent]`), ['我寫的描述', '‹1/2›'], 'late answers do not undo what was chosen last');
    // A person tells what is wrong, and the model changes that. What it changed is listed, and each of them can go back.
    await change(words(0), '一位少年，看著鏡頭，坐著。'); await control({writer: '一位少年，看著畫面右側，坐著。'}); await p.click('.train-pair'); await p.until(`${isOpen}&&${text('#picWrite')}==='重寫描述'`);
    await p.click('#picHint'); await p.type('#picHint', '他看的是右邊'); await p.until(`${text('#picWrite')}==='照提示重寫'`); await tidy('a hint for the model'); await look('hint');
    await p.click('#picNext'); assert.equal(await p.run(`document.querySelector('#picHint').value`), '', 'it belongs to its picture'); assert.equal(await p.run(shown('#picSaid')), false); await p.click('#picBack'); assert.equal(await p.run(`document.querySelector('#picHint').value`), '他看的是右邊');
    await p.click('#picHint'); await p.key('Enter', 13); await p.until(`document.querySelector('#picPanel textarea').value==='一位少年，看著畫面右側，坐著。'&&/檢查過了/.test(${text('#picMark')})&&!document.querySelector('#picDeeds').hidden`, 'changed and checked');
    const sent = (await (await fetch(`http://127.0.0.1:${comfy}/control`, {method: 'POST', body: '{}'})).json()).asked; assert.ok(sent.some(t => t.includes('他看的是右邊') && t.includes('看著鏡頭')), 'the model got the words and the hint: ' + JSON.stringify(sent.slice(-4)));
    assert.deepEqual(await p.run(`[document.querySelector('#picHint').value,${text('#picWrite')},document.querySelector('#picDesk .train-fixes summary').textContent,document.querySelector('#picDesk .train-fixes button').textContent]`), ['他看的是右邊', '重寫描述', '模型改了 1 處', '看著鏡頭 → 看著畫面右側'], 'the hint stays, and the words follow it');
    await look('hinted'); assert.equal(await p.run(text('#picSaid')), '已照提示改了 1 處，列在描述下面。');
    await p.type('#picHint', '再看一次手'); await p.key('Enter', 13); await p.until(`/沒有改出不一樣的描述/.test(${text('#picSaid')})&&${shown('#picSaid')}`, 'the page says that the hint did nothing');
    assert.equal(await p.run(`document.querySelector('#picHint').value`), '再看一次手', 'and it can be put in other words'); await tidy('a hint that did nothing'); await look('hint-missed'); await p.type('#picHint', '');
    await change(`document.querySelector('#picPanel textarea')`, '我寫的描述'); await control({writer: ''}); await p.key('Escape', 27); await p.until(isGone);
    // What every description has to say, how long it is and who writes it belong to the training.
    const writing = `fetch('/api/training/'+encodeURIComponent('厚塗人物')).then(r=>r.json()).then(x=>[x.settings['描述方向'],x.settings['描述長度'],x.settings['步數']].join('|'))`;
    // What the models are told: every step can be read, some can be left out, and the language can be chosen.
    await p.run(`document.querySelector('#trainHarness').open=true`);
    await p.until(`document.querySelectorAll('#trainAsked .train-step').length===15`, 'every step is shown');
    await p.run(`[...document.querySelectorAll('#trainAsked input')].find(x=>!x.disabled).click()`);
    await p.until(`[...document.querySelectorAll('#trainAsked input')].filter(x=>!x.checked&&!x.disabled).length===1`, 'a step is left out');
    await look("harness");
    await p.run(`[...document.querySelectorAll('#trainAsked input')].find(x=>!x.checked&&!x.disabled).click()`);
    // Without any of them the model reads only what the person wrote. The other switches come back as they were.
    const stepsBox = `document.querySelector("#trainAsked")`, sentBox = `document.querySelector('#trainSent')`;
    assert.deepEqual(await p.run(`[${sentBox}.checkVisibility(),${stepsBox}.inert]`), [false, false]);
    const fixes = await p.run(`document.querySelector('#trainFix').checked`);
    await p.click('#trainPlain'); await p.until(`${sentBox}.checkVisibility()&&${stepsBox}.inert&&${sentBox}.lastChild.textContent==='描述這張圖片。'&&document.querySelector('#trainFix').disabled&&document.querySelector('#trainOff').textContent==='純 prompt'`, 'all that is sent can be read');
    await tidy('nothing but the words of the person'); await look('plain');
    await p.click('#trainPlain'); await p.until(`!${sentBox}.checkVisibility()&&!${stepsBox}.inert&&!document.querySelector('#trainFix').disabled`, 'and back');
    assert.equal(await p.run(`document.querySelector('#trainFix').checked`), fixes);
    await p.run(`document.querySelector('#trainHarness').open=false`);
    await change(`document.querySelector('#trainWish')`, '衣服要寫材質'); await change(`document.querySelector('#trainLength')`, 'rich');
    for (let n = 0; n < 50 && await p.run(writing) !== '衣服要寫材質|rich|0'; n++) await sleep(100);
    assert.equal(await p.run(writing), '衣服要寫材質|rich|0');
    const writer = `document.querySelector('#trainWriter')`, chosen = `fetch('/api/training/'+encodeURIComponent('厚塗人物')).then(r=>r.json()).then(x=>x.settings['描述模型'])`;
    assert.deepEqual(await p.run(`[...${writer}.options].map(o=>o.textContent)`), ['Qwen3-VL 8B · ComfyUI', 'Qwen3-VL 8B Uncensored · ComfyUI', 'Qwen3.6-35B · Ollama（較慢）', 'Qwen4 · Ollama（較慢）', 'Qwen3.6-35B-Uncensored:Q8 · Ollama（較慢）', 'Qwen4-35B · Basalt'], 'a long name is shown short, unless two would be the same');
    await tidy('who writes the descriptions'); await look('writer');
    for (const name of ['ollama:mine-qwen4:32k', 'basalt:Qwen4-35B-A3B-Uncensored-STQ-3.000bpw-16GB', 'ollama', 'builtin']) {
      await change(writer, name); for (let n = 0; n < 50 && await p.run(chosen) !== name; n++) await sleep(100);
      assert.equal(await p.run(chosen), name);
      await p.until(`document.querySelector('#trainChecker').value===${JSON.stringify(name)}`, 'the check follows as long as nobody chose another model for it');
    }
    await p.pick('#trainWriter', 'ollama'); await p.until(`document.querySelector('#trainChecker').value==='ollama'`);
    await p.pick('#trainChecker', 'ollama:mine-qwen4:32k'); await tidy('two large models'); await look('two-models');
    await p.pick('#trainWriter', 'builtin'); await sleep(300); await p.until(`document.querySelector('#trainChecker').value==='ollama:mine-qwen4:32k'`, 'one that somebody chose stays'); await p.pick('#trainChecker', 'builtin');
    // The check marks a phrase, and a click takes over what the picture shows.
    await p.until(`document.querySelector('#trainCheck').textContent==='檢查有沒有寫錯 · 1 張'`, 'what the model wrote was checked at once, and only the typed words are left');
    await change(words(1), '第二張的描述'); await control({verdicts: '1｜錯', instead: '1｜模型看到的'});
    await p.until(`document.querySelector('#trainCheck').textContent==='檢查有沒有寫錯 · 2 張'`);
    // Answers arrive while the page is read. What is being read stays where it is, however much appears above it.
    await p.size(390, 844); await p.until(`${words(1)}.checkVisibility()`, 'a phone shows the pictures first'); await p.run(`${words(1)}.focus()`); await sleep(100);
    const places = () => p.run(`[document.querySelector('.train-card').offsetHeight,Math.round(${words(1)}.getBoundingClientRect().top)]`), [tall, top] = await places();
    await p.run(`document.querySelector('#trainCheck').click()`);
    const doubt = `document.querySelector('.train-doubts button')`, only = `document.querySelector('#trainDoubts')`;
    await p.until(`document.querySelectorAll('.train-doubts button').length===2&&document.querySelector('#trainCheck').textContent==='都檢查過了'`, 'both pictures have something to look at');
    const [taller, now] = await places(); assert.ok(taller > tall, `the card above grew, ${tall} to ${taller}`); assert.ok(Math.abs(now - top) <= 1, `the card that is read moved from ${top} to ${now}`);
    await look('doubts-phone'); await p.size(1400, 900);
    assert.equal(await p.run(`${doubt}.textContent`), '我寫的描述 → 模型看到的'); await tidy('phrases that may be wrong'); await look('doubts');
    await p.click('.train-doubts button'); await p.until(`${words(0)}.value==='模型看到的'&&${only}.textContent==='只看可能寫錯的 · 1 張'`, 'the phrase is changed');
    await p.click('#trainDoubts'); assert.deepEqual(await p.run(`[...document.querySelectorAll('.train-card')].map(c=>c.checkVisibility())`), [false, true], 'only what may be wrong');
    await p.click('#trainDoubts');
    // What cannot be seen is taken out, by itself or with all the others, and ‹ brings it back.
    const drop = `document.querySelector('#trainDrop')`;
    await change(words(0), '一位少年，口袋，坐著。'); await control({verdicts: '1｜對\n2｜錯\n3｜對', instead: '2｜沒有口袋'});
    await p.until(`document.querySelector('#trainCheck').textContent==='檢查有沒有寫錯 · 1 張'`);
    // The window may be closed meanwhile. It lists what was found when it is opened again.
    await p.run(`document.querySelector('#trainCheck').click();document.querySelector('#trainClose').click()`); await p.until(`fetch('/api/training').then(r=>r.json()).then(x=>!x.running&&x.last?.step==='check')`); await sleep(300);
    await p.click('#artMenu summary'); await p.click('#trainOpen');
    await p.until(`${doubt}?.textContent==='口袋 → 拿掉'&&${drop}.textContent==='可能寫錯的都拿掉 · 2 句'&&!${drop}.disabled`, 'nothing takes the place of what is not there');
    await p.until(`document.querySelector('#trainGrid').classList.contains('doubted')&&/2 張有可能寫錯的句子。下面先只列出這幾張/.test(${text('#trainNote')})`, 'what needs a look is listed by itself');
    await tidy('phrases to take out'); await look('drop');
    await p.click('.train-doubts button'); await p.until(`${words(0)}.value==='一位少年，坐著。'&&${drop}.textContent==='可能寫錯的都拿掉 · 1 句'`, 'one phrase less');
    await all('#trainDrop'); await p.until(`${words(1)}.value===''&&${drop}.hidden`, 'all of them at once');
    await p.click('.train-card:nth-of-type(2) .train-turn button'); await p.until(`${words(1)}.value==='第二張的描述'`, 'and back');
    await change(words(0), '我寫的描述'); await control({verdicts: '1｜對'}); await p.until(`document.querySelector('#trainCheck').textContent.startsWith('檢查有沒有寫錯')`, 'the typed words are kept');
    // All of them can be written again, after a second click. The old words come back as before.
    await all('#trainAgain'); assert.match(await p.run(text('#trainAgain')), /^再按一次，2 張都重寫/);
    await all('#trainAgain'); await p.until(`${words(0)}.value!=='我寫的描述'&&!document.querySelector('#trainGo').hidden`, 'all of them were written again');
    await p.until(`document.querySelector('#trainCheck').textContent==='都檢查過了'`, 'and checked');
    // To begin anew the words of one picture, or of all of them, can be emptied. One click brings them back.
    const wordsNow = () => p.run(`[${words(0)}.value,${words(1)}.value]`), kept = await wordsNow(), undo = `document.querySelector('#undoArchive')`; assert.ok(kept.every(Boolean));
    await p.click('.train-card .train-menu summary'); await p.run(`[...document.querySelectorAll('.train-card .deed')].find(b=>b.textContent==='清空描述').click()`);
    await p.until(`${words(0)}.value===''&&${words(1)}.value!==''&&/已清空這張的描述/.test(${text('#toastText')})`, 'only this one'); await look('one-emptied');
    await p.run(`${undo}.click()`); await p.until(`${words(0)}.value===${JSON.stringify(kept[0])}`, 'and back');
    await all('#trainClear'); assert.equal(await p.run(text('#trainClear')), '再按一次，2 張的描述都清空');
    await p.click('#trainCount'); assert.equal(await p.run(text('#trainClear')), '全部清空', 'a click beside it takes it back'); assert.deepEqual(await wordsNow(), kept);
    await all('#trainClear'); await all('#trainClear'); await p.until(`${words(0)}.value===''&&${words(1)}.value===''&&document.querySelector('#trainClear').hidden&&document.querySelector('#trainAgain').hidden`, 'all of them');
    await tidy('without words'); await look('all-emptied');
    assert.equal(await p.run(`[...document.querySelectorAll('.train-card .train-turn')].every(x=>x.hidden)`), true, 'nothing stands behind them');
    // A file is in use, so the first try fails. The offer to undo stays, and the second one brings everything back.
    await p.run(`(()=>{const real=window.fetch;window.fetch=(url,more)=>String(url).endsWith('/clear')?(window.fetch=real,Promise.resolve(new Response('{"error":"檔案寫不進去"}',{status:500}))):real(url,more);})()`);
    await p.run(`${undo}.click()`); await p.until(`!${undo}.hidden&&/還沒有全部復原/.test(${text('#toastText')})`, 'the offer stays'); assert.deepEqual(await wordsNow(), ['', '']); await look('undo-failed');
    await p.run(`${undo}.click()`); await p.until(`${words(1)}.value===${JSON.stringify(kept[1])}`, 'the others come back too'); assert.deepEqual(await wordsNow(), kept);
    const back = `document.querySelector('.train-card .train-turn')`; assert.equal(await p.run(`${back}.hidden`), false, 'and what they were before');
    // The same for the pictures.
    await all('#trainEmpty'); assert.equal(await p.run(text('#trainEmpty')), '再按一次，2 張都移除'); await look('empty-armed');
    await p.click('#trainCount'); assert.equal(await p.run(text('#trainEmpty')), '全部移除');
    await all('#trainEmpty'); await all('#trainEmpty'); await p.until(`!document.querySelector('.train-card')&&document.querySelector('#trainEmpty').hidden&&/已移除 2 張圖/.test(${text('#toastText')})`, 'no picture is left');
    await tidy('without pictures'); await look('no-pictures');
    await p.run(`${undo}.click()`); await p.until(`document.querySelectorAll('.train-card').length===2`, 'both come back'); assert.deepEqual(await wordsNow(), kept);
    // What the model put right by itself is listed under the picture. A click takes one of them back, ‹ all of them.
    const home = path.join(folder, 'main', 'data', 'style-training', '厚塗人物'), fixed = `document.querySelector('.train-fixes')`, list = `document.querySelector('#trainPoints')`;
    const put = (name, text) => fs.writeFileSync(path.join(home, name), typeof text === 'string' ? text : JSON.stringify(text));
    assert.deepEqual(await p.run(`[document.querySelector('#trainFix').checked,${list}.value.split('，').length>=8,${fixed}.checkVisibility()]`), [true, true, false], 'a new training puts its words right by itself, and the model made its list');
    const draft = '一位少年，身旁有藍色書包的朋友，黑色短髮，站著，手拿書，木頭地板。', better = '一位少年，身旁有藍色書包的朋友，棕色短髮，站著，藍色書包，條紋上衣。';
    fs.mkdirSync(path.join(home, '舊版描述'), {recursive: true}); put('舊版描述/base.png.json', {words: [draft]}); put('base.txt', better);
    put('修正.json', {'base.png': {from: draft, to: better, changes: [['黑色短髮', '棕色短髮'], ['手拿書', '藍色書包'], ['木頭地板', ''], ['', '條紋上衣']]}});
    put('必寫項目.json', {for: ['衣服要寫材質', 'rich'], points: '髮色，髮型，視線方向，衣服材質'});
    await shut(); await p.click('#artMenu summary'); await p.click('#trainOpen');
    await p.until(`${fixed}.checkVisibility()&&${fixed}.firstChild.textContent==='模型改了 4 處'&&${list}.value==='髮色，髮型，視線方向，衣服材質'`, 'what was changed, and the list of the model');
    await p.click('.train-fixes summary'); assert.deepEqual(await p.run(`[...${fixed}.querySelectorAll('button')].map(b=>b.textContent)`), ['黑色短髮 → 棕色短髮', '手拿書 → 藍色書包', '木頭地板 → 拿掉', '補上 條紋上衣']);
    await tidy('what the model put right'); await look('fixes');
    await p.click('.train-fixes button'); await p.until(`${words(0)}.value==='一位少年，身旁有藍色書包的朋友，黑色短髮，站著，藍色書包，條紋上衣。'&&${fixed}.firstChild.textContent==='模型改了 3 處'&&${fixed}.open`, 'one is taken back, and the list knows it at once', 3000);
    await p.click('.train-fixes button'); await p.until(`${words(0)}.value==='一位少年，身旁有藍色書包的朋友，黑色短髮，站著，手拿書，條紋上衣。'&&${fixed}.firstChild.textContent==='模型改了 2 處'`, 'only the whole phrase is changed, not the friend with the same bag');
    await p.run(`(()=>{const b=${fixed}.querySelector('button');b.click();b.click();})()`); await p.until(`${words(0)}.value==='一位少年，身旁有藍色書包的朋友，黑色短髮，站著，手拿書，條紋上衣，木頭地板。'&&${fixed}.firstChild.textContent==='模型改了 1 處'`, 'a double click adds it once');
    await p.click('.train-fixes button'); await p.until(`${words(0)}.value===${JSON.stringify(draft)}&&${fixed}.hidden`, 'and one that was added');
    // All of them at once with ‹. What was typed into the newer words is still there after the window was closed.
    await change(words(0), better.replace('站著', '坐著')); await p.until(`${fixed}.firstChild.textContent==='模型改了 4 處'`);
    await p.click('.train-card .train-turn button'); await p.until(`${words(0)}.value===${JSON.stringify(draft)}&&${fixed}.hidden`, 'as the model wrote it first');
    await shut(); await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(`${words(0)}?.value===${JSON.stringify(draft)}`);
    assert.equal(await p.run(`${turn}.textContent`), '‹1/2›'); await p.click('.train-card .train-turn button:last-child'); await p.until(`${words(0)}.value===${JSON.stringify(better.replace('站著', '坐著'))}`, 'nothing is lost by looking');
    // Where somebody looks was taken out and nothing took its place. The page asks for it until it is there.
    const told = await p.run(`${words(0)}.value`); await p.until(`fetch('/api/training/'+encodeURIComponent('厚塗人物')).then(r=>r.json()).then(x=>x.pictures.find(y=>y.file==='base.png').words===${JSON.stringify(told)})`, 'the page has stored it, so it does not write over the next words');
    put('base.txt', '一位少年，棕色短髮。'); put('修正.json', {'base.png': {from: '一位少年，視線看向左下方，黑色短髮。', to: '一位少年，棕色短髮。', changes: [['視線看向左下方', ''], ['黑色短髮', '棕色短髮']]}});
    await shut(); await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(`${fixed}.firstChild.textContent==='模型改了 2 處。視線拿掉了，請自己補'`);
    await change(words(0), '一位少年，雙眼看向前方，棕色短髮。'); await p.until(`${fixed}.firstChild.textContent==='模型改了 2 處'`, 'it is there now'); await change(words(0), told);
    assert.equal(await p.run(`document.querySelector('#trainFix').closest('.row').querySelector('.tip').checkVisibility()`), true, 'the switch is explained');
    // The person may change the list. Without words it is the one of the model again.
    await change(list, '髮色，鞋子'); await change(`document.querySelector('#trainWish')`, '別的要求'); await p.until(`fetch('/api/training/'+encodeURIComponent('厚塗人物')).then(r=>r.json()).then(x=>x.settings['描述方向']==='別的要求'&&x.points==='髮色，鞋子')`, 'it stays with another wish');
    await change(`document.querySelector('#trainWish')`, '衣服要寫材質'); await change(list, ''); await p.until(`${list}.value==='髮色，髮型，視線方向，衣服材質'`, 'the list of the model is back');
    const row = `document.querySelector('#trainPointsRow')`, untried = `document.querySelector('#trainFixNote')`;
    await p.until(`!${untried}.hidden`, 'it says that this model was not measured'); await tidy('a model that was not measured');
    await p.pick('#trainChecker', 'ollama:mine-qwen4:32k'); await p.until(`${untried}.hidden`); await p.pick('#trainChecker', 'builtin'); await p.until(`!${untried}.hidden`);
    await p.click('#trainFix'); await p.until(`${row}.hidden&&${untried}.hidden`, 'nothing is put right, so no list is needed'); await p.click('#trainFix'); await p.until(`!${row}.hidden`);
    await p.pick('#trainLength', 'usual'); await p.until(`${row}.hidden`, 'a short description does not tell everything'); await p.pick('#trainLength', 'rich'); await p.until(`!${row}.hidden`);
    await change(words(0), '我寫的描述'); await p.until(`fetch('/api/training/'+encodeURIComponent('厚塗人物')).then(r=>r.json()).then(x=>x.pictures[0].words==='我寫的描述')`);
    // One picture leaves and comes back with its words. Another is kept back to compare with.
    await p.click('.train-card .icon'); await p.until(`document.querySelectorAll('.train-card').length===1`);
    await p.click('#undoArchive'); await p.until(`document.querySelectorAll('.train-card').length===2&&${words(0)}.value==='我寫的描述'`, 'back with its words');
    await deed(1, '留作考題'); await p.until(`/1 張留作考題/.test(${text('#trainCount')})`);
    await p.click('#trainParts [value=learn]'); await p.until(shown('#trainSteps'), 'how it trains has a side of its own');
    await change(`document.querySelector('#trainSteps')`, '700'); await change(`document.querySelector('#trainAsks')`, '一隻貓\n\n一位老人');
    const settings = `fetch('/api/training/'+encodeURIComponent('厚塗人物')).then(r=>r.json()).then(x=>[x.settings['步數'],x.settings['試畫'].join(),x.settings['考題'].join()].join('|'))`;
    for (let n = 0; n < 50 && await p.run(settings) !== '700|一隻貓,一位老人|base.png'; n++) await sleep(100);
    assert.equal(await p.run(settings), '700|一隻貓,一位老人|base.png');
    await tidy('the settings of a training'); await look('settings');
    // The pictures are learned as large as they are, or at a size of one's own.
    const edge = `fetch('/api/training/'+encodeURIComponent('厚塗人物')).then(r=>r.json()).then(x=>x.settings['圖片邊長'])`, note = text('#trainEdgeNote');
    assert.match(await p.run(note), /^每張都用 \d+ × \d+。$/);
    await change(`document.querySelector('#trainEdge')`, 'own'); await p.until(shown('#trainOwn'), 'the fields for a size of its own');
    await p.until(`document.activeElement.id==='trainWide'`);
    await change(`document.querySelector('#trainWide')`, '820'); for (let n = 0; n < 50 && !/^820x/.test(await p.run(edge)); n++) await sleep(100);
    await change(`document.querySelector('#trainHigh')`, '1200'); for (let n = 0; n < 50 && await p.run(edge) !== '820x1200'; n++) await sleep(100);
    assert.equal(await p.run(edge), '820x1200'); await tidy('a size of its own'); await look('own-size');
    await change(`document.querySelector('#trainHigh')`, '3000'); await p.until(`/更吃顯示卡記憶體/.test(${note})`, 'a large one tells what it costs');
    await shut(); await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(`document.querySelector('#trainDialog').open`);
    await p.until(`document.querySelector('#trainEdge').value==='own'&&document.querySelector('#trainHigh').value==='3000'&&document.querySelector('#trainChoice').length>0&&!document.querySelector('#trainPictures').hidden`, 'it is still there');
    await change(`document.querySelector('#trainEdge')`, '0'); await p.until(`document.querySelector('#trainOwn').hidden&&/^每張都用/.test(${note})`, 'and back to the size of the pictures');
  },
  // From the finished files to a look that draws, and a copy that brings everything back.
  // Backups from the settings: where to, what of it is private, now, and back again.
  async backup() {
    const PATIENT = 90000; // A backup is a program of its own, and gives way to all others. On a busy computer it takes its time.
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `backup-${name}.png`)); } };
    const there = path.join(folder, '備份 #1'), note = text('#backupNote'), box = name => `[...document.querySelectorAll('#backupBox .pack-row')].find(x=>x.querySelector('span').textContent==='${name}').querySelector('input')`;
    const ask = (where, body) => p.run(`fetch('/api/${where}',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:${JSON.stringify(JSON.stringify(body))}}).then(r=>r.status)`);
    const files = () => fs.readdirSync(there, {recursive: true}).join(), idle = `!document.querySelector('#backupNow').disabled`, open = async () => { await p.run(`document.querySelector('#exampleMenu').open=true;document.querySelector('#settingsOpen').click();document.querySelector('#settingsDialog').scrollTop=0;document.querySelector('[aria-controls=backupBox]').click();window.places=()=>['#settingsDialog','[aria-controls=settingsMore]','#backupTitle'].map(s=>document.querySelector(s).getBoundingClientRect()).map(r=>[r.top,r.height]).join();window.wasAt=places()`); await p.until(`document.querySelectorAll('#backupPlace option').length>1`); assert.equal(await p.run(`places()===wasAt`), true, 'nothing beside or above the backups moves when they arrive'); };
    const how = text('[aria-controls=backupBox] small'), folded = `['More','Private','Back'].map(x=>document.querySelector('#backup'+x+'Now').textContent)`, warned = `[/備份：/.test(document.querySelector('#settingsOpen').title),...['[aria-controls=backupBox]','#backupPrivate'].map(s=>document.querySelector(s).classList.contains('warned'))]`; // The models are missing here too, and the button says that as well.
    for (const [name, file] of [['水彩', 'base.png'], ['家人照片', 'small.png']]) { // The same picture in both would make both of them private.
      const drawn = fs.readFileSync(path.join(folder, file)).toString('base64');
      assert.equal(await ask(`training/${encodeURIComponent(name)}/create`, {}), 200); assert.equal(await ask(`training/${encodeURIComponent(name)}/picture`, {file: 'a.png', data: drawn}), 200); }
    await make('一隻狐狸');
    await open(); assert.match(await p.run(note), /^還沒有備份。選一個位置就會開始/); assert.equal(await p.run(`document.querySelector('#backupNow').disabled`), true); assert.deepEqual([await p.run(how), await p.run(folded)], ['還沒設定', ['選好位置就會做 · 6 項', '還沒有密碼', '還沒有備份過']], 'what is folded away says how it is'); await tidy('no backup yet'); await look('none');
    await p.pick('#backupPlace', 'own'); await p.type('#backupFolder', there); await p.key('Enter', 13);
    await p.until(`/^還沒有備份過。每天 04:00 會自動做/.test(${note})`, 'the place is kept'); assert.equal(await p.run(`document.querySelector('#settingsDialog').open`), true, 'Enter does not close the window');
    assert.match(await p.run(note), /還沒有密碼，所以沒有備份歷史紀錄、參考圖、草稿和對話、畫好的圖。.*設好密碼.*其他的照常備份。/);
    // One of them is private. Without a password it stays here, as do the history and the pictures, and the page says so.
    await p.click('#backupPrivate summary'); await p.run(`${box('家人照片')}.click()`); await p.until(`${box('家人照片')}.checked&&/還沒有密碼。設好之後/.test(${text('#backupSecret')})&&/1 份私人的畫風或訓練/.test(${note})`, 'the page has heard of it'); // Until then the text grows, and the button moves away from the click.
    await p.click('#backupNow'); await p.until(`/^上次備份：20.*多了 \\d+ 個檔案/.test(${note})&&${idle}`, 'the first backup', PATIENT); assert.match(await p.run(note), /還沒有密碼，所以沒有備份歷史紀錄、參考圖、草稿和對話、畫好的圖、1 份私人的畫風或訓練。/);
    assert.match(files(), /水彩 2/); assert.doesNotMatch(files(), /家人|歷史紀錄|圖片|NoctQ_|私人/); assert.match([await p.run(how), ...await p.run(folded)].join('|'), /^上次 20\S+ \S+\|每天 04:00 · 6 項\|還沒有密碼 · 1 份私人\|最近一次 20/); assert.deepEqual(await p.run(warned), [false, false, false]); await look('no-password');
    await p.click('#backupMake'); const made = await p.run(`document.querySelector('#backupPassword').value`); assert.match(made, /^([0-9a-z]{4}-){5}[0-9a-z]{4}$/);
    await tidy('a password'); await look('private');
    await p.click('#backupKeep'); await p.until(`/^密碼已經存在這台電腦/.test(${text('#backupSecret')})`); assert.equal(await p.run(`document.querySelector('#backupPassword').value`), '', 'it is not shown again');
    assert.equal(await p.run(`fetch('/api/backup?all=1').then(r=>r.text()).then(x=>x.includes(${JSON.stringify(made)}))`), false);
    await p.click('#backupNow'); for (let n = 0; n < PATIENT / 50 && !/私人.*\.zip/.test(files()); n++) await sleep(50);
    await p.until(`${idle}&&/^上次備份/.test(${note})&&!/沒有密碼/.test(${note})`, 'the private ones are there too', PATIENT);
    assert.match(files(), /私人.[0-9a-f]{32}\.zip/); assert.doesNotMatch(files(), /家人|歷史紀錄|圖片|NoctQ_/);
    // Windows does not give the password back, as after a new installation. The page says so, once beside the picture and in the settings, and the same password goes on.
    const kept = path.join(folder, 'main', 'data', 'backup', 'password.bin'), was = fs.readFileSync(kept); fs.writeFileSync(kept, 'of another account');
    await p.key('Escape', 27);
    // The page asks by itself now and then. An answer from before, that comes late, does not hide what is known since.
    await p.run(`(()=>{const real=window.fetch;window.fetch=async(u,...r)=>{if(!String(u).endsWith('/api/backup'))return real(u,...r);window.fetch=real;const old=await real(u,...r),said={...await old.json(),lost:false};await new Promise(go=>window.lateBackup=go);return Response.json(said);};window.first=backups.watch();})()`);
    await p.until(`!!window.lateBackup`); await p.run('backups.watch()'); await p.run('(lateBackup(),first)'); assert.match(await p.run(text('#noticeText')), /備份密碼讀不出來了.*再輸入一次/);
    assert.deepEqual(await p.run(warned), [true, true, true], 'seen from outside, layer by layer'); assert.match(await p.run(`document.querySelector('#settingsOpen').title`), /^設定\n.*備份：密碼讀不出來了$/s); assert.equal(await p.run(`document.querySelector('#settingsOpen').classList.contains('warned')`), true); await p.click('#noticeAction'); assert.equal(await p.run(shown('#backupBox')), true, 'the button leads to the backups');
    await p.until(`/^這台電腦存的密碼讀不出來了/.test(${text('#backupSecret')})`); assert.match(await p.run(note), /這台電腦存的密碼讀不出來了，所以沒有備份歷史紀錄、參考圖、草稿和對話.*再輸入一次，就會一起備份。/);
    assert.equal(await p.run(`document.querySelector('#backupSecret').className`), 'error'); await tidy('a password that is lost'); await look('lost');
    await p.type('#backupPassword', made); await p.click('#backupKeep'); await p.until(`/^密碼已經存在這台電腦/.test(${text('#backupSecret')})&&${idle}`, 'the password is known again', PATIENT); assert.notDeepEqual(fs.readFileSync(kept), was); await p.until(`!(${warned}).includes(true)`, 'and it is quiet again');
    // The names are those of the menu. A folder cannot have every one of them.
    await p.run(`saveLook({name:'夜/雨: 誰?',text:'下雨的夜景'})`); await p.key('Escape', 27); await open(); await p.until(`document.querySelectorAll('#backupNames input').length===3`); assert.match(await p.run(`document.querySelector('#backupNames').textContent`), /夜\/雨: 誰\?畫風 · 資料夾「夜雨 誰」/);
    // What goes along, and when.
    await p.click('#backupMore summary'); assert.match(await p.run(`document.querySelector('#backupItems').textContent`), /訓練資料2 個 · \d+ KB.*畫好的圖1 個/);
    await p.run(`${box('畫好的圖')}.click()`); await p.until(`fetch('/api/backup?all=1').then(r=>r.json()).then(x=>!x.items.find(i=>i.id==='pictures').on)`); await p.pick('#backupAt', '05:30'); await p.until(`fetch('/api/backup').then(r=>r.json()).then(x=>x.at==='05:30')`);
    await p.click('#backupPrivate summary'); await tidy('the items'); await look('items'); await p.click('#backupMore summary');
    // Both trainings are deleted here. One click brings them back, under their names.
    for (const name of ['水彩', '家人照片']) assert.equal(await ask(`training/${encodeURIComponent(name)}/forget`, {}), 200);
    await p.click('#backupBack summary'); await p.until(`document.querySelectorAll('#backupPick input').length>4&&${idle}`); assert.match(await p.run(`document.querySelector('#backupPick').textContent`), /水彩.*歷史紀錄加密 · .*畫好的圖加密 · 1 個.*訓練「家人照片」私人/); assert.equal(await p.run(`document.querySelector('#backupOpenRow').hidden`), false); await tidy('the way back'); await p.run(`document.querySelector('#backupPick').scrollIntoView()`); await look('restore');
    await p.click('#backupRestore'); await p.until(`/補回了訓練 2 個。/.test(${text('#backupDone')})`, 'both are back', PATIENT);
    assert.equal(await p.run(`fetch('/api/training').then(r=>r.json()).then(x=>x.styles.map(s=>s.name).sort().join())`), ['家人照片', '水彩'].sort().join());
    await look('restored'); await p.size(390, 844); for (const id of ['#backupMore', '#backupPrivate']) await p.run(`document.querySelector('${id}').open=true`); await tidy('backups on a phone'); await p.run(`document.querySelector('#backupBox').scrollIntoView()`); await look('phone'); await p.run(`document.querySelector('#backupPrivate').scrollIntoView()`); await look('phone-more');
    for (const id of ['#backupMore', '#backupPrivate', '#backupBack']) await p.run(`document.querySelector('${id}').open=false`);
    await p.run(`document.querySelector('#settingsDialog').scrollTop=0`); await look('phone-short'); await p.size(1400, 900); await look('done');
    // One that is marked after it was stored lies there without a password. The page names the file, and leaves it where it is.
    // So does everything that an older version put there.
    const reopen = async () => { await p.key('Escape', 27); await open(); };
    for (const [kind, name] of [['圖片', 'NoctQ_Wide_1.png'], ['圖片', 'NoctQ_Wide_2.png'], ['歷史紀錄', '2026-01-01 040000.zip']]) { fs.mkdirSync(path.join(there, kind), {recursive: true}); fs.writeFileSync(path.join(there, kind, name), 'x'); }
    await reopen(); await p.until(`!document.querySelector('#backupExposed').hidden`, 'it is told in red'); const bare = await p.run(text('#backupExposed')); assert.match(bare, /^備份的資料夾裡有 3 個私人的檔案沒有加密：\s「歷史紀錄」資料夾裡的 1 個檔案\s「圖片」資料夾裡的 2 個檔案\s.*舊版放的.*自己到那個資料夾刪除/); assert.equal(await p.run(`document.querySelector('#backupExposed').className`), 'error');
    await tidy('files of an older version'); await look('older'); await p.size(390, 844); await tidy('and on a phone'); await look('older-phone'); await p.size(1400, 900);
    for (const kind of ['圖片', '歷史紀錄']) { assert.notEqual(fs.readdirSync(path.join(there, kind)).length, 0); fs.rmSync(path.join(there, kind), {recursive: true}); }
    await reopen(); await p.until(`document.querySelector('#backupExposed').hidden`, 'they are gone');
    const before = files(), told = text('#backupExposed'); assert.equal(await p.run(`document.querySelector('#backupExposed').hidden`), true);
    await p.run(`${box('水彩')}.click()`); await p.until(`/^備份的資料夾裡有 1 個私人的檔案沒有加密.*訓練.水彩 20.*自己到那個資料夾刪除/s.test(${told})`, 'it is told at once'); await tidy('a file without a password'); await look('exposed');
    assert.equal(files(), before); await p.run(`${box('水彩')}.click()`); await p.until(`document.querySelector('#backupExposed').hidden`); await p.key('Escape', 27);
    // Backups that stop working are told once, beside the picture.
    await p.run(`(()=>{const real=window.fetch;window.fetch=(u,...r)=>u==='/api/backup'?real(u,...r).then(x=>x.json()).then(x=>Response.json({...x,warning:{id:'x',text:'已經 4 天沒有備份。'}})):real(u,...r);return backups.watch()})()`);
    assert.equal(await p.run(text('#noticeText')), '已經 4 天沒有備份。'); await tidy('a warning'); await look('warning');
    assert.equal(await p.run(how), '很久沒有備份'); await p.click('#noticeAction'); await p.until(shown('#backupBox')); await p.key('Escape', 27);
    await p.run('backups.watch()'); assert.equal(await p.run(`document.querySelector('#notice').hidden`), true, 'not a second time');
  },
  async trained() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `training-${name}.png`)); } };
    const go = text('#trainGo'), words = n => `document.querySelectorAll('.train-card textarea')[${n}]`, loras = path.join(folder, 'main', 'comfy', 'output', 'loras');
    const open = async () => { await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(`document.querySelector('#trainDialog').open`); };
    const change = (element, value) => p.run(`(()=>{const e=${element};e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change'));})()`);
    // The list of the window comes late. By then somebody has made a style and works on it.
    await p.run(`(()=>{const real=window.fetch;let late=true;window.fetch=async(...of)=>{const r=await real(...of);if(late&&of[0]==='/api/training'){late=false;await new Promise(done=>setTimeout(done,2500));window.came=true;}return r;};})()`);
    await open(); await p.until(shown('#trainName')); await p.type('#trainName', '厚塗人物'); await p.click('text=建立'); await p.until(`${go}==='加入圖片'`);
    await p.file('#trainFile', [path.join(folder, 'base.png'), path.join(folder, 'small.png')]); await p.until('window.came'); await sleep(200);
    await p.until(`document.querySelectorAll('.train-card').length===2`, 'the pictures stay', 5000);
    // From the words straight to the switch. The words are stored while the button of the mouse is still down, and nothing may move away under it.
    await p.type('.train-card textarea', '我寫的描述'); const at = await p.run(`(()=>{const e=document.querySelector('#trainCut');e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
    await p.press(...at, 400); await p.until(`!document.querySelector('#trainCut').checked`, 'the click counts', 3000);
    await change(words(1), '第二張的描述'); await p.until(`/^開始訓練/.test(${go})`, 'nothing is missing');
    // Beside the button stands which models the training still needs. It only tells: the button works all the time, and it stays where it is.
    const needs = text('#trainNeeds summary'), list = `document.querySelector('#trainNeeds')`, rows = `[...${list}.querySelectorAll('li')].map(li=>li.dataset.verdict+' '+li.lastChild.firstChild.textContent)`;
    const model = (place, name) => {
      const head = JSON.stringify({w: {dtype: 'U8', shape: [4], data_offsets: [0, 4]}}), size = Buffer.alloc(8), at = path.join(folder, 'main', 'comfy', 'models', place); size.writeUInt32LE(head.length);
      fs.mkdirSync(at, {recursive: true}); fs.writeFileSync(path.join(at, name), Buffer.concat([size, Buffer.from(head + 'xxxx')]));
    };
    await p.until(`${needs}==='✗ 還缺 4 項：ComfyUI、生圖模型、文字模型、VAE。補好會自己變綠'&&${list}.checkVisibility()`, 'none of them is there'); assert.equal(await p.run(`${list}.open`), false, 'the pictures keep their room'); await look('needs-closed');
    await p.run(`(()=>{window.off=0;window.spots=new Set();window.eye=setInterval(()=>{const b=document.querySelector('#trainGo'),r=b.getBoundingClientRect();off+=b.disabled||!b.checkVisibility();spots.add([innerWidth,r.right,r.bottom].map(Math.round).join());},20);
      window.usual=window.setTimeout;window.setTimeout=(f,ms,...more)=>usual(f,ms===8000?300:ms,...more);})()`); // It looks every eight seconds, which is long for a test.
    await p.click('#trainNeeds summary'); await p.until(`${list}.querySelector('li small').checkVisibility()`); await tidy('what the training needs'); await weights('what the training needs'); await look('needs');
    assert.deepEqual(await p.run(`(s=>[s.color===getComputedStyle(document.querySelector('#trainPictures .text-action')).color,s.textDecorationLine])(getComputedStyle(document.querySelector('#trainNeeds a')))`), [true, 'underline'], 'the link looks like all the words to press');
    await p.size(390, 844); await tidy('what the training needs, on a phone'); await look('needs-phone'); await p.click('#trainNeeds summary'); await sleep(80); await p.click('#trainNeeds summary'); await sleep(80); await p.size(1366, 768);
    fs.writeFileSync(path.join(folder, 'main', 'comfy', 'main.py'), ''); model('diffusion_models', 'NoctQ_V4_int8_convrot.safetensors'); model('text_encoders', 'qwen3vl_8b_int8_convrot.safetensors');
    await p.until(`${needs}==='✗ 還缺 1 項：VAE。補好會自己變綠'`, 'the others are found by themselves');
    assert.deepEqual(await p.run(rows), ['no VAE：qwen_image_2.1_vae_bf16.safetensors', 'yes ComfyUI', 'yes 生圖模型：NoctQ_V4_int8_convrot.safetensors', 'yes 文字模型：qwen3vl_8b_int8_convrot.safetensors'], 'what is missing comes first');
    assert.match(await p.run(`${list}.querySelector('small').textContent`), /^找不到這個檔案。請放進 .+[\\/]vae 下載頁 ↗$/); assert.equal(await p.run(`${list}.querySelector('a').href`), 'https://huggingface.co/Comfy-Org/Qwen-Image-2.1');
    assert.equal(await p.run(`${list}.open`), true, 'it stays as the person left it'); await look('needs-one');
    model('vae', 'qwen_image_2.1_vae_bf16.safetensors'); await p.until(`${needs}==='✓ 需要的模型都準備好了'&&${list}.dataset.verdict==='yes'`, 'it turns green by itself'); await tidy('all of it is there'); await look('needs-green');
    await p.size(390, 844); await tidy('all of it is there, on a phone'); await look('needs-green-phone'); await p.size(1366, 768); await p.click('#trainNeeds summary');
    assert.deepEqual(await p.run(`(clearInterval(eye),window.setTimeout=usual,[off,[...spots].filter(s=>s.startsWith('1366')).length,[...spots].filter(s=>s.startsWith('390')).length])`), [0, 1, 1], 'the button is always there, in one place');
    await p.click('.train-card:nth-child(1) .train-menu summary'); await sleep(150);
    await p.click(`.train-card:nth-child(1) .train-menu .deed:nth-of-type(${1 + await p.run(`[...document.querySelectorAll('.train-card:nth-child(1) .train-menu .deed')].findIndex(b=>b.querySelector('span').textContent==='留作考題')`)})`);
    await p.until(`/1 張留作考題/.test(${text('#trainCount')})`); await p.click('#trainParts [value=learn]'); await p.until(shown('#trainSteps'), 'how it trains has a side of its own');
    await change(`document.querySelector('#trainSteps')`, '700'); await change(`document.querySelector('#trainAsks')`, '一隻貓\n\n一位老人');
    const settings = `fetch('/api/training/'+encodeURIComponent('厚塗人物')).then(r=>r.json()).then(x=>[x.settings['步數'],x.settings['試畫'].join()].join('|'))`;
    for (let n = 0; n < 50 && await p.run(settings) !== '700|一隻貓,一位老人'; n++) await sleep(100);
    fs.mkdirSync(loras, {recursive: true});
    for (const steps of [350, 700]) fs.writeFileSync(path.join(loras, `厚塗人物-v1-${steps}.safetensors`), '');
    await control({loras: ['厚塗人物-v1-350.safetensors', '厚塗人物-v1-700.safetensors']});
    await shut(); await open();
    await p.until(`${go}==='試畫比較'`, 'the results are found'); await look('waiting');
    await p.click('#trainGo');
    await p.until(shown('#trainStop'), 'the run can be stopped'); assert.equal(await p.run(shown('#trainNeeds')), false, 'it has begun, so nobody asks any more'); await tidy('while it draws'); await look('drawing');
    await p.until(`/^重新訓練/.test(${go})&&!document.querySelector('#trainGo').hidden`, 'every scene is drawn', 60000); await p.until(shown('#trainNeeds'), 'and for the next training');
    await p.until(`document.querySelectorAll('#trainScenes img').length===4&&[...document.querySelectorAll('#trainScenes img')].every(i=>i.naturalWidth>0)`, 'the picture that was kept back stands beside its scene');
    assert.equal(await p.run(text('#trainUse')), '用 700 步這份');
    await tidy('the results'); await look('results');
    await p.click('#trainScenes button'); await p.until(`document.querySelector('#trialDialog').open&&${shown('#trialPhoto')}&&document.querySelector('#trialPhoto').naturalWidth>0&&document.querySelector('#trialOwn').naturalWidth>0`, 'both of them in the whole window');
    await tidy('a result in large'); await look('large'); await p.key('Escape', 27); await p.until(`!document.querySelector('#trialDialog').open`);
    const drawn = `document.querySelector('#trainScenes .drawn').src`, before = await p.run(drawn);
    await p.click('text=350 步'); await p.until(`${drawn}!==${JSON.stringify(before)}`, 'another result shows its own pictures');
    // A result that is taken into use is copied to the folder that the settings name.
    const copies = path.join(folder, 'copies'), backedUp = text('#backupNote'), ownPlace = async () => { await p.until(`document.querySelectorAll('#backupPlace option').length>1`); await p.pick('#backupPlace', 'own'); };
    await p.run(`openSettings('backupBox')`); await ownPlace();
    await p.type('#backupFolder', 'copies'); await p.run(`document.querySelector('#backupFolder').blur()`); await p.until(`/完整路徑/.test(${backedUp})`, 'a folder needs its whole path');
    assert.match(p.problems.splice(0).join(), /^[^,]*400[^,]*api\/backup[^,]*$/, 'and the browser logs that answer alone');
    await ownPlace(); await p.type('#backupFolder', copies); await p.run(`document.querySelector('#backupFolder').blur()`); await p.until(`/^還沒有備份過。每天 04:00/.test(${backedUp})`, 'the folder is kept');
    await p.run(`document.querySelector('#settingsDialog').close()`);
    await p.click('#trainUse');
    await p.until(`!document.querySelector('#trainDialog').open&&artNow()?.lora==='厚塗人物-v1-350.safetensors'`, 'the result is the chosen look');
    await p.until(`fetch('/api/backup').then(r=>r.json()).then(x=>x.last?.file==='厚塗人物-v1-350.zip'&&!x.waiting)`, 'its copy is there');
    assert.deepEqual(fs.readdirSync(copies), ['厚塗人物-v1-350.zip']);
    await p.run(`document.querySelector('#exampleMenu')&&(document.querySelector('#exampleMenu').open=true);document.querySelector('#settingsOpen').click()`); await group('backupBox'); await p.until(`/^最近選用的畫風：厚塗人物-v1-350.zip，20/.test(${text('#backupStyles')})`);
    await tidy('settings with a backup folder'); await look('settings'); await p.size(390, 844); await tidy('settings on a phone'); await look('settings-phone'); await p.size(1400, 900); await p.key('Escape', 27);
    assert.equal(await p.run(`artNow().soft`), true, 'drawn like the pictures that were compared');
    // While ComfyUI still starts, the menu shows the file of the look, and the others as soon as there is an answer.
    const offers = `[...document.querySelector('#artLora').options].map(o=>o.textContent).join()`;
    await p.run(`(()=>{const real=window.fetch;let left=1;window.fetch=(u,...r)=>/trained-styles/.test(u)&&left-->0?Promise.resolve(new Response('{}',{status:503})):real(u,...r);trainedFiles=[];trainedRead=false;})()`);
    await p.click('#artMenu summary'); await p.until(`${offers}==='第 1 版 · 350 步,不使用'`);
    await p.until(`${offers}==='第 1 版 · 350 步,第 1 版 · 700 步,不使用'`, 'the open menu asks again'); await p.key('Escape', 27);
    await p.until(`!!ownNamed('厚塗人物').cover`, 'its preview is one of the scenes');
    await make('一隻狐狸');
    assert.deepEqual(await p.run(`[data.jobs[0].options.style.lora,data.jobs[0].options.style.name]`), ['厚塗人物-v1-350.safetensors', '厚塗人物']);
    // The workflow of the picture says which files it was drawn with.
    await p.run(`workflowInspector.show(data.jobs[0])`); await p.until(shown('#graphFields'), 'the workflow with a trained style can be read');
    assert.match(await p.run(text('#graphFields')), /畫風 LoRA厚塗人物-v1-350\.safetensors · 強度 1加速 LoRA沒有使用/); await tidy('a workflow with a trained style'); await look('workflow');
    await p.key('Escape', 27);
    await p.size(390, 844); await p.run('studio.make(true)'); await open(); await p.until(shown('#trainUse')); await tidy('training on a phone'); await look('phone');
    // A copy of all of it, then the pictures are deleted, and the copy brings them back.
    await p.click('#trainKeep summary'); await tidy('keep and delete on a phone'); await look('keep-phone');
    await p.size(1400, 900); await tidy('keep and delete'); await look('keep');
    const copy = path.join(folder, '備份.zip'), alone = path.join(folder, '別人的.safetensors'), head = JSON.stringify({__metadata__: {noctq_name: '水墨', noctq_look: 'NQI，水墨插畫'}});
    await p.click('#trainExport'); await p.until(`document.querySelectorAll('#packLoras .pack-row').length===2`);
    assert.deepEqual(await p.run(`[[...document.querySelectorAll('#packLoras input')].map(x=>x.checked),document.querySelector('#packTraining').checked]`), [[true, false], true], 'the look with its file, and the pictures it learned from');
    fs.writeFileSync(copy, await exported(() => look('export')));
    await p.click('#trainKeep summary'); await p.click('#trainForget'); assert.match(await p.run(text('#trainForget')), /^再按一次/); assert.equal(await p.run(`document.querySelectorAll('.train-card').length`), 2, 'one click deletes nothing');
    await p.click('#trainForget'); await p.until(shown('#trainImport'), 'nothing is left'); await tidy('bring a backup back'); await look('import');
    await upload('#trainImport', copy);
    await p.until(`document.querySelectorAll('.train-card').length===2&&/^重新訓練/.test(${go})&&${words(0)}.value==='我寫的描述'`, 'the pictures, the words and the scenes are back');
    assert.equal(await p.run(`document.querySelector('#trainChoice').value`), '厚塗人物');
    // Another result of the same training is offered with the look, and taking it adds it there.
    await p.click('text=700 步'); await p.click('#trainUse'); await p.until(`artNow()?.lora==='厚塗人物-v1-700.safetensors'`);
    assert.deepEqual(await p.run(`[ownLooks.filter(x=>x.name.startsWith('厚塗人物')).length,ownLooks.find(x=>x.name==='厚塗人物').loras.map(x=>x.file).join()]`), [1, '厚塗人物-v1-350.safetensors,厚塗人物-v1-700.safetensors']);
    await p.click('#artMenu summary'); await p.until(shown('#artLora')); assert.deepEqual(await p.run(`[...document.querySelector('#artLora').options].map(o=>o.textContent)`), ['第 1 版 · 350 步', '第 1 版 · 700 步', '不使用']);
    await tidy('the menu with a look of a training'); await look('list');
    await p.size(390, 844); await tidy('that menu on a phone'); await look('list-phone'); await p.size(1400, 900); await p.click('#artLora');
    // Pointing at a file shows what it draws, before it is chosen.
    const spot = await p.run(`(()=>{const r=document.querySelector('#artLora option').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
    await p.send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: spot[0], y: spot[1]});
    await p.until(`document.querySelectorAll('#tipBubble img').length===2&&[...document.querySelectorAll('#tipBubble img')].every(i=>i.naturalWidth>0)`, 'the first two scenes of that result');
    assert.equal(await p.run(`artNow().lora`), '厚塗人物-v1-700.safetensors', 'nothing is chosen by that'); await look('hover');
    assert.equal(await p.run(`(()=>{const b=document.querySelector('#tipBubble').getBoundingClientRect();return [...document.querySelector('#artLora').options].some(o=>{const r=o.getBoundingClientRect();return r.left<b.right&&b.left<r.right&&r.top<b.bottom&&b.top<r.bottom})})()`), false, 'the choices stay in view');
    await p.send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: 5, y: 5}); await p.until(`!document.querySelector('#tipBubble')`, 'it leaves with the mouse');
    await tidy('the results of a training in the menu'); await p.key('Escape', 27);
    assert.deepEqual(await p.run(`[document.querySelector('#artLora').matches(':open'),document.querySelector('#artMenu').open]`), [false, true], 'Escape closes the list and leaves the menu');
    await p.key('Escape', 27); assert.equal(await p.run(`document.querySelector('#artMenu').open`), false);
    // A result alone is a look at once.
    await open(); await p.until(`document.querySelector('#trainChoice').value==='厚塗人物'&&${shown('#trainUse')}`, 'the list is read');
    const size = Buffer.alloc(8); size.writeUInt32LE(Buffer.byteLength(head)); fs.writeFileSync(alone, Buffer.concat([size, Buffer.from(head)]));
    await p.run(`(()=>{const c=document.querySelector('#trainChoice');c.value='';c.dispatchEvent(new Event('change'));})()`);
    await upload('#trainImport', path.join(folder, 'base.png')); await p.until(`/這不是 LoRA/.test(${text('#importNote')})`, 'another file is refused in words');
    assert.match(p.problems.splice(0).join(), /^[^,]*400[^,]*style-import[^,]*$/, 'and the browser logs nothing else');
    await p.file('#importFile', [alone]);
    await p.until(`!document.querySelector('#trainDialog').open&&artNow()?.lora==='別人的.safetensors'&&artNow().name==='水墨'&&artNow().text==='NQI，水墨插畫'`, 'a style file is chosen right away');
  },
  // Each description is made of several drafts, and nothing is left to press. The answers during the writing are made up here, the files are those that a run leaves behind.
  async several() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `several-${name}.png`)); } };
    const note = text('#trainNote'), field = `document.querySelector('#trainDrafts')`, change = value => p.run(`(()=>{const e=${field};e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change'));})()`);
    // The same on two phones: everything that is new here can be read, reached with a finger and seen in full. press: what a finger has to hit. read: words. Its picture is taken on the first one.
    const phone = async (name, part, press, read, first = async () => {}, last = async () => {}) => {
      await p.touch(true);
      for (const [w, h] of [[390, 844], [360, 740]]) {
        await p.size(w, h); if (part) await p.click(`#trainParts [value=${part}]`); await first();
        const bad = await p.run(`(()=>{const out=[];if(document.documentElement.scrollWidth>innerWidth)out.push('the page scrolls sideways');
          for(const [css,press] of ${JSON.stringify([...press.map(x => [x, 1]), ...read.map(x => [x, 0])])}){
            const there=[...document.querySelectorAll(css)].filter(e=>e.checkVisibility());if(!there.length)out.push(css+' is not there');
            for(const e of there){
              e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,size=parseFloat(getComputedStyle(e).fontSize),foot=document.querySelector('dialog[open] .train-foot')?.getBoundingClientRect().top??innerHeight;
              if(r.left<0||r.right>innerWidth||r.top<0)out.push(css+' is cut off');if(r.height<foot&&r.bottom>foot&&!e.closest('#picDialog,.train-foot'))out.push(css+' is behind the bar');
              if(!e.matches('.tip')&&size<(e.matches('input:not([type=checkbox]),textarea')?16:14))out.push(css+' has letters of '+size);
              if(press)for(const [dx,dy] of [[0,0],[0,-19],[0,19],[-19,0],[19,0]])if(!e.disabled&&!document.elementFromPoint(x+dx,y+dy)?.closest(css)){out.push(css+' is missed by a finger at '+[dx,dy]+' of '+[r.width,r.height]);break;}
            }}
          return out;})()`);
        assert.deepEqual(bad, [], `${name} at ${w}`); await tidy(`${name} at ${w}`); if (press.length || read.length) await p.run(`document.querySelector(${JSON.stringify(press[0] ?? read[0])}).scrollIntoView({block:'center'})`); if (w === 390) await look(name + '-phone'); await last();
      }
      await p.touch(false); await p.size(1366, 768);
    };
    const tipped = async (css, words) => { await p.run(`document.querySelector('${css}').scrollIntoView({block:'center'})`); await p.click(css); await p.until(`${text('#tipBubble')}.includes(${JSON.stringify(words)})`, 'a tap tells: ' + words); const at = await p.run(`(r=>[r.left>=0,r.right<=innerWidth,r.top>=0,r.bottom<=innerHeight,parseFloat(getComputedStyle(document.querySelector('#tipBubble')).fontSize)>=14])(document.querySelector('#tipBubble').getBoundingClientRect())`); assert.deepEqual(at, [true, true, true, true, true], words); };
    const untip = () => p.key('Escape', 27), open = async () => { await p.click('#artMenu summary'); await p.click('#trainOpen'); }, again = async () => { await p.click('#trainClose'); await open(); };
    await open(); await p.until(shown('#trainName')); await p.type('#trainName', '合成'); await p.click('text=建立'); await p.until(`${text('#trainGo')}==='加入圖片'`);
    // Several drafts are put right on the way, so the switch for that is not there. With one it is.
    assert.deepEqual(await p.run(`[${field}.value,${shown('#trainFix')},document.querySelector('#trainPointsRow').hidden,${shown('#trainDraftsNote')}]`), ['3', false, false, false]);
    await p.file('#trainFile', ['base.png', 'small.png', 'photo.png'].map(f => path.join(folder, f))); await p.until(`/把空白的描述一次寫完，再把每張的 3 份合成一份。/.test(${note})`, 'it says what one press will do');
    await tidy('several drafts'); await weights('several drafts'); await look('settings');
    await phone('settings', 'words', ['#trainDrafts', '#trainDraftsRow .tip'], ['#trainDraftsRow label']);
    await phone('settings-tip', 'words', [], [], () => tipped('#trainDraftsRow .tip', '每一份都留著'), untip);
    await change('1'); await p.until(`${shown('#trainFix')}&&/，再自動修正。/.test(${note})`, 'one draft is corrected as before');
    await change('12'); await p.until(`!${shown('#trainFix')}&&/每張的 12 份/.test(${note})`, 'as many as the person wants'); await change('3'); await p.until(`/每張的 3 份/.test(${note})`);
    await p.pick('#trainChecker', 'builtin'); await p.until(shown('#trainDraftsNote'), 'this model was not measured'); await tidy('a model that was not measured'); await phone('not-measured', 'words', ['#trainDrafts'], ['#trainDraftsNote']); await p.pick('#trainChecker', 'ollama:mine-qwen4:32k'); await p.until(`!${shown('#trainDraftsNote')}`);
    await p.run(`document.querySelector('#trainHarness').open=true`); await p.click('#trainPlain'); await p.until(`${field}.disabled&&!/合成/.test(${note})`, 'the plain answer is asked for once'); assert.match(await p.run(text('#trainDraftsNote')), /只寫一份/); await phone('plain', 'words', [], ['#trainDraftsNote']); await p.click('#trainPlain'); await p.until(`!${field}.disabled`);
    // The new questions can be read like the others, and one of them is always asked.
    const steps = `[...document.querySelectorAll('#trainAsked .train-step')].filter(s=>/矛盾|合成一份|補回/.test(s.querySelector('label').textContent))`;
    assert.deepEqual(await p.run(`${steps}.map(s=>s.querySelector('input').disabled)`), [false, true, false]); assert.ok(await p.run(`${steps}.every(s=>s.querySelector('pre').textContent.length>60)`));
    await p.run(`${steps}[1].querySelector('details').open=true;${steps}[1].scrollIntoView({block:'start'})`); await tidy('what it is told'); await look('told');
    await p.run(`${steps}.forEach(s=>s.classList.add('new-step'))`); await phone('told', 'words', ['.new-step label', '.new-step summary'], ['.new-step label', '.new-step small', '.new-step pre']); await p.run(`document.querySelector('#trainHarness').open=false`);
    // The page tells which draft is written, and when they become one.
    await p.run(`(()=>{const real=window.fetch;window.fetch=async(u,...r)=>{
      if(decodeURIComponent(u).endsWith('/合成/run')){window.run=window.next;u=u.slice(0,-4);r=[];}
      const a=await real(u,...r);if(!window.run||!decodeURIComponent(u).endsWith('/api/training/合成')||!a.ok)return a;
      return Response.json({...await a.json(),run:{going:true,failed:false,stopping:false,curve:[],...window.run,elapsed:Date.now()/1000-window.run.began,...(window.run.since?{spent:Date.now()/1000-window.run.since}:{}),...(window.run.doing?{doing:window.run.doing.map(d=>({...d,spent:Date.now()/1000-d.since}))}:{})}});};})()`);
    const now = Date.now() / 1000, writing = {step: 'describe', whole: true, phase: null, done: 1, total: 3, left: null, after: 0, began: now - 200, file: 'small.png', since: now - 185, usual: null, text: '正在替 small.png 寫描述，第 2 / 3 份'};
    const go = run => p.run(`window.run=${JSON.stringify(run)}`), chip = text('.doing .train-doing'), clock = text('#trainClock');
    await p.run(`window.next=${JSON.stringify(writing)}`); await p.click('#trainGo');
    await p.until(`/^第 2 . 3 份 · 3 分/.test(document.querySelector('.doing .train-doing')?.textContent)&&/第 2 . 3 份，做完 1 . 3$/.test(${note})`, 'the second draft'); assert.doesNotMatch(await p.run(clock), /這張比較久/, 'three drafts take longer than one');
    await tidy('the second draft'); await look('writing'); await phone('writing', 'pics', [], ['.doing .train-doing>span', '#trainNote', '#trainClock'], async () => {
      assert.deepEqual(await p.run(`(()=>{const c=document.querySelector('.doing .train-doing').getBoundingClientRect(),s=document.querySelector('.doing .train-shot').getBoundingClientRect();return [[...document.querySelectorAll('.doing .train-menu summary,.doing>.icon')].filter(e=>{const r=e.getBoundingClientRect();return r.left<c.right&&r.right>c.left&&r.top<c.bottom&&r.bottom>c.top}).length,c.right<=s.right&&c.bottom<=s.bottom+1]})()`), [0, true], 'the step hides no button and stays on its picture');
    });
    await p.click('.doing .train-pair'); await p.until(`/^正在寫描述，第 2 . 3 份 · 3 分/.test(${text('#picBusy')})`, 'the large view says the same');
    await go({...writing, usual: 240, left: 500, text: '正在合成 small.png 的描述'}); await p.until(`/^正在合成 · 3 分/.test(${text('#picBusy')})`, 'and then they become one'); await tidy('they become one'); await look('merging-large'); await phone('merging-large', '', [], ['#picBusy']);
    await p.key('Escape', 27); await p.until(`!document.querySelector('#picDialog').open&&!document.querySelector('#picPhoto').hasAttribute('src')`); assert.match(await p.run(chip), /^合成 · 3 分/);
    // A fast engine has several of them in work at the same time, and every card tells of its own.
    const both = `[...document.querySelectorAll('.train-card.doing')].map(c=>c.querySelector('.train-pair img').alt+' '+c.querySelector('.train-doing').textContent).sort().join(' + ')`;
    await go({...writing, usual: 240, left: 500, text: '正在同時處理 2 張圖', doing: [{file: 'small.png', text: '正在合成 small.png 的描述', since: now - 185, usual: 240}, {file: 'photo.png', text: '正在替 photo.png 寫描述，第 1 / 3 份', since: now - 65, usual: 240}]});
    await p.until(`/^photo.png 第 1 . 3 份 · 1 分.* \\+ small.png 合成 · 3 分/.test(${both})`, 'both are marked');
    assert.match(await p.run(note), /正在同時處理 2 張圖，做完 1 . 3$/); assert.match(await p.run(clock), /^最久的一張 3 分.*全部還要約 \d+ 分/); await tidy('two at once'); await look('two-at-once'); await phone('two-at-once', 'pics', [], ['.doing .train-doing>span', '#trainNote', '#trainClock']);
    await p.run(`[...document.querySelectorAll('.train-card.doing')].find(c=>c.querySelector('.train-pair img').alt==='photo.png').querySelector('.train-pair').click()`);
    await p.until(`/^正在寫描述，第 1 . 3 份 · 1 分/.test(${text('#picBusy')})&&document.querySelector('#picDeeds').hidden`, 'the large view tells of the picture that it shows'); assert.equal(await p.run(`document.querySelectorAll('.pic-thumb[data-state=doing]').length`), 2);
    await p.key('Escape', 27); await p.until(`!document.querySelector('#picDialog').open&&!document.querySelector('#picPhoto').hasAttribute('src')`);
    // The end of it. One became one, one waits for that, and one was corrected instead. An old doubt about the last one is no reason to hide the others.
    const home = path.join(folder, 'main', 'data', 'style-training', '合成'), put = (name, what) => { fs.mkdirSync(path.dirname(path.join(home, name)), {recursive: true}); fs.writeFileSync(path.join(home, name), typeof what === 'string' ? what : JSON.stringify(what)); };
    const drafts = ['一位少年，坐著，黑色短髮。', '一位少年，坐在窗邊，短髮。', '少年，黑髮，手拿杯子。'], one = '一位少年，坐在窗邊，黑色短髮，手拿杯子。', flat = words => words.replace('。', '');
    put('base.txt', one); put('small.txt', drafts[0]); put('photo.txt', drafts[1]); put('舊版描述/base.png.json', {words: drafts}); put('初稿/small.png.json', {for: 'x', seen: null, words: drafts});
    put('合成.json', {'base.png': {words: one, of: 3, whole: true}, 'photo.png': {words: drafts[1], of: 3, whole: false}});
    put('檢查.json', {'base.png': {words: flat(one), wrong: []}, 'small.png': {words: '', wrong: [], written: drafts[0]}, 'photo.png': {words: flat(drafts[1]), wrong: [['短髮', '長髮']]}});
    const said = file => `[...document.querySelectorAll('.train-card')].find(c=>c.querySelector('img').alt==='${file}').querySelector('.train-desk .row').innerText.replace(/\\s+/g,' ').trim()`;
    await go({...writing, going: false, step: 'describe', text: '描述寫好了。每張都由幾份初稿合成一份，也對照過圖片。想看初稿，按描述下面的 ‹。'});
    await p.until(`/ 由 3 份合成$/.test(${said('base.png')})`, 'the card says where its words come from');
    assert.deepEqual([await p.run(said('base.png')), await p.run(said('small.png')), await p.run(said('photo.png'))], ['‹ 4/4 › 由 3 份合成', '等著合成 3 份', '沒有合成，改用第 1 份']);
    assert.deepEqual(await p.run(`[document.querySelector('#trainGrid').classList.contains('doubted'),[...document.querySelectorAll('.train-card')].filter(c=>c.checkVisibility()).length,[...document.querySelectorAll('.train-fixes')].some(x=>x.checkVisibility())]`), [false, 3, false], 'every picture is still there, and no list of changes');
    await tidy('one out of three'); await weights('one out of three'); await look('done');
    const row = '.train-card .train-desk>.row'; await phone('done', 'pics', [row + ' .train-turn button', row + ' .tip'], [row + ' .train-turn small', row + '>.quiet:not(:empty)']);
    await phone('not-merged-tip', 'pics', [], [], () => tipped(row + ' .tip:not([hidden])', '留下第 1 份初稿'), untip);
    // Every draft is one step back, and the last step forward is the one that is trained.
    await p.click('.train-card .train-turn button'); await p.until(`document.querySelector('.train-card textarea').value===${JSON.stringify(drafts[2])}&&!/合成/.test(${said('base.png')})`, 'the last draft'); await sleep(300); await phone('draft', 'pics', [row + ' .train-turn button'], [row + ' .train-turn small', '.train-card textarea']);
    await p.click('.train-card .train-turn button:last-child'); await p.until(`document.querySelector('.train-card textarea').value===${JSON.stringify(one)}&&/合成$/.test(${said('base.png')})`, 'and the one again');
    await p.click('.train-pair'); await p.until(`${text('#picMark')}==='由 3 份合成'`, 'the large view says it too'); await tidy('one out of three, large'); await look('done-large');
    await phone('done-large', '', ['#picTurn .train-turn button'], ['#picMark', '#picTurn small', '#picDialog textarea']); await p.key('Escape', 27); await p.until(`!document.querySelector('#picDialog').open`);
    // What is said about one picture stays with it. It is kept without a button, its card tells of it, and the page tells when the picture seems to show something else.
    const hint = '她叫小夜，手上是長笛，目光看向右邊，畫面左側的手按在笛孔上，右側的手托著笛子的尾端', closed = `!document.querySelector('#picDialog').open`, firstCard = `document.querySelector('.train-card').innerText`;
    await p.click('.train-pair'); await p.until(`${text('#picWrite')}==='重寫描述'`); await p.click('#picHint'); await p.type('#picHint', hint); await p.until(`${text('#picWrite')}==='照提示重寫'`); await tidy('something to say about a picture');
    await p.key('Escape', 27); await p.until(closed); await p.until(`/有提示/.test(${said('base.png')})`, 'its card tells of it'); assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, '每張的提示.json'), 'utf8')), {'base.png': hint}, 'nobody had to press anything');
    put('修正.json', {'base.png': {from: one, to: one, changes: [], hint, odd: ['手上是長笛'], asked: false}}); await p.until(`/提示和圖不同/.test(${firstCard})`, 'the picture seems to show something else', 12000); await look('hint-card'); await phone('hint-card', 'pics', [], [row + ' .train-small', row + '>.quiet:not(:empty)']);
    await p.click('.train-pair'); await p.until(`${text('#picWrite')}==='重寫描述'&&/^你說「手上是長笛」，模型看到的不一樣。/.test(${text('#picSaid')})`, 'the words follow it, and the person learns why to look'); assert.equal(await p.run(`document.querySelector('#picHint').value`), hint);
    await tidy('the picture seems to show something else'); await look('hint'); await phone('hint', '', ['#picWrite', '#picHint'], ['.pic-hint>span', '.pic-hint small', '#picHint', '#picSaid']);
    assert.ok(await p.run(`(e=>e.scrollHeight<=e.clientHeight+2)(document.querySelector('#picHint'))`), 'all of it can be read'); await p.click('#picHint'); await p.type('#picHint', ''); await p.key('Escape', 27); await p.until(closed); await p.until(`!/有提示/.test(${firstCard})`, 'and it can be taken away');
    // With all of them done there is nothing to look through first.
    fs.rmSync(path.join(home, '初稿'), {recursive: true}); put('small.txt', one); put('photo.txt', one); const whole = {words: one, of: 3, whole: true}, right = {words: flat(one), wrong: []};
    put('合成.json', {'base.png': whole, 'small.png': whole, 'photo.png': {...whole, whole: false}}); put('檢查.json', {'base.png': right, 'small.png': right, 'photo.png': right});
    await p.run(`window.run=null`); await again(); await p.until(`/圈出每張圖的主體/.test(${note})&&document.querySelectorAll('.train-card').length===3`, 'the window is there again'); await p.click('#trainCut'); await p.until(`/^描述合成好了，可以直接訓練。/.test(${note})`, 'it can be trained as it is'); await tidy('all of them are one'); await look('ready'); await phone('ready', 'pics', ['#trainGo'], ['#trainNote']);
    await p.run(`[...document.querySelectorAll('.train-pair')].find(b=>b.querySelector('img').alt==='photo.png').click()`); await p.until(`${text('#picMark')}==='沒有合成，改用第 1 份'&&${shown('#picWhy')}`, 'the large view tells why too');
    await phone('not-merged-large', '', ['#picWhy'], ['#picMark']); await phone('not-merged-large-tip', '', [], [], () => tipped('#picWhy', '留下第 1 份初稿'), untip);
  },
  // Pictures that come before the new training has a name wait for it.
  async waiting() {
    const cards = `[...document.querySelectorAll('.train-card img:not(.clear)')].map(i=>i.alt)`, said = text('#trainNote'), whole = path.join(folder, 'whole folder'), at = [683, 400];
    const drop = async files => { for (const type of ['dragEnter', 'dragOver', 'drop']) await p.send('Input.dispatchDragEvent', {type, x: at[0], y: at[1], data: {items: [], files, dragOperationsMask: 1}}); };
    const open = async () => { await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(shown('#trainName')); };
    await open(); await p.until(`/給它一個名字/.test(${said})`);
    await p.run(`(()=>{const real=XMLHttpRequest.prototype.open;window.imported=0;XMLHttpRequest.prototype.open=function(way,url){if(url.startsWith('/api/style-import'))imported++;return real.call(this,way,url);};})()`);
    await drop([path.join(folder, 'base.png'), path.join(folder, 'small.png')]);
    await p.until(`/先收著 2 張圖片/.test(${said})`, 'they wait'); await tidy('pictures wait for a name');
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'training-waiting.png'));
    await drop([whole]); await p.until(`/先收著 4 張圖片/.test(${said})`, 'a folder joins them');
    assert.equal(await p.run('imported'), 0, 'pictures are no file to import');
    await p.type('#trainName', '先放圖'); await p.click('text=建立');
    await p.until(`${cards}.length===4&&/跳過 1 個/.test(${said})`, 'all of them go in by themselves');
    assert.deepEqual(await p.run(cards), ['base.png', 'small.png', 'tall-2.png', 'tall.png']);
    assert.equal(await p.run(`document.querySelectorAll('.train-card textarea')[2].value`), '直的圖，旁邊有描述', 'with the words beside them');
    // With the built-in model nothing is corrected at first. When the training also begins by itself, nobody sees the wrong phrases, so the page says what that means.
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `training-${name}.png`)); } };
    assert.deepEqual(await p.run(`[document.querySelector('#trainFix').checked,${shown('#trainUnfixed')}]`), [false, false]);
    await p.click('#trainStraight'); await p.until(shown('#trainUnfixed'), 'wrong phrases are only marked'); assert.match(await p.run(text('#trainUnfixed')), /也會一起拿去訓練/);
    await tidy('wrong phrases are trained too'); await look('unfixed');
    await p.size(390, 844); await tidy('the same on a phone'); await p.run(`document.querySelector('#trainUnfixed').scrollIntoView({block:'center'})`); await look('unfixed-phone'); await p.size(1366, 768);
    await p.click('#trainFixOn'); await p.until(`document.querySelector('#trainFix').checked&&!${shown('#trainUnfixed')}`, 'one press turns it on');
    // They belong to the new one only.
    await p.pick('#trainChoice', ''); await p.until(shown('#trainName')); await drop([path.join(folder, 'photo.png')]); await p.until(`/先收著 1 張圖片/.test(${said})`);
    await p.pick('#trainChoice', '先放圖'); await p.until(`${cards}.length===4`); await sleep(500); assert.equal(await p.run(`${cards}.length`), 4, 'another training does not get them');
    // What is no picture is still read as a file to import.
    await p.pick('#trainChoice', ''); await p.until(shown('#trainName')); await drop([path.join(whole, 'notes.pdf')]); await p.until('imported===1'); await p.until(`/這不是 LoRA/.test(${text('#importNote')})&&!!document.querySelector('#importAt').textContent`, 'the window says why, and offers another way'); p.problems.length = 0;
  },
  async pick() {
    // Pictures for a training from a folder of the computer, on a phone and on a desk. What lies there is only copied.
    const start = path.join(folder, 'main', 'Downloads'), art = path.join(start, '插畫練習'), long = '二〇二五年夏天在海邊畫的水彩人物與風景練習第三批', put = (at, from, n = 0) => { fs.mkdirSync(path.dirname(at), {recursive: true}); fs.writeFileSync(at, Buffer.concat([fs.readFileSync(path.join(folder, from)), Buffer.alloc(n)])); }; // The bytes after the end make another picture of it.
    const from = ['base.png', 'small.png', 'photo.png', 'camera.jpg'];
    for (let n = 1; n <= 17; n++) put(path.join(art, `練習 ${n}${path.extname(from[n % 4])}`), from[n % 4], n);
    fs.copyFileSync(path.join(art, '練習 1.png'), path.join(art, '練習 99.png')); fs.writeFileSync(path.join(art, '練習 2.txt'), '窗邊的人\n'); fs.writeFileSync(path.join(art, '練習 98.png'), 'nothing'); fs.writeFileSync(path.join(art, 'IMG_1.heic'), 'x');
    put(path.join(art, '草稿', 'a.png'), 'small.png'); put(path.join(start, long, long + '的 1.png'), 'photo.png'); fs.mkdirSync(path.join(start, '空的'));
    for (let n = 1; n <= 40; n++) fs.mkdirSync(path.join(start, '年份', String(1980 + n)), {recursive: true});
    const all = at => fs.readdirSync(at, {recursive: true}).sort().map(f => [f, fs.statSync(path.join(at, f)).mtimeMs]), was = all(start);
    const row = name => `[...document.querySelectorAll('.pick-list button')].find(b=>b.title===${JSON.stringify(name)})`, crumb = name => `[...document.querySelectorAll('.pick-trail button')].find(b=>b.textContent===${JSON.stringify(name)})`;
    const press = async (what, name) => { await p.until(`!!${what(name)}`, name + ' is there'); await p.run(`${what(name)}.id='pickThis'`); await p.click('#pickThis'); await p.run(`document.querySelector('#pickThis')?.removeAttribute('id')`); };
    const at = name => p.until(`document.querySelector('.pick-trail [aria-current]')?.textContent===${JSON.stringify(name)}&&document.querySelector('.pick-foot>p').hidden`, 'the window is at ' + name), use = text('#pickUse'), open = `document.querySelector('#pickDialog').open`;
    const drawn = `document.querySelectorAll('.pick-shot>*').length===document.querySelectorAll('.pick-shot').length&&[...document.querySelectorAll('.pick-shot img')].every(i=>i.complete&&i.naturalWidth)`;
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(200); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `pick-${name}.png`)); } };
    const fits = async where => assert.deepEqual(await p.run(`(()=>{const out=[],d=document.querySelector('#pickDialog').getBoundingClientRect(),use=document.querySelector('#pickUse').getBoundingClientRect(),body=document.querySelector('.pick-body').getBoundingClientRect(),beside=use.right<=body.left;
      for(const b of document.querySelectorAll('#pickDialog button')){const r=b.getBoundingClientRect();if(matchMedia('(pointer:coarse)').matches&&r.height<44)out.push((b.title||b.textContent)+' is '+r.height+' high');}
      if(!beside&&use.top-body.bottom<11.5)out.push('the button is '+(use.top-body.bottom)+' below the list');if(use.bottom>d.bottom-10||d.bottom>innerHeight||d.top<0)out.push('the button leaves the window');if(document.querySelector('.pick-body').scrollWidth>document.querySelector('.pick-body').clientWidth)out.push('the list is too wide');return out})()`), [], where);
    await p.phone(412, 836);
    await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(shown('#trainName')); await p.type('#trainName', '厚塗人物'); await p.click('text=建立'); await p.until(shown('#trainPc'), 'the button in the training window');
    await p.run(`document.activeElement.blur()`); await tidy('an empty training on a phone'); await look('button-phone');
    // It begins at the computer itself, and no keyboard comes.
    await p.click('#trainPc'); await at('這台電腦'); assert.deepEqual(await p.run(`[document.querySelector('#pickUse').disabled,isField(document.activeElement),document.querySelector('.pick-way>button').disabled]`), [true, false, true]); await tidy('the computer'); await fits('the computer');
    await press(row, '下載'); await at('Downloads'); await p.until(`${row('插畫練習')}?.querySelector('small').textContent==='19 張'&&${row('空的')}.querySelector('small').textContent==='0 張'`, 'the folders say how many pictures they hold');
    assert.equal(await p.run(`${row(long)}.querySelector('span').lastChild.textContent`), long.slice(-8), 'a long name keeps its end'); await tidy('the folders'); await fits('the folders'); await look('folders-phone');
    await press(row, '插畫練習'); await at('插畫練習'); assert.equal(await p.run(use), '用這個資料夾（19 張）'); await p.until(drawn, 'the previews'); await tidy('a folder with pictures'); await fits('a folder with pictures'); await look('folder-phone');
    assert.deepEqual(await p.run(`[document.querySelectorAll('.pick-shot').length,document.querySelector('.pick-body>p').textContent]`), [12, '1 張有描述，會一起加入。1 個不是圖片或格式不合，不會加入。']);
    // The folders below come along when somebody wants that, for this folder only.
    const deep = `[document.querySelector('.pick-below').hidden,document.querySelector('#pickDeep').checked,${use}]`; assert.deepEqual(await p.run(deep), [false, false, '用這個資料夾（19 張）']);
    await p.click('.pick-below'); await p.until(`${use}==='用這個資料夾（20 張）'`, 'with the folder below'); assert.deepEqual(await p.run(deep), [false, true, '用這個資料夾（20 張）']); await p.until(drawn); await tidy('with the folders below'); await fits('with the folders below'); await look('deep-phone');
    await press(row, '草稿'); await at('草稿'); assert.deepEqual(await p.run(deep), [true, false, '用這個資料夾（1 張）']); await p.click('.pick-way>button'); await at('插畫練習'); assert.deepEqual(await p.run(deep), [false, false, '用這個資料夾（19 張）']); await p.until(drawn);
    await p.run(`document.querySelector('.pick-shots').scrollLeft=1e6`); await p.until(`document.querySelectorAll('.pick-shot').length===19`, 'the rest of them comes when the strip is pushed along');
    await phones('a folder of the computer'); await p.phone(412, 836);
    for (const [w, h, name] of [[360, 740, 'folder-360'], [836, 412, 'folder-turned'], [740, 330, 'folder-low']]) { await p.phone(w, h); await sleep(150); await tidy(name); await fits(name); assert.ok(await p.run(`(([a,b])=>a.right<=b.right+1)(['.pick-trail [aria-current]','.pick-trail'].map(q=>document.querySelector(q).getBoundingClientRect()))`), 'where one is stays in sight'); await look(name); }
    await p.phone(412, 836); await p.run(`document.documentElement.style.setProperty('text-size-adjust','130%')`); await sleep(150); await fits('large letters'); await look('folder-large'); await p.run(`document.documentElement.style.removeProperty('text-size-adjust')`);
    // Up, by the path, into a long name, and into a folder without pictures.
    await p.click('.pick-way>button'); await at('Downloads'); await press(row, '空的'); await at('空的'); assert.deepEqual(await p.run(`[document.querySelector('#pickUse').disabled,document.querySelector('.pick-body>p').textContent]`), [true, '這個資料夾裡沒有 PNG、JPG 或 WebP 圖片。']); await look('empty-phone');
    await press(crumb, 'Downloads'); await at('Downloads'); await press(row, '年份'); await at('年份'); await fits('many folders'); await ends('many folders', [[412, 836], [360, 640], [844, 390]]); await p.phone(412, 836);
    await p.click('.pick-way>button'); await at('Downloads'); await press(row, long); await at(long); await tidy('a long name'); await fits('a long name'); await look('long-phone');
    // A folder that cannot be read says so, and the window stays where it is.
    await p.click('.pick-way>button'); await at('Downloads'); await p.until(shown('.pick-list')); fs.renameSync(path.join(start, '空的'), path.join(start, '不見')); await press(row, '空的'); await p.until(`/找不到/.test(${text('.pick-foot>p')})`, 'it says why'); assert.equal(await p.run(text('.pick-trail [aria-current]')), 'Downloads'); await fits('a folder that is gone'); await look('gone-phone'); fs.renameSync(path.join(start, '不見'), path.join(start, '空的'));
    // Every way out, and the next time it is where it was.
    await press(row, '插畫練習'); await at('插畫練習');
    for (const out of [() => p.key('Escape', 27), async () => { const [x, y] = await p.run(`(r=>[r.left+r.width/2,r.top+20])(document.querySelector('#pickDialog').getBoundingClientRect())`); await sleep(300); await fingersOf(p).push([x, y], [x, y + 260]); }, () => p.press(200, 20), () => p.click('#pickDialog .image-preview-close')]) {
      await out(); await p.until(`!${open}`, 'it closes'); assert.equal(await p.run(`document.querySelector('#trainDialog').open`), true, 'and the training stays'); await sleep(250); await p.click('#trainPc'); await at('插畫練習');
    }
    // The place of the last time is gone.
    await p.click('#pickDialog .image-preview-close'); await p.run(`localStorage.setItem('noctq.pickFolder',${JSON.stringify(path.join(start, 'gone'))})`); await p.click('#trainPc'); await p.until(`/上次的資料夾/.test(${text('.pick-foot>p')})&&!!${row('下載')}`, 'it begins at the computer again');
    await press(row, '下載'); await at('Downloads'); await press(row, '插畫練習'); await at('插畫練習'); await p.until(drawn);
    // All of them come in, once each. What the disk had is as it was.
    await p.click('#pickUse'); await p.until(`!${open}&&document.querySelectorAll('.train-card').length===17&&/1 張沒有加入/.test(${text('#trainNote')})`, 'the pictures are in the training', 60000);
    assert.match(await p.run(text('#trainNote')), /練習 98\.png.*1 張已經有了/); assert.deepEqual(await p.run(`[...document.querySelectorAll('.train-card textarea')].map(t=>t.value).filter(Boolean)`), ['窗邊的人'], 'the words came along'); await look('added-phone');
    await p.phone(360, 740); await sleep(150); await tidy('the training at 360'); await look('added-360'); await p.phone(412, 836);
    assert.deepEqual(all(start), was, 'the folder of the person is as it was'); assert.equal(await p.run(`performance.getEntriesByType('resource').some(r=>/Downloads|%E6%8F%92/i.test(r.name))`), false, 'no address holds a path');
    // On a desk, with the keys.
    await p.touch(false); await p.size(1366, 768); await sleep(200); await tidy('the training on a desk'); await look('button-desk'); await p.click('#trainPc'); await at('插畫練習'); await p.until(drawn); await tidy('the window on a desk'); await fits('the window on a desk'); await look('folder-desk');
    await p.run(`${row('草稿')}.focus()`); await p.key(' ', 32); await at('草稿'); assert.equal(await p.run(use), '用這個資料夾（1 張）'); await p.click('.pick-way>button'); await at('插畫練習'); await p.click('.pick-way>button'); await at('Downloads'); await p.until(`${row('年份')}.querySelector('small').textContent!==''`); await look('folders-desk'); await p.key('Escape', 27); await p.until(`!${open}`);
    assert.equal(await p.run(`document.querySelector('#trainDialog').open`), true);
    p.problems.splice(0, p.problems.length, ...p.problems.filter(x => !/status of 400/.test(x))); // the folders that were gone, and the file that is no picture
  },
  // A style from the disks of the workbench, by tapping through its folders, and one from this device, which takes a while.
  async import() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(150); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `import-${name}.png`)); } };
    const main = path.join(folder, 'main'), downloads = path.join(main, 'Downloads'), kept = path.join(downloads, '畫風備份'), loras = path.join(main, 'comfy', 'output', 'loras'), zip = path.join(kept, '夜雨.zip');
    const lora = (words, size = 0) => { const head = Buffer.from(JSON.stringify({__metadata__: words})), length = Buffer.alloc(8); length.writeUInt32LE(head.length); return Buffer.concat([length, head, Buffer.alloc(size, 7)]); };
    const is = `document.querySelector('#importDialog').open`, busy = `document.querySelector('#importDialog').hasAttribute('data-busy')`, rows = `[...document.querySelectorAll('#importList span')].map(x=>x.firstChild.data)`, said = text('#importNote'), at = text('#importAt'), styled = text('#recipeNote');
    const tap = name => p.run(`[...document.querySelectorAll('#importList button')].findIndex(b=>b.querySelector('span').firstChild.data===${JSON.stringify(name)})+1`).then(n => p.click(`#importList li:nth-child(${n}) button`)), there = place => p.until(`${at}===${JSON.stringify(place)}`, 'the folder ' + place), refused = what => assert.match(p.problems.splice(0).join(), new RegExp(`^[^,]*400[^,]*${what}[^,]*$`), 'and the browser logs nothing else');
    for (const place of [loras, kept, path.join(downloads, '.cache')]) fs.mkdirSync(place, {recursive: true});
    fs.writeFileSync(path.join(loras, '夜雨.safetensors'), lora({}, 2e6));
    fs.writeFileSync(zip, Buffer.from(await p.run(`fetch('/api/style-pack',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({name:'夜雨',text:'NQY，夜雨',lora:'夜雨.safetensors',loras:[{file:'夜雨.safetensors'}]})}).then(r=>r.json()).then(x=>fetch(x.url)).then(r=>r.blob()).then(b=>new Promise(f=>{const r=new FileReader();r.onload=()=>f(r.result.split(',')[1]);r.readAsDataURL(b);}))`), 'base64'));
    fs.unlinkSync(path.join(loras, '夜雨.safetensors')); const long = '一個名字很長的畫風，手機上要換行才看得完_final_v2(1).zip';
    for (const [name, data, day] of [[long, 'PK', 1], ['色鉛筆.safetensors', lora({noctq_name: '色鉛筆', noctq_look: 'NQP，色鉛筆'}, 6e6), 3], ['notes.txt', 'x', 4], ['沒有說法.safetensors', lora({}), 2]]) { fs.writeFileSync(path.join(downloads, name), data); fs.utimesSync(path.join(downloads, name), day * 86400, day * 86400); }
    await p.click('#artMenu summary'); await p.click('#styleOpen'); await p.click('#styleImport'); await there(downloads);
    assert.deepEqual(await p.run(rows), ['色鉛筆.safetensors', '沒有說法.safetensors', long, '畫風備份', '.cache'], 'the newest first, then the folders, and only what can be picked');
    assert.match(await p.run(text('#importList small')), /^6 MB · 1970\/1\/4 /); await tidy('import'); await weights('import'); await look('list'); await phones('import');
    // Every way in it can be hit with a finger and read.
    for (const [w, h] of [[390, 844], [360, 640], [844, 390]]) {
      await p.phone(w, h); await sleep(100); await tidy(`import at ${w}`);
      assert.deepEqual(await p.run(`[...document.querySelectorAll('#importDialog :is(button:not(.tip),input:not([type=file]),p,small,label)')].filter(e=>e.checkVisibility()&&e.textContent+e.placeholder!=='').flatMap(e=>{const r=e.getBoundingClientRect(),size=parseFloat(getComputedStyle(e).fontSize);return [...(e.matches('button,input')&&Math.min(r.width,r.height)<40?[e.id+e.textContent+' is '+[r.width,r.height]]:[]),...(size<(e.matches('input')?16:14)?[e.id+e.textContent+' has letters of '+size]:[])];})`), [], `import at ${w}`);
      assert.ok(await p.run(`document.querySelector('#importList').clientHeight`) >= 130, 'some of the list is in view');
    }
    await p.phone(390, 844); await tap('畫風備份'); await there(kept); await look('folder-phone'); assert.deepEqual(await p.run(rows), ['夜雨.zip']);
    // While it is read from the disk the window says so, and nothing in it starts a second time.
    await p.run(`(()=>{const real=window.fetch;window.reads=0;window.fetch=async(u,...r)=>{if(u==='/api/style-file'){reads++;await new Promise(f=>window.go=f);}return real(u,...r);};})()`);
    await tap('夜雨.zip'); await p.until(`${busy}&&!!window.go`); assert.equal(await p.run(text('#importDoing')), '正在從電腦讀「夜雨.zip」。雲端硬碟的檔案要等它下載。'); assert.deepEqual(await p.run(`['.import-ask','.import-look','#importStop'].map(x=>document.querySelector(x).checkVisibility())`), [false, false, false]);
    await tidy('import from the disk'); await look('reading-phone'); await phones('import reading'); await p.click('#importClose'); await p.click('#styleImport'); assert.deepEqual(await p.run(`[${busy},${shown('#importDoing')},reads]`), [true, true, 1], 'the same work is there again');
    await p.run('go()'); await p.until(`!${is}&&/^已匯入「夜雨」/.test(${styled})`, 'the style is open'); assert.deepEqual(await p.run(`(x=>[x.text,x.lora,document.querySelector('#recipeName').value])(ownNamed('夜雨'))`), ['NQY，夜雨', '夜雨.safetensors', '夜雨']); assert.ok(fs.existsSync(path.join(loras, '夜雨.safetensors')));
    await p.run(`(()=>{const real=window.fetch;window.fetch=(u,...r)=>{const a=real(u,...r);if(u==='/api/style-file')setTimeout(()=>window.go(),20);return a;};})()`); // From here on nothing waits.
    // It opens where it was, and leads up to the computer itself.
    await p.touch(false); await p.size(1366, 768); await p.click('#styleImport'); await there(kept); await p.click('#importUp'); await there(downloads); await p.click('#importTop'); await there('這台電腦'); assert.deepEqual(await p.run(`[${rows},document.querySelector('#importUp').disabled]`), [['下載'], true]); await tidy('import from the computer'); await look('computer'); await tap('下載'); await there(downloads);
    const open = async given => { await p.type('#importPath', given); await p.click('#importForm [type=submit]'); };
    await open(path.join(kept, '沒有.zip')); await p.until(`/^找不到這個檔案或資料夾/.test(${said})`); refused('style-folder'); assert.equal(await p.run(at), downloads, 'the list stays');
    await tap(long); await p.until(`/不完整/.test(${said})&&!${busy}`, 'no zip at all'); refused('style-file'); await tidy('import refused'); await look('refused');
    await open(kept); await there(kept); await open(`"${path.join(downloads, '色鉛筆.safetensors')}"`); await p.until(`!${is}&&/^已匯入「色鉛筆」/.test(${styled})`, 'a path to a file brings it in');
    // The folder of the last time is gone.
    fs.renameSync(kept, kept + '-2'); await p.click('#styleImport'); await p.until(`/^上次的資料夾現在讀不到/.test(${said})`); refused('style-folder'); assert.equal(await p.run(at), downloads); fs.renameSync(kept + '-2', kept);
    // From this device, over a slow line. It can be taken back, and goes on when the window is closed.
    const slow = on => p.send('Network.emulateNetworkConditions', {offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: on ? 1.5e6 : -1}), part = text('#importPart'), some = `(n=>n>0&&n<100)(parseInt(${part}))`;
    await p.send('Network.enable'); await slow(true); const own = path.join(folder, '我的.safetensors'); fs.writeFileSync(own, lora({noctq_name: '我的', noctq_look: 'NQM，水彩'}, 12e6));
    await p.file('#importFile', [own]); await p.until(some, 'how much has arrived'); assert.match(await p.run(part), /^\d+%，\d+ (KB|MB)／12 MB$/); await tidy('an upload'); await p.phone(390, 844); await look('upload-phone'); await phones('import upload'); await p.touch(false); await p.size(1366, 768);
    await p.click('#importStop'); await p.until(`${said}==='已取消，沒有匯入。'&&${shown('#importPick')}`); await sleep(300); assert.equal(fs.existsSync(path.join(loras, '我的.safetensors')), false);
    await p.file('#importFile', [own]); await p.until(some); await p.click('#importClose'); await p.click('#styleClose'); await slow(false);
    await p.until(`!!ownNamed('我的')&&/^已匯入「我的」/.test(${text('#toastText')})`, 'it is kept, although nobody waits');
    // The training has the same window, and a path to a zip is a style there where a LoRA was asked for.
    await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(shown('#trainImport')); await p.click('#trainImport'); await there(downloads); await tidy('import for a training'); await look('training'); await tap('畫風備份'); await there(kept); await tap('夜雨.zip');
    await p.until(`!document.querySelector('#trainDialog').open&&artNow()?.name==='夜雨'&&artNow().lora==='夜雨.safetensors'`, 'a style without a training is chosen'); assert.equal(await p.run(`ownLooks.filter(x=>x.name.startsWith('夜雨')).length`), 1);
    await p.click('#artMenu summary'); await p.click('#styleOpen'); await p.pick('#styleChoice', 'new'); await p.run(`document.querySelector('#recipeEdit').open=true`); await p.pick('#recipeLora', '+'); await p.type('#recipePath', zip); await p.click('#recipeFetch'); await p.until(`/^已匯入「夜雨」/.test(${styled})&&document.querySelector('#recipeName').value==='夜雨'`);
    // From the list of styles it takes one press, and the style is chosen at once.
    await p.run(`[...document.querySelectorAll('dialog[open]')].reverse().forEach(d=>d.close())`); await p.phone(390, 844); await sleep(150);
    await p.click('#artMenu summary'); await tidy('styles on a phone'); await phones('styles'); await p.phone(390, 844); await p.run(`document.querySelector('#artMenu').open=true`);
    await p.click('#artImport'); await p.until(is); await p.run(`document.querySelector('#importPath').value=${JSON.stringify(zip)}`); await p.click('#importForm [type=submit]');
    await p.until(`!${is}&&/^m:夜雨/.test(art.key)&&!artMenu.open`, 'brought in and chosen');
  },
  // A training takes an hour or more. The answers of the workbench are made up here, the page and its clock are real.
  async live() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(1100); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `live-${name}.png`)); } };
    const read = id => p.run(text(id)), said = (id, words) => p.until(`${words}.test(${text(id)})`, `${id} says ${words}`);
    const trials = await training('base.png', 'small.png');
    for (const n of [1, 2, 3, 4, 5]) fs.copyFileSync(path.join(folder, n % 2 ? 'base.png' : 'photo.png'), path.join(trials, `${n}.png`));
    const began = Date.now() / 1000 - 1200, curve = Array.from({length: 42}, (_, i) => [i * 10 + 1, .09 + .06 * Math.exp(-i / 12) + .008 * Math.sin(i * 2.3)]);
    const go = run => p.run(`window.run=${JSON.stringify(run)}`);
    // It writes first and trains after that. Every page says so, also one that did not begin it, and only while that is true.
    await p.click('#trainStraight'); await p.until(`${text('#trainGo')}==='寫描述並訓練 · 2 張'`);
    const writing = {step: 'describe', whole: true, phase: null, done: 1, total: 4, left: 60, after: 0, began: began - 600, text: '正在替 small.png 寫描述', curve: []};
    await go(writing); await shut(); await p.click('#artMenu summary'); await p.click('#trainOpen');
    await said('#trainNote', '/寫完會接著訓練。$/'); await tidy('it writes and will train'); await look('writing');
    // One picture takes a while. The page shows which one it is, and something on it moves every second.
    const clock = text('#trainClock'), doing = `[...document.querySelectorAll('.train-card.doing')].map(c=>c.querySelector('.train-pair img').alt).join()`;
    assert.deepEqual([await p.run(shown('#trainSpin')), await p.run(shown('#trainClock')), await p.run(doing)], [true, false, '']);
    await go({...writing, began: began - 500, left: null, file: 'small.png', since: Date.now() / 1000 - 5, usual: null}); await p.until(`/^這張 \\d+ 秒 · 第一張要先載入模型，做完才知道還要多久$/.test(${clock})`, 'nobody knows yet how long it takes');
    assert.equal(await p.run(doing), 'small.png'); const second = await p.run(clock); await p.until(`${clock}!==${JSON.stringify(second)}`, 'the seconds go on');
    await go({...writing, left: 400, file: 'base.png', since: Date.now() / 1000 - 30, usual: 60}); await p.until(`/^這張 \\d+ 秒 · 全部還要約 \\d+ 分 \\d\\d 秒，預計 .*\\d\\d:\\d\\d 完成$/.test(${clock})`, 'how long it takes and when it ends');
    assert.equal(await p.run(doing), 'base.png'); assert.match(await p.run(text('.doing .train-doing')), /^\d+ 秒$/);
    await p.click('.doing .train-pair'); await p.until(`/^正在寫描述 · \\d+ 秒$/.test(${text('#picBusy')})&&document.querySelector('#picDeeds').hidden`, 'the large view tells it too');
    await tidy('the large view while words are written'); await look('describing-large');
    await p.click('#picNext'); await p.until(`document.querySelector('#picBusy').hidden&&!document.querySelector('#picDeeds').hidden`, 'another one can be asked for meanwhile'); await p.key('Escape', 27); await p.until(`!document.querySelector('#picDialog').open&&!document.querySelector('#picPhoto').hasAttribute('src')`);
    const part = await p.run(`document.querySelector('#trainBar').value`); assert.ok(part > 1.4 && part < 2, 'the bar moves within one picture: ' + part);
    await tidy('one picture is being described'); await look('describing');
    await go({...writing, left: 400, file: 'base.png', since: Date.now() / 1000 - 400, usual: 60}); await p.until(`/這張比較久，還在等模型$/.test(${clock})`, 'it says so when one takes much longer');
    await go({...writing, whole: false}); await p.until(`!/接著訓練/.test(${text('#trainNote')})`, 'one picture alone does not lead to it');
    await go(writing); await said('#trainNote', '/寫完會接著訓練。$/');
    await go({...writing, stopping: true}); await p.until(`!/接著訓練/.test(${text('#trainNote')})`, 'and a stop is a stop');
    // The training begins while somebody corrects the words. The page stays with them.
    await p.size(1366, 420); await p.click('.train-card:nth-child(2) textarea'); const place = `Math.round(document.activeElement.getBoundingClientRect().top)`, here = await p.run(place);
    await go({...writing, step: 'train', done: 0, total: 2, left: null, text: '正在替 base.png 去背'}); await p.until(`!document.querySelector('#trainLive').hidden`, 'the training is shown'); await sleep(400);
    assert.deepEqual([await p.run(`document.activeElement.matches('.train-card:nth-child(2) textarea')`), Math.abs(await p.run(place) - here) < 3, await read('#liveEnd')], [true, true, ''], 'nothing moves, and no end is told before it is known');
    await p.size(1366, 768); await tidy('the subjects before the training'); await look('subjects');
    await go({step: 'train', phase: 'ready', done: 0, total: 1000, left: 4600, after: 300, began: began + 1190, text: '正在準備訓練', curve: []});
    await said('#livePercent', '/^[01]%$/'); // The time that the words took is not a share of the training.
    await shut(); await p.click('#artMenu summary'); await p.click('#trainOpen');
    await p.until(shown('#trainLive'), 'the run is shown'); assert.equal(await read('#liveTitle'), '正在準備訓練'); assert.match(await read('#liveLeft'), /^還要約 1 小時 2\d 分$/);
    assert.equal(await p.run(shown('#liveCurveBox')), false, 'no curve before the first steps'); await tidy('a run that gets ready'); await look('ready');
    await go({step: 'train', phase: 'train', done: 420, total: 1000, left: 1500, after: 300, began, text: '正在訓練', curve});
    await said('#liveTitle', '/^正在訓練 · 第 420 .+ 1000 步$/'); await said('#liveLeft', '/^還要約 30 分鐘$/');
    assert.match(await read('#livePercent'), /^(39|40)%$/, 'the share of the time, with the pictures at the end');
    assert.match(await read('#liveEnd'), /^預計 (明天 )?\d\d:\d[05] 完成，含試畫約 5 分鐘$/);
    assert.deepEqual(await p.run(`[...document.querySelector('#livePhases').children].map(x=>x.className+(x.getAttribute('aria-current')??''))`), ['past', 'step', '']);
    assert.deepEqual(await p.run(`[${shown('#trainBar')},${shown('#trainStop')},${shown('#trainGo')}]`), [false, true, false]); assert.match(await read('#trainNote'), /先讓你畫/);
    assert.equal(await p.run(`document.querySelector('#liveRing svg').getBoundingClientRect().width`), 112, 'the ring goes around its number');
    await tidy('a run'); await look('train'); await phones('a run');
    // An hour for which it let others draw is no part of the training. The workbench leaves it out, and the ring follows that.
    await go({step: 'train', phase: 'train', done: 100, total: 1000, left: 2700, after: 300, began: began - 1, elapsed: 330, text: '先讓出顯示卡，用完會自己接著練', curve}); await said('#livePercent', '/^(9|10)%$/');
    await go({step: 'train', phase: 'train', done: 300, total: 1000, left: 2700, after: 300, began: began - 1, elapsed: 1000, text: '正在訓練', curve}); await said('#livePercent', '/^2[45]%$/');
    await go({step: 'train', phase: 'train', done: 420, total: 1000, left: 1500, after: 300, began, text: '正在訓練', curve}); await said('#livePercent', '/^(39|40)%$/');
    // The steps come unevenly. The time left does not jump, and the ring never goes back.
    await go({step: 'train', phase: 'train', done: 424, total: 1000, left: 1590, after: 300, began, text: '正在訓練', curve});
    await said('#liveTitle', '/第 424/'); await sleep(1200); assert.match(await read('#liveLeft'), /^還要約 (30|29) 分鐘$/); assert.match(await read('#livePercent'), /^(39|40)%$/);
    // Pointing at the curve tells the error of that step. It stays on it while the training goes on, and at the sides stand the ends of the scale.
    const told = text('#liveCurveNow'), errorAt = n => `第 ${curve[n][0]} 步 · 誤差 ${curve[n][1].toFixed(3)}`, more = [...curve, [421, .095], [431, .09]], errors = curve.map(c => c[1]);
    const over = async (step, height = .5) => { const [x, y, w, h] = await p.run(`(()=>{const r=document.querySelector('#liveCurve').getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()`); return {x: x + step / 1000 * w, y: y + height * h}; };
    const mouse = async (...at) => p.send('Input.dispatchMouseEvent', {type: 'mouseMoved', ...await over(...at)}), spot = `document.querySelector('#liveSpot')`, spotAt = `[${spot}.hidden,${spot}.style.left].join()`;
    assert.deepEqual([await p.run(told), await read('#liveHigh'), await read('#liveLow'), await p.run(spotAt)], ['0.150 → 0.092', Math.max(...errors).toFixed(3), Math.min(...errors).toFixed(3), 'true,']);
    await mouse(203); await p.until(`${told}===${JSON.stringify(errorAt(20))}&&${spotAt}==='false,20.1%'`, 'the closest point'); await tidy('somebody points at the curve'); await look('curve');
    await go({step: 'train', phase: 'train', done: 431, total: 1000, left: 1560, after: 300, began, text: '正在訓練', curve: more}); await said('#liveTitle', '/第 431/'); assert.deepEqual([await p.run(told), await p.run(spotAt)], [errorAt(20), 'false,20.1%'], 'it is still the same step');
    await mouse(900); await p.until(`${told}==='第 431 步 · 誤差 0.090'`, 'nothing is known behind it'); await mouse(203, -3); await p.until(`${told}==='0.150 → 0.090'&&${spot}.hidden`, 'and back to the whole of it');
    // The same with the keys, for whoever does not use a mouse or does not see the curve.
    const heard = `document.querySelector('#liveCurve').getAttribute('aria-valuetext')`; await p.run(`document.querySelector('#liveCurveBox .tip').focus()`); await p.key('Tab', 9); await p.until(`document.activeElement.id==='liveCurve'&&${told}==='第 431 步 · 誤差 0.090'`, 'it begins at the newest');
    for (const [key, code, n] of [['ArrowLeft', 37, 42], ['ArrowLeft', 37, 41], ['ArrowRight', 39, 42], ['Home', 36, 0], ['ArrowLeft', 37, 0], ['ArrowRight', 39, 1]]) { await p.key(key, code); assert.deepEqual([await p.run(told), await p.run(heard)], ['·', '，'].map((mark, i) => `第 ${more[n][0]} 步${i ? '' : ' '}${mark}${i ? '' : ' '}誤差 ${more[n][1].toFixed(3)}`), key); }
    await p.run(`document.activeElement.blur()`); assert.equal(await p.run(told), '0.150 → 0.090');
    await p.size(390, 844); await tidy('a run on a phone'); await look('train-phone');
    // A finger that is held on it and moved to the side does the same. One that goes up or down moves the page.
    await p.touch(true); const finger = async (type, ...at) => p.send('Input.dispatchTouchEvent', {type, touchPoints: at.length ? [await over(...at)] : []}), scrolled = `document.querySelector('#trainLive').scrollTop`;
    await finger('touchStart', 60); await p.until(`${told}===${JSON.stringify(errorAt(6))}`, 'at once'); for (const at of [[90], [130, .6], [170, .8], [200, .9]]) await finger('touchMove', ...at); await p.until(`${told}===${JSON.stringify(errorAt(20))}`, 'it follows the finger');
    await tidy('a finger on the curve'); await look('curve-phone'); await finger('touchEnd'); await p.until(`${told}==='0.150 → 0.090'&&${spot}.hidden`); assert.equal(await p.run(scrolled), 0, 'the page stayed');
    await p.size(390, 480); // On a tall phone all of it fits.
    const {x, y} = await over(200); await finger('touchStart', 200); for (let up = 15; up < 180; up += 15) await p.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x, y: y - up}]});
    await p.until(`${scrolled}>100&&${told}==='0.150 → 0.090'`, 'the page moves'); await finger('touchEnd'); await sleep(400); await p.run(`${scrolled}=0`); await p.touch(false); await p.size(1366, 768);
    // Each result is drawn as soon as it is kept, and the training goes on after that. The page tells which one it draws.
    const result = (steps, ...pictures) => ({file: steps ? `厚塗人物-v1-${steps}.safetensors` : null, steps, pictures}), scenes = ['一隻貓', '一位老人', '下雨的街道'].map((words, n) => ({words, text: null, file: n ? null : 'base.png'}));
    const strip = `[...document.querySelectorAll('#liveTrials figure')].map(f=>f.textContent)`, seen = `[...document.querySelectorAll('#liveTrials img')].every(i=>i.naturalWidth>0)`, notes = `[...document.querySelectorAll('#trainScenes .not-drawn')].map(x=>x.checkVisibility()?x.textContent:'')`;
    const between = {step: 'train', phase: 'train', version: 1, trying: null, done: 500, total: 1000, left: 1300, after: 420, began, text: '正在訓練', curve, scenes, next: 'try'}, soon = '還沒畫，輪到就會自動畫', later = '還沒畫，訓練完會自動補畫', now = '正在畫這一份';
    await go({...between, trying: 500, text: '正在試畫第 500 步這一份（2 / 3），畫完會接著練', trials: [['4.png', 500, 0]], results: [result(0, null, null, null), result(500, '4.png', null, null)]});
    await said('#liveTitle', '/^正在試畫第 500 步這一份（2 .+ 3），畫完會接著練$/'); await p.until(`${strip}.join()==='500 步'&&${seen}`, 'the first picture can be seen while the training is not done');
    assert.equal(await p.run(`document.querySelector('#liveTrials img').alt`), '500 步：一隻貓'); await tidy('it draws between two steps'); await look('between');
    await side('pick'); assert.deepEqual(await p.run(notes), ['', now, now], 'the others are on their way'); await look('empty');
    // The words stand where the picture will be, in the large view as well, and whoever does not see the page hears them.
    await p.click('text=沒有訓練'); await p.until(`${notes}.join()==='${[soon, soon, soon]}'`, 'its turn comes'); 
    assert.equal(await p.run(`document.querySelector('#trainScenes figure:nth-child(3) button').getAttribute('aria-label')`), `放大：下雨的街道（${soon}）`);
    await p.size(390, 844); await tidy('places without pictures on a phone'); await look('empty-phone');
    await side('run'); await look('between-phone'); await p.size(1366, 768);
    // After that the training goes on. What did not come at its turn is drawn in the end. A picture that is there already does not appear anew.
    await p.run(`document.querySelector('#liveTrials figure').kept=true`);
    const longer = [...curve, ...Array.from({length: 19}, (_, i) => [421 + i * 10, .09 + .004 * Math.sin(i * 2.3)])];
    await go({...between, done: 610, left: 1100, after: 180, curve: longer, trials: [['2.png', 0, 1], ['1.png', 0, 0], ['5.png', 500, 1], ['4.png', 500, 0]], results: [result(0, '1.png', '2.png', null), result(500, '4.png', '5.png', null)]});
    await said('#liveTitle', '/^正在訓練 · 第 610 .+ 1000 步$/'); await p.until(`${strip}.join()==='沒有訓練,沒有訓練,500 步,500 步'&&${seen}`, 'the newest comes first'); assert.equal(await p.run(`document.querySelector('#liveTrials figure:last-child').kept`), true);
    assert.equal(await p.run(`document.querySelector('#liveCurve .saved').getAttribute('d')`), 'M50,40V34', 'the step that was kept has its mark');
    await side('pick'); assert.deepEqual(await p.run(notes), ['', '', soon]); await p.click('text=500 步'); await p.until(`${notes}.join()===',,${later}'`); await tidy('it trains on'); await look('between-after');
    await p.size(390, 844); await side('run'); await tidy('it trains on, on a phone'); await look('between-after-phone'); await p.size(1366, 768);
    const results = [result(0, '1.png', '2.png', '3.png'), result(500, '4.png', '5.png', null)];
    await go({step: 'train', phase: 'try', trying: 500, done: 5, total: 6, left: 21, after: 0, began: began - 1800, text: '正在試畫', curve, results, scenes, trials: [['5.png', 500, 1], ['4.png', 500, 0], ['3.png', 0, 2], ['2.png', 0, 1], ['1.png', 0, 0]]});
    await p.until(`${strip}.length===5&&${seen}`, 'all of the pictures'); await side('pick'); assert.deepEqual(await p.run(notes), ['', '', now]); await side('run');
    assert.match(await p.run(`document.querySelector('#liveTrials img').alt`), /^500 步/, 'the newest comes first'); await said('#liveLeft', '/^還要約 [12][0-9] 秒$/');
    const first = await read('#liveLeft'); await p.until(`${text('#liveLeft')}!==${JSON.stringify(first)}`, 'its clock goes on'); await tidy('the pictures at the end'); await look('try');
    // Others use the card, and the page says so. In the end it names what the run had to do without.
    await go({step: 'train', phase: 'ready', done: 0, total: 0, left: 1590, after: 300, began: Date.now() / 1000, text: '等顯示卡空下來，會自己接著做。顯卡由「別的」環境使用中（生圖，已 1260 秒）', curve: []});
    await said('#liveTitle', '/別的/'); await tidy('it waits for the card'); await look('waits');
    const lacks = '試畫好了。挑畫法像、而且每個人還是不同人的那一份。這幾張沒有可用的描述，這次沒有拿來訓練：small.png（本機模型的回覆是空白的）。';
    await go({going: false, tells: true, step: 'train', whole: true, done: 0, total: 0, text: lacks}); await said('#trainNote', '/small\\.png（本機模型的回覆是空白的）/'); await tidy('what it did without'); await look('without');
    await go({going: false, step: 'train', done: 0, total: 0, text: '已停止。', results, scenes, next: 'try'}); await side('pick'); await p.until(`${notes}.join()===',,沒有畫成，按「試畫比較」補畫'&&${text('#trainGo')}==='試畫比較'`, 'nothing comes by itself any more, and there is a button for it'); await look('empty-end');
    await p.run(`window.run=null`); await p.until(`document.querySelector('#trainLive').hidden&&!document.querySelector('#trainGo').hidden`, 'it is over');
    // Whoever does something else meanwhile hears of the end, but not of a stop, and not while the page is in front.
    await p.run(`(()=>{window.told=[];window.Notification=class{static permission='granted';constructor(title,{body,tag,renotify}){told.push(title+'：'+body+(tag&&!renotify?' (without a sound)':''));window.newest=this;}close(){}};
      window.front=false;document.hasFocus=()=>front;const real=window.fetch;window.fetch=async(u,...r)=>u==='/api/training'&&window.list?Response.json({styles:[{name:'厚塗人物',pictures:2,bytes:1}],...window.list}):real(u,...r);})()`);
    // Windows waits for a restart. The window says so beside the button, and the button works.
    assert.equal(await p.run(shown('#trainRestart')), false, 'nothing waits');
    const restart = 'Windows 更新後還沒重新開機，請先重新開機再開始。不然它可能在 3:00 到 9:00 之間自己重開，工作就會中斷。';
    await shut(); await p.run(`window.list=${JSON.stringify({running: null, last: null, restart})}`); await p.click('#artMenu summary'); await p.click('#trainOpen');
    await p.until(shown('#trainRestart'), 'a restart waits'); assert.equal(await read('#trainRestart'), restart); assert.equal(await p.run(`document.querySelector('#trainGo').disabled`), false);
    await tidy('a restart waits'); await look('restart'); await p.size(390, 844); await tidy('a restart waits, on a phone'); await look('restart-phone'); await p.size(1366, 768);
    // The pill leads back to the training, also while it only writes and the card says no more than that.
    await shut();
    await p.run(`(()=>{const real=window.fetch;window.fetch=async(u,...r)=>{const a=await real(u,...r);return u==='/api/gpu-status'&&window.card?Response.json({...await a.json(),lease:window.card}):a;};window.list={running:'厚塗人物',last:null};window.card={state:'busy',mine:true,environment:'main',task:'vision',label:'讀圖',seconds:57,waiting:[]};})()`);
    await p.until(`(metricsNext=0,void refreshHardware(),${isle.says}!=='顯卡空閒')`, 'the pill says that the card works'); await tidy('the pill of a training'); await look('pill');
    await isle.open(); await tidy('the page of a training'); await isle.press('train'); await p.until(`document.querySelector('#trainDialog').open&&document.querySelector('#trainChoice').value==='厚塗人物'`, 'the training that runs');
    await p.run(`window.card=null`);
    const ends = async last => {
      await p.run(`window.list={running:'厚塗人物',last:null};trainingRuns()`); await sleep(200);
      await p.run(`window.list={running:null,last:${JSON.stringify({name: '厚塗人物', step: 'train', failed: false, stopped: false, ...last})}}`); await sleep(250);
      return p.run(`told.splice(0)`);
    };
    await p.run(`window.list={running:null,last:null}`); await shut(); await sleep(200);
    assert.deepEqual(await ends({}), ['訓練完成：試畫也畫好了，可以挑一份。']);
    await p.run(`newest.onclick()`); await p.until(`document.querySelector('#trainDialog').open`, 'a click opens the training'); await shut();
    assert.deepEqual(await ends({failed: true}), ['訓練沒有完成：打開訓練頁看原因。']);
    assert.deepEqual(await ends({stopped: true}), [], 'whoever stopped it knows');
    await p.run(`window.front=true`); assert.deepEqual(await ends({}), [], 'the page is in front');
    // A training that was cut off goes on from there. When something changed since, the page says why it cannot.
    await p.run(`(()=>{window.list=null;window.rest={step:420,steps:1000,same:true,minutes:31};const real=window.fetch;window.sent=[];window.fetch=async(u,...r)=>{
      const at=decodeURIComponent(u);if(at.endsWith('/厚塗人物/run')){sent.push(JSON.parse(r[0].body));return real('/api/training/'+encodeURIComponent('厚塗人物'));}
      if(window.lacks&&at.endsWith('/needs'))return Response.json({needs:window.lacks});
      const a=await real(u,...r);if(!at.endsWith('/api/training/厚塗人物')||!a.ok)return a;return Response.json({...await a.json(),next:'train',rest:window.rest,...window.other});};})()`);
    await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(shown('#trainOnward'), 'it can go on');
    assert.deepEqual([await read('#trainOnward'), (await read('#trainGo')).slice(0, 4), await p.run(`document.querySelector('#trainGo').className`)], ['從第 420 步接著練 · 約 31 分鐘', '重新訓練', 'text-action']);
    assert.match(await read('#trainNote'), /^上次練到第 420 .+ 1000 步。接著練，前面的不用重來。$/); await tidy('a training that was cut off'); await look('rest');
    await p.size(390, 844); await tidy('going on, on a phone'); await look('rest-phone'); await p.size(1366, 768);
    // Another training is going on. Nobody looks then, so nothing is promised here.
    const missing = shown('#trainNeeds'); await p.until(missing); await p.run(`window.other={elsewhere:'別的'};trainingLook()`); await p.until(`!${missing}&&document.querySelector('#trainOnward').disabled`, 'the list waits too');
    await p.run(`window.other={};trainingLook()`); await p.until(`${missing}&&!document.querySelector('#trainOnward').disabled`, 'it is back');
    // Only the run can find out about an Ollama that it starts itself. That is neither green nor missing.
    await p.run(`window.lacks=[['ComfyUI','','yes',''],['寫描述的模型','Qwen4','unsure','Ollama 還沒啟動。']].map(([what,name,verdict,todo])=>({what,name,verdict,todo,link:''}));trainingLook()`);
    await said('#trainNeeds summary', '/^？ 有 1 項要開始之後才能確認$/'); assert.deepEqual(await p.run(`[document.querySelector('#trainNeeds').dataset.verdict,...[...document.querySelectorAll('#trainNeeds li')].map(li=>li.textContent)]`), ['unsure', '？寫描述的模型：Qwen4Ollama 還沒啟動。', '✓ComfyUI']);
    await p.click('#trainOnward'); await p.until(`sent.length===1`); assert.deepEqual(await p.run(`sent[0]`), {step: 'train', onward: true});
    await p.run(`window.rest.same=false`); await shut(); await p.click('#artMenu summary'); await p.click('#trainOpen');
    await said('#trainNote', '/改過了，所以不能從第 420 步接著練/'); assert.equal(await p.run(shown('#trainOnward')), false);
  },
  // A trial picture in the whole window: to another scene, to another result and beside the picture of the person, always at the same place.
  async trials() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(350); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `trials-${name}.png`)); } };
    const trials = await training('base.png', 'photo.png'), made = path.join(folder, 'trials'); for (const file of fs.readdirSync(made)) fs.copyFileSync(path.join(made, file), path.join(trials, file));
    const go = run => p.run(`window.run=${JSON.stringify(run)}`), pic = (steps, scene) => `${steps}-${scene}.jpg`, result = (steps, ...drawn) => ({file: steps ? `厚塗人物-v1-${steps}.safetensors` : null, steps, pictures: [0, 1, 2].map(n => drawn.includes(n) ? pic(steps, n) : null)});
    const scenes = ['一位少年，站在窗邊，光從左邊來', '一位老人在市場裡挑橘子，' + '後面的攤子掛著很多燈籠，'.repeat(12), '下雨的街道'].map((words, n) => ({words, text: null, file: n ? null : 'photo.png'}));
    const curve = Array.from({length: 100}, (_, i) => [(i + 1) * 10, .09 + .06 * Math.exp(-i / 12) + .008 * Math.sin(i * 2.3)]), all = [0, 1, 2];
    const drawn = (...list) => list.map(([steps, scene]) => [pic(steps, scene), steps, scene]);
    const run = {step: 'train', phase: 'train', version: 1, trying: 1000, done: 1000, total: 2000, left: 1300, after: 420, began: Date.now() / 1000 - 1200, text: '正在試畫第 1000 步這一份（2 / 3），畫完會接著練', curve, scenes, next: 'try',
      results: [result(0, ...all), result(500, ...all), result(1000, 0)], trials: drawn([1000, 0], [0, 2], [0, 1], [0, 0], [500, 2], [500, 1], [500, 0])};
    const photo = `document.querySelector('#trialPhoto')`, own = `document.querySelector('#trialOwn')`, frame = `document.querySelector('#trialFrame')`, title = text('#trialTitle'), isOpen = `document.querySelector('#trialDialog').open`, scrolled = `[...document.querySelectorAll('#trainDialog .style-editor')].find(e=>e.checkVisibility()).scrollTop`;
    const box = element => p.run(`(()=>{const r=${element}.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round)})()`), placed = `getComputedStyle(${photo}).transform`, steps = `[...document.querySelectorAll('#trialSteps button')].map(b=>(b.ariaPressed==='true'?'*':'')+b.textContent).join()`;
    // How many pixels of the window one pixel of a picture takes, and where the middle of the window lies on the picture, from 0 to 1.
    const seen = (img = photo) => p.run(`(()=>{const i=${img},f=i.parentElement,m=new DOMMatrix(getComputedStyle(i).transform),fit=Math.min(f.clientWidth/i.naturalWidth,f.clientHeight/i.naturalHeight),s=m.a*fit;return {scale:+s.toFixed(4),over:+m.a.toFixed(3),x:+(.5-m.e/(s*i.naturalWidth)).toFixed(3),y:+(.5-m.f/(s*i.naturalHeight)).toFixed(3)}})()`);
    const there = (name, file) => p.until(`${title}===${JSON.stringify(name)}&&!${photo}.hidden&&${photo}.naturalWidth>0&&${photo}.dataset.of.includes(${JSON.stringify(file)})&&${text('#trialState')}===''`, name);
    await go(run); await p.until(`document.querySelectorAll('#liveTrials img').length===7&&[...document.querySelectorAll('#liveTrials img')].every(i=>i.naturalWidth>0)`, 'what was drawn so far');
    // Nothing is cut off, whatever its shape is, and it is large enough to tell what is on it.
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#liveTrials img')].filter(i=>i.clientHeight<140||Math.abs(i.clientWidth/i.clientHeight/(i.naturalWidth/i.naturalHeight)-1)>.02).map(i=>i.alt)`), []);
    await tidy('the strip of a run'); await look('strip');
    // A press shows it in the whole window.
    const thumb = n => `#liveTrials figure:nth-child(${n}) button`; await p.run(`${scrolled}=30`); await p.click(thumb(1)); const was = await p.run(scrolled); assert.ok(was > 0);
    await there('第 1 題 · 1000 步', pic(1000, 0)); assert.deepEqual(await box(`document.querySelector('#trialDialog')`), [0, 0, 1366, 768]);
    const [x, y, w, h] = await box(frame); assert.ok(w > 1300 && h > 600, 'the picture has nearly all of it: ' + [w, h]); assert.deepEqual([(await seen()).over, await p.run(`document.querySelector('#trialZoom').value`)], [1, 'fit'], 'all of it can be seen');
    assert.deepEqual([await p.run(steps), await p.run(text('#trialAt')), await p.run(text('#trialWords')), await p.run(`document.activeElement.id`)], ['沒有訓練,500 步,*1000 步', '1 / 3', '考題：' + scenes[0].words, 'trialFrame']);
    await tidy('a trial picture in the whole window'); await weights('a trial picture'); await look('view');
    // Enlarged at one place, the other results show the same place.
    const wheel = (dx, dy, by) => p.send('Input.dispatchMouseEvent', {type: 'mouseWheel', x: x + w * dx, y: y + h * dy, deltaX: 0, deltaY: by}); for (let i = 0; i < 5; i++) await wheel(.55, .3, -160);
    await p.until(`document.querySelector('#trialZoom').value==='wheel'`); const near = await seen(), place = await p.run(placed); assert.ok(near.over > 2 && near.y < .45, 'it grows around the mouse: ' + JSON.stringify(near)); await look('near');
    await p.key('ArrowUp', 38); await there('第 1 題 · 500 步', pic(500, 0)); assert.equal(await p.run(placed), place, 'the same place'); await look('near-500'); await p.click('#trialSteps button'); await there('第 1 題 · 沒有訓練', pic(0, 0)); assert.equal(await p.run(placed), place);
    await p.key('ArrowUp', 38); assert.equal(await p.run(title), '第 1 題 · 沒有訓練', 'that was the first'); await p.key('ArrowDown', 40); await there('第 1 題 · 500 步', pic(500, 0)); assert.equal(await p.run(placed), place);
    // Between two that were loaded the old one stays until the new one is there. There is never an empty window.
    await p.run(`(()=>{window.empty=0;window.eye=setInterval(()=>{empty+=${photo}.hidden||!!${text('#trialState')};},4);})()`); for (let i = 0; i < 6; i++) { await p.key(i % 2 ? 'ArrowDown' : 'ArrowUp', i % 2 ? 40 : 38); await sleep(60); } assert.equal(await p.run(`(clearInterval(eye),empty)`), 0, 'nothing flickers');
    // Its own size, moved with the mouse and with Shift and the arrows. Another scene has another shape, but the scale stays.
    await p.pick('#trialZoom', '100'); assert.equal((await seen()).scale, 1, 'one pixel is one pixel'); const middle = [x + w / 2, y + h / 2], [before] = [await seen()];
    await p.drag(middle, [middle[0], middle[1] + 150]); const moved = await seen(); assert.ok(Math.abs((before.y - moved.y) * 1584 - 150) < 6, 'the picture follows the mouse: ' + JSON.stringify([before, moved]));
    await p.key('ArrowDown', 40, 8); assert.ok(Math.abs((moved.y - (await seen()).y) * 1584 - 24) < 6, 'and the keys'); assert.equal(await p.run(title), '第 1 題 · 500 步');
    await p.key('ArrowRight', 39); await there('第 2 題 · 500 步', pic(500, 1)); assert.equal((await seen()).scale, 1); assert.equal(await p.run(shown('#trialWays')), false, 'nobody has a picture of this one'); await tidy('a long description'); await look('own-size');
    await p.click('#trialNext'); await there('第 3 題 · 500 步', pic(500, 2)); assert.equal(await p.run(`document.querySelector('#trialNext').disabled`), true); await p.key('ArrowLeft', 37); await there('第 2 題 · 500 步', pic(500, 1)); // The button that had the focus is off, and the keys still work.
    // One that is not there yet says when it comes, and it comes by itself. A new result joins the line. What somebody looks at stays, with its place.
    await p.key('ArrowDown', 40); await p.until(`${title}==='第 2 題 · 1000 步'&&${photo}.hidden&&${text('#trialState')}==='正在畫這一份'`, 'not yet'); assert.equal(await p.run(`document.querySelectorAll('#trialSteps button')[2].getAttribute('aria-label')`), '1000 步（正在畫這一份）'); await tidy('a place without a picture'); await look('not-yet');
    await p.key('ArrowRight', 39); await p.until(`${title}==='第 3 題 · 1000 步'&&${text('#trialState')}==='正在畫這一份'`); await p.key('ArrowLeft', 37); await p.until(`${title}==='第 2 題 · 1000 步'`); await p.click('#trialSteps button:nth-child(3)');
    await go({...run, trying: null, results: [result(0, ...all), result(500, ...all), result(1000, 0, 1)]}); await there('第 2 題 · 1000 步', pic(1000, 1)); assert.equal((await seen()).scale, 1, 'at the scale of the others');
    const held = await p.run(placed); await go({...run, done: 1500, trying: 1500, results: [result(0, ...all), result(500, ...all), result(1000, 0, 1), result(1500)]}); await p.until(`${steps}==='沒有訓練,500 步,*1000 步,1500 步'`, 'one more');
    assert.deepEqual([await p.run(title), await p.run(placed), await p.run(`document.activeElement.textContent`), await p.run(`${photo}.dataset.of.endsWith('1000-1.jpg?of=trial')`)], ['第 2 題 · 1000 步', held, '1000 步', true], 'and nothing else changes');
    await p.key('ArrowRight', 39); await p.until(`${text('#trialState')}==='還沒畫，訓練完會自動補畫'`); await p.key('ArrowDown', 40); await p.until(`${text('#trialState')}==='正在畫這一份'`); await p.key('ArrowUp', 38); await p.key('ArrowLeft', 37); await there('第 2 題 · 1000 步', pic(1000, 1));
    // Beside the picture of the person. Their sizes differ, but the same thing is at the same place of both.
    await p.key('ArrowLeft', 37); await there('第 1 題 · 1000 步', pic(1000, 0)); await p.run(`document.querySelector('#trialZoom').value='fit';document.querySelector('#trialZoom').dispatchEvent(new Event('change'))`);
    await p.click('text=並排'); await p.until(`${own}.checkVisibility()&&${own}.naturalWidth===900`, 'both'); await sleep(100); const [left, right] = [await box(own + '.parentElement'), await box(frame)]; assert.ok(left[0] + left[2] <= right[0] && left[1] === right[1] && Math.abs(left[2] - right[2]) < 2, 'side by side: ' + [left, right]);
    await tidy('both of them'); await look('pair'); for (let i = 0; i < 4; i++) await p.send('Input.dispatchMouseEvent', {type: 'mouseWheel', x: left[0] + left[2] * .5, y: left[1] + left[3] * .25, deltaX: 0, deltaY: -160});
    const same = async why => { const [a, b] = [await seen(own), await seen()]; assert.ok(Math.abs(a.over / b.over - 1) < .01 && Math.abs(a.x - b.x) < .01 && Math.abs(a.y - b.y) < .01 && a.over > 1.5, why + ': ' + JSON.stringify([a, b])); };
    await same('both follow the mouse'); await look('pair-near'); await p.key('ArrowUp', 38); await there('第 1 題 · 500 步', pic(500, 0)); await same('and stay for another result');
    // One over the other, with a line between them that can be moved.
    await p.click('text=拉動比較'); await sleep(100); const area = await box(frame), at = share => [area[0] + area[2] * share, area[1] + area[3] / 2], over = share => p.run(`document.elementFromPoint(${at(share)}).closest('.image-preview-frame')?.id`);
    assert.deepEqual([await box(own + '.parentElement'), await over(.4), await over(.6)], [area, 'trialOwnFrame', 'trialFrame'], 'the picture of the person is on the left of it'); await same('at the same place');
    await tidy('one over the other'); await look('cut'); await p.send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: at(.5)[0], y: at(.5)[1]}); await p.drag(at(.5), at(.3));
    const line = `Number(document.querySelector('#trialCut').ariaValueNow)`; assert.equal(await p.run(line), 30); assert.deepEqual([await over(.25), await over(.4)], ['trialOwnFrame', 'trialFrame']); await p.key('ArrowRight', 39); assert.deepEqual([await p.run(line), await p.run(title)], [32, '第 1 題 · 500 步'], 'on the line the keys move the line');
    await p.key('ArrowDown', 40); await there('第 1 題 · 1000 步', pic(1000, 0)); await p.click('#trialNext'); await there('第 2 題 · 1000 步', pic(1000, 1)); assert.equal(await p.run(`document.querySelector('#trialStage').dataset.way`), 'one'); await p.key('ArrowLeft', 37); await there('第 1 題 · 1000 步', pic(1000, 0)); assert.deepEqual([await p.run(`document.querySelector('#trialStage').dataset.way`), await p.run(line)], ['cut', 32], 'as it was before');
    await p.key('ArrowDown', 40); await p.until(`${text('#trialState')}==='正在畫這一份'&&document.querySelector('#trialStage').dataset.way==='pair'&&${own}.checkVisibility()`, 'nothing to lay over it yet'); await p.key('ArrowUp', 38);
    // Escape closes the view alone. The page is where it was, and so is the focus.
    await p.key('Escape', 27); await p.until(`!${isOpen}`); assert.deepEqual([await p.run(`document.querySelector('#trainDialog').open`), await p.run(`document.activeElement===document.querySelector('${thumb(1)}')`), await p.run(scrolled)], [true, true, was]);
    await p.until(`!${photo}.hasAttribute('src')&&!${own}.hasAttribute('src')`, 'it holds no picture any more');
    // The pictures below open the same view, beside the picture of the person, at the result that is shown there.
    await side('pick'); await p.click('#trainVersions label:nth-child(2)'); await p.click('#trainScenes figure:nth-child(1) button'); await there('第 1 題 · 500 步', pic(500, 0)); assert.deepEqual([await p.run(`document.querySelector('#trialStage').dataset.way`), (await seen()).over], ['pair', 1], 'from the beginning again');
    const lower = await p.run(scrolled); await p.key('ArrowDown', 40); await there('第 1 題 · 1000 步', pic(1000, 0)); await p.click('#trialDialog .image-preview-close'); await p.until(`!${isOpen}`);
    assert.deepEqual([await p.run(`document.activeElement===document.querySelector('#trainScenes button')`), await p.run(scrolled), await p.run(text('#trainUse'))], [true, lower, '用 500 步這份'], 'looking chooses nothing');
    for (const type of ['keyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', {type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? {text: '\r'} : {})}); await p.until(isOpen, 'with the keys'); await p.key('Escape', 27); await p.until(`!${isOpen}`);
    // While somebody looks, the picture that they pressed leaves the strip, and another training begins with a list of its own.
    await side('run'); await p.click(thumb(7)); await there('第 1 題 · 500 步', pic(500, 0)); await go({...run, version: 2, done: 500, trying: 500, results: [result(0, ...all), {...result(700, 0), file: '厚塗人物-v2-700.safetensors'}], trials: drawn([700, 0])});
    await p.until(`${steps}==='沒有訓練,700 步'`); assert.deepEqual([await p.run(title), await p.run(shown('#trialPhoto'))], ['第 1 題 · 500 步', true], 'the picture stays'); await p.key('ArrowDown', 40); await there('第 1 題 · 沒有訓練', pic(0, 0));
    await p.key('Escape', 27); await p.until(`!${isOpen}&&document.activeElement===document.querySelector('${thumb(1)}')`, 'the focus has somewhere to go');
    // One that cannot be read says so, and comes when it is there after all.
    fs.renameSync(path.join(trials, pic(700, 0)), path.join(trials, 'away')); await p.run(`document.querySelector('${thumb(1)}').click()`); await p.until(`/^無法載入圖片/.test(${text('#trialState')})&&${photo}.hidden`); await look('missing'); fs.renameSync(path.join(trials, 'away'), path.join(trials, pic(700, 0))); await there('第 1 題 · 700 步', pic(700, 0));
    assert.ok(p.problems.splice(0).every(line => /404/.test(line)), 'the browser logs nothing else'); await p.key('Escape', 27); await p.until(`!${isOpen}`);
  },
  // The same on a phone, with fingers.
  async fingers() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(350); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `trials-${name}.png`)); } };
    const trials = await training('base.png', 'photo.png'), made = path.join(folder, 'trials'); for (const file of fs.readdirSync(made)) fs.copyFileSync(path.join(made, file), path.join(trials, file));
    const result = steps => ({file: steps ? `厚塗人物-v1-${steps}.safetensors` : null, steps, pictures: [0, 1, 2].map(n => `${steps}-${n}.jpg`)}), title = text('#trialTitle'), photo = `document.querySelector('#trialPhoto')`, zoom = `document.querySelector('#trialZoom').value`, isOpen = `document.querySelector('#trialDialog').open`;
    const scenes = ['一位少年，站在窗邊，光從左邊來', '一位老人在市場裡挑橘子，' + '後面的攤子掛著很多燈籠，'.repeat(12), '下雨的街道'].map((words, n) => ({words, text: null, file: n ? null : 'photo.png'}));
    await p.run(`window.run=${JSON.stringify({step: 'train', phase: 'train', version: 1, trying: null, done: 1100, total: 2000, left: 1300, after: 420, began: Date.now() / 1000 - 1200, text: '正在訓練', curve: [], scenes, next: 'try', results: [0, 500, 1000].map(result), trials: [1000, 500].flatMap(steps => [2, 1, 0].map(n => [`${steps}-${n}.jpg`, steps, n]))})}`);
    await p.size(390, 844); await p.touch(true); await p.until(`document.querySelectorAll('#liveTrials img').length===6&&[...document.querySelectorAll('#liveTrials img')].every(i=>i.naturalWidth>0)`); await tidy('the strip on a phone'); await look('strip-phone');
    const touch = (type, ...points) => p.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y], id) => ({x, y, id}))});
    const tap = at => Promise.all([touch('touchStart', at), touch('touchEnd')]); // At once, or it is a long press on a busy computer.
    const wipe = async (from, to) => { await touch('touchStart', from); for (let i = 1; i <= 6; i++) await touch('touchMove', from.map((v, k) => v + (to[k] - v) * i / 6)); await touch('touchEnd'); };
    const there = name => p.until(`${title}===${JSON.stringify(name)}&&!${photo}.hidden&&${photo}.naturalWidth>0`, name), placed = `getComputedStyle(${photo}).transform`, grown = () => p.run(`new DOMMatrix(${placed}).a`);
    const thumb = await p.run(`(()=>{const e=document.querySelector('#liveTrials figure:nth-child(3) button');e.scrollIntoView({inline:'center',block:'nearest'});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
    await tap(thumb); await there('第 1 題 · 1000 步'); assert.deepEqual(await p.run(`(r=>[r.width,r.height])(document.querySelector('#trialDialog').getBoundingClientRect())`), [390, 844]); await tidy('a trial picture on a phone'); await look('view-phone');
    // To the side is another scene, up and down another result.
    await wipe([300, 400], [120, 410]); await there('第 2 題 · 1000 步'); await tidy('a long description on a phone'); await look('scene-phone'); await wipe([200, 300], [190, 480]); await there('第 2 題 · 500 步'); await wipe([200, 480], [190, 300]); await there('第 2 題 · 1000 步'); await wipe([120, 400], [300, 410]); await there('第 1 題 · 1000 步');
    await wipe([200, 400], [215, 410]); assert.equal(await p.run(title), '第 1 題 · 1000 步', 'a finger that hardly moves turns nothing');
    const middle = e => p.run(`(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector('${e}').getBoundingClientRect())`), next = await middle('#trialNext'); await wipe([200, 300], [190, 480]); await tap(next); await there('第 2 題 · 500 步'); await wipe([120, 400], [300, 410]); await tap(await middle('#trialSteps button:nth-child(3)')); await there('第 1 題 · 1000 步'); // A button hears a press right after it.
    for (const want of ['100', 'fit']) { await sleep(400); await tap([195, 400]); await sleep(60); await tap([195, 400]); await p.until(`${zoom}==='${want}'`, 'two presses: ' + want); } assert.equal(await p.run(title), '第 1 題 · 1000 步');
    // Two fingers enlarge it where they are. After that one finger moves it, and the buttons keep the place.
    await touch('touchStart', [180, 400], [220, 400]); for (let i = 1; i <= 8; i++) await touch('touchMove', [180 - i * 8, 400 - i * 5], [220 + i * 8, 400 + i * 5]); await touch('touchEnd'); const large = await grown(); assert.ok(large > 3 && large < 5, 'as far as the fingers went apart: ' + large); assert.equal(await p.run(title), '第 1 題 · 1000 步');
    const before = await p.run(placed); await wipe([200, 400], [120, 380]); const place = await p.run(placed), [a, b] = await p.run(`${JSON.stringify([before, place])}.map(t=>new DOMMatrix(t)).map(m=>[m.e,m.f])`); assert.ok(Math.abs(b[0] - a[0] + 80) < 3 && Math.abs(b[1] - a[1] + 20) < 3, 'it follows the finger: ' + [a, b]); assert.equal(await p.run(title), '第 1 題 · 1000 步', 'and nothing is turned'); await look('near-phone');
    await p.click('#trialSteps button:nth-child(2)'); await there('第 1 題 · 500 步'); assert.equal(await p.run(placed), place, 'the same place'); await look('near-500-phone');
    await touch('touchStart', [100, 300], [300, 500]); for (let i = 1; i <= 8; i++) await touch('touchMove', [100 + i * 11, 300 + i * 11], [300 - i * 11, 500 - i * 11]); await touch('touchEnd'); assert.deepEqual([await grown(), await p.run(zoom)], [1, 'fit'], 'and back to all of it'); await wipe([300, 400], [120, 410]); await there('第 2 題 · 500 步'); await wipe([120, 400], [300, 410]); await there('第 1 題 · 500 步');
    // Beside the picture of the person: one above the other here, and beside it when the phone is turned.
    const boxes = () => p.run(`['#trialOwnFrame','#trialFrame'].map(id=>document.querySelector(id).getBoundingClientRect()).map(r=>[r.x,r.y,r.right,r.bottom].map(Math.round))`);
    await p.click('text=並排'); await sleep(100); let [mine, theirs] = await boxes(); assert.ok(mine[3] <= theirs[1] && mine[0] === theirs[0], 'one above the other: ' + [mine, theirs]); await tidy('both on a phone'); await look('pair-phone');
    await p.size(844, 390); await sleep(100); [mine, theirs] = await boxes(); assert.ok(mine[2] <= theirs[0] && mine[1] === theirs[1] && mine[3] - mine[1] > 200, 'side by side: ' + [mine, theirs]); await tidy('both on a phone that is turned'); await look('pair-turned'); await p.size(390, 844);
    await p.click('text=拉動比較'); await sleep(100); [mine] = await boxes(); const line = `Number(document.querySelector('#trialCut').ariaValueNow)`; await tidy('one over the other on a phone'); await wipe([195, 400], [100, 420]); assert.ok(Math.abs(await p.run(line) - (100 - mine[0]) / (mine[2] - mine[0]) * 100) < 2, 'the line follows the finger'); assert.equal(await p.run(title), '第 1 題 · 500 步', 'without turning'); await look('cut-phone');
    await wipe([100, 420], [195, 400]); await tap(await middle('#trialDialog .image-preview-close')); await p.until(`!${isOpen}&&document.querySelector('#trainDialog').open`);
  },
  async sharp() {
    // A phone sees a picture with as many pixels as its screen has. Enlarged it is the picture itself, and so it is for the download, 對照 and the area.
    const src = id => p.run(`document.querySelector('${id}').getAttribute('src')`), big = '#imagePreviewPhoto', wide = id => p.run(`document.querySelector('${id}').naturalWidth`);
    await make('a red fox'); await p.run('prompt.blur()'); await sleep(300); await p.click('#canvasEdit'); await make('make it green'); await p.run('prompt.blur()'); await sleep(300);
    const [last, first] = await p.run('data.jobs.map(j=>j.result.url)'), size = await p.run('data.jobs[0].result.size'), small = last.replace('/image/', '/api/thumb/') + '?w=';
    assert.equal(await src('#canvasPhoto'), last, 'a desk shows all of it');
    for (const [w, h, dots] of [[390, 844, 1], [390, 844, 2], [844, 390, 2]]) {
      const at = `${w}x${h} at ${dots}`; await p.phone(w, h); await p.send('Emulation.setDeviceMetricsOverride', {width: w, height: h, screenWidth: w, screenHeight: h, deviceScaleFactor: dots, mobile: true});
      await p.go(HOME); await p.until('data.jobs.length===2'); await p.run('studio.show(data.jobs[0])');
      const need = Math.min(w, h * size[0] / size[1]) * dots; await p.until(`(i=>i.getAttribute('src').startsWith('${small}')&&i.complete&&i.naturalWidth>=${Math.min(need, size[0])})(document.querySelector('#canvasPhoto'))`, 'enough for the screen: ' + at).catch(async e => { throw Error(e.message + ', but there is ' + await p.run(`(i=>[i.getAttribute('src'),i.complete,i.naturalWidth,narrow.matches,screen.width,devicePixelRatio].join())(document.querySelector('#canvasPhoto'))`)); });
      assert.equal(await p.run(text('#canvasSize')), size.join(' × '), 'it says how large the picture is, not what is shown');
      assert.deepEqual(await p.run(`performance.getEntriesByType('resource').map(e=>new URL(e.name).pathname).filter(u=>/^\\/(image|reference)\\//.test(u))`), [], 'and nothing on the page has loaded an original: ' + at);
      await p.run(`document.querySelector('#canvasLarge').click()`); await p.until(`imagePreview.open&&document.querySelector('${big}').getAttribute('src').startsWith('${small}')&&!document.querySelector('${big}').hidden`, 'the large view too: ' + at); assert.ok(await wide(big) >= Math.min(need, size[0]));
      assert.equal(await p.run(`new URL(document.querySelector('#imagePreviewOriginal').href).pathname`), last, 'the original is the original');
      await p.pick('#previewZoom', '200'); await p.until(`document.querySelector('${big}').getAttribute('src')==='${last}'&&document.querySelector('${big}').naturalWidth===${size[0]}`, 'enlarged it is the picture itself: ' + at);
      await p.key('Escape', 27); await p.until('!imagePreview.open'); assert.ok((await src('#canvasPhoto')).startsWith(small));
    }
    // The original does not come: the smaller one stays, it is said, and the next time is another try.
    const stands = `!document.querySelector('${big}').hidden&&document.querySelector('${big}').naturalWidth>0`; await p.send('Network.enable'); await p.send('Network.setBlockedURLs', {urls: ['*' + last]});
    await p.run(`document.querySelector('#canvasLarge').click()`); await p.until(`imagePreview.open&&${stands}`); await p.pick('#previewZoom', '200'); await p.until(`/^無法載入原圖/.test(${text('#toastText')})`); assert.equal(await p.run(stands), true, 'the smaller one stays');
    await p.send('Network.setBlockedURLs', {urls: []}); await p.pick('#previewZoom', '100'); await p.until(`document.querySelector('${big}').getAttribute('src')==='${last}'&&${stands}`, 'the next try brings it'); await p.key('Escape', 27); await p.until('!imagePreview.open');
    // The one for the screen does not come: the picture itself is shown, on the canvas and large.
    await p.send('Network.setBlockedURLs', {urls: ['*' + small + '*']}); await p.run(`studio.source();views.clear();studio.show(data.jobs[1])`); await p.until(`document.querySelector('#canvasPhoto').naturalWidth>0`); await p.run('studio.show(data.jobs[0])');
    await p.until(`document.querySelector('#canvasPhoto').getAttribute('src')==='${last}'&&${shown('#canvasPhoto')}`, 'the canvas shows it all the same'); await p.run(`document.querySelector('#canvasLarge').click()`); await p.until(`imagePreview.open&&document.querySelector('${big}').getAttribute('src')==='${last}'&&${stands}`, 'and so does the large view');
    await p.send('Network.setBlockedURLs', {urls: []}); await p.key('Escape', 27); await p.until('!imagePreview.open'); await p.go(HOME); await p.until('data.jobs.length===2'); await p.run('studio.show(data.jobs[0])'); await p.until(`${shown('#canvasPhoto')}&&document.querySelector('#canvasPhoto').getAttribute('src').startsWith('${small}')`);
    // Nothing of the next one comes. The one before it does not stand there under its name, and neither does it when the phone is turned meanwhile.
    const at = `document.querySelector('${big}')`, turn = (w, h) => p.send('Emulation.setDeviceMetricsOverride', {width: w, height: h, screenWidth: w, screenHeight: h, deviceScaleFactor: 2, mobile: true}), latency = ms => p.send('Network.emulateNetworkConditions', {offline: false, latency: ms, downloadThroughput: -1, uploadThroughput: -1});
    await p.run(`document.querySelector('#canvasLarge').click()`); await p.until(`imagePreview.open&&${stands}`); await p.send('Network.setBlockedURLs', {urls: ['*/image/*', '*/api/thumb/*']}); await p.run('views.clear();turnPreview(1)');
    await p.until(`/^無法載入原圖/.test(${text('#imagePreviewState')})&&${shown('#imagePreviewState')}`, 'it says that there is none'); assert.deepEqual(await p.run(`[previewJob.id===data.jobs[1].id,${at}.hidden]`), [true, true]); await p.send('Network.setBlockedURLs', {urls: []}); await p.run('turnPreview(-1)'); await p.until(stands, 'the line is there again');
    await latency(1200); await p.run('views.clear();turnPreview(1)'); await sleep(100); await turn(390, 844); await sleep(400); assert.equal(await p.run(`${at}.hidden||${at}.currentSrc.includes(data.jobs[1].id)`), true, 'turned while it was on its way'); await latency(0); await p.until(`${stands}&&${at}.currentSrc.includes(data.jobs[1].id)`, 'then it comes'); await p.run('turnPreview(-1)'); await p.until(stands);
    await turn(844, 390); await p.key('Escape', 27); await p.until(`!imagePreview.open&&${shown('#canvasPhoto')}`); await sleep(200);
    // A window that is as narrow as a phone has a wheel. On the canvas the picture itself comes as well, and nothing jumps when it does.
    const [cx, cy] = await p.run(`(()=>{const r=document.querySelector('#canvasFrame').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];})()`), drawn = () => p.run(`document.querySelector('#canvasPhoto').getBoundingClientRect().width`);
    await p.send('Input.dispatchMouseEvent', {type: 'mouseWheel', x: cx, y: cy, deltaX: 0, deltaY: -150}); await p.until(`document.querySelector('#canvasZoom').value==='wheel'`); const large = await drawn();
    await p.until(`document.querySelector('#canvasPhoto').getAttribute('src')==='${last}'`, 'the canvas has the picture itself'); await sleep(200); assert.ok(Math.abs(await drawn() - large) < 1, 'and it is as large as before'); assert.equal(await p.run(text('#canvasSize')), size.join(' × '));
    await p.run(`document.querySelector('#canvasCompare').click()`); await p.until(`document.querySelector('#compareDialog').open&&!document.querySelector('#compareAfter').hidden`);
    assert.deepEqual(await p.run(`['compareBefore','compareAfter'].map(id=>new URL(document.getElementById(id).src).pathname.split('/')[1])`), ['reference', 'image'], 'compared are the files themselves'); await p.key('Escape', 27);
    // The base picture beside the words is small. What is sent and what is painted on is not.
    assert.equal(await p.run('slots[0].url'), last); assert.ok((await src('#thumb1')).startsWith(small)); assert.deepEqual(await p.run('baseSize()'), size);
    await p.size(1366, 768); await p.until(`document.querySelector('#canvasPhoto').getAttribute('src')==='${last}'`, 'on a desk again'); assert.ok(first);
    // With a mouse a narrow window has the picture itself too, for the menu of the browser saves what stands there.
    await p.touch(false); await p.size(700, 900); await p.go(HOME); await p.until('data.jobs.length===2'); await p.run('studio.show(data.jobs[0])'); await p.until(shown('#canvasPhoto')); assert.deepEqual([await p.run('narrow.matches'), await src('#canvasPhoto')], [true, last]);
    // What is deleted for good goes out of the memory of the page.
    const held = `[...views.keys()].some(src=>src.includes(gone))`; await p.size(1366, 768); await p.run('window.gone=data.jobs[1].id;studio.show(data.jobs[1])'); await p.until(held, 'it was shown'); await p.run('void archiveNow([gone],true)'); await p.until('!archiving'); assert.equal(await p.run(held), true);
    await p.run(`fetch('/api/trash/purge',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({mode:'all',revision:data.trash_revision,confirm:true,delete_owned_png:true})}).then(r=>r.json())`); await p.until('!data.trash.length', 'deleted for good'); assert.equal(await p.run(held), false);
  },
  async leaves() {
    // A short pull closes the settings. The picture has its new size at once, and what lies behind the styles is not seen on the way.
    await make('a red fox'); await p.run('prompt.blur()'); await p.phone(390, 844); await p.go(HOME); await p.until('data.jobs.length===1'); await p.touch(true);
    const {touch} = fingersOf(p), middle = async (id, down) => { const [x, y] = await p.run(`(r=>[r.x+r.width/2,r.y])(document.querySelector('${id}').getBoundingClientRect())`); return [x, y + down]; };
    const pull = async (from, far, ms = 16) => { await touch('touchStart', from); for (let i = 1; i <= 8; i++) { await touch('touchMove', [from[0], from[1] + far * i / 8]); await sleep(ms); } await touch('touchEnd'); };
    const watch = () => p.run(`{window.frames=[];window.look=true;const box=s=>{const e=document.querySelector(s);if(!e?.checkVisibility({visibilityProperty:true}))return 0;const r=e.getBoundingClientRect();return Math.round(r.width);};(function each(){if(!look)return;frames.push([Math.round(performance.now()),box('#homeRow'),box('#canvasPhoto'),box('#shapeBox'),Math.round(document.querySelector('#form').getBoundingClientRect().height)${process.env.NOCTQ_TRACE ? ",(e=>[e.hidden,getComputedStyle(e).display,getComputedStyle(e).visibility,Math.round(e.getBoundingClientRect().width),document.querySelector('#canvasSurface').clientWidth,document.querySelector('#canvasSurface').clientHeight,document.querySelector('#desktop').className].join('/'))(document.querySelector('#homeRow'))" : ''}]);requestAnimationFrame(each);})();}`);
    for (const name of ['new', 'edit']) {
      if (name === 'edit') { await p.click('#homeAll'); await p.click('#canvasEdit'); await p.until('studio.making()'); } await p.run('prompt.blur()'); await sleep(300);
      for (const [what, open, box] of [['settings', '#setOpen', '#setBox'], ...name === 'new' ? [['styles', '#homeArt', '#artMenu>.sheet']] : []]) {
        await p.click(open); await p.until(shown(box)); await sleep(350); await watch(); await pull(await middle(box, 20), 90, 24); await p.until(`!${shown(box)}`, `a pull of 90 points closes it: ${name}, ${what}`); await sleep(500);
        const frames = await p.run('look=false,frames'); if (process.env.NOCTQ_TRACE) console.error('TRACE ' + name + ' ' + what + ' ' + JSON.stringify(frames.filter((f, i, all) => !i || String(f.slice(1)) !== String(all[i - 1].slice(1)))));
        if (what === 'styles') assert.ok(frames.every(f => !f[3]), 'the settings behind the styles are not seen: ' + name);
        for (const k of [1, 2]) { const seen = [...new Set(frames.map(f => f[k]))]; assert.ok(seen.every((w, i) => !i || w >= seen[i - 1]), `it never gets smaller on the way: ${name}, ${what}, ${seen}`); }
      }
      if (name === 'edit') { await p.key('Escape', 27); await p.until('!studio.making()'); }
    }
  },
  async brief() {
    // While a picture is drawn, the server says only which step it is at. The page shows that, and all of the list comes when something else has changed.
    await make('a red fox'); await control({steps_delay: .5});
    await p.run(`{const real=window.fetch;window.heard=[];window.fetch=async(a,o)=>{const r=await real(a,o);if(a==='/api/jobs'&&!o?.method&&r.status===200){const t=await r.clone().text();heard.push([Object.keys(JSON.parse(t)).join(),t.length]);}return r;};}`);
    const alone = `heard.filter(([keys])=>keys==='steps')`, counted = text('#isleStep'), now = `data.jobs.find(j=>j.id===data.active)`;
    await send('a green teapot'); await p.until(`${alone}.length>1&&/\\d+ ?\\/ ?\\d+/.test(${counted})`, 'the steps come alone'); assert.equal(await p.run(`${alone}.every(([,n])=>n<1000)`), true);
    const step = await p.run(counted), had = await p.run('heard.length'); await p.until(`${counted}!==${JSON.stringify(step)}&&heard.slice(${had}).some(([keys])=>keys==='steps')`, 'and are shown'); assert.match(await p.run(`${now}.prompt`), /^a green teapot/, 'the rest of it stays');
    // A page that does not have this picture asks for all of the list, and so does one that wants it anew.
    await p.run(`data.jobs=data.jobs.filter(j=>j.id!==data.active)`); await p.until(`!!${now}`, 'the picture is there again'); await p.run(`studio.show(${now})`);
    const before = await p.run('heard.length'); await p.run('listingTag=null;listingBody=null;void poll()'); await p.until(`heard.slice(${before}).some(([keys])=>keys!=='steps')`, 'all of it on request');
    await control({steps_delay: .01}); await p.until(finished(2), 'the picture is done'); await p.until(`${shown('#canvasPhoto')}&&!${shown('#canvasWaiting')}&&studio.current()===data.jobs[0].id&&!data.active`, 'and is on the canvas'); assert.equal(await p.run('data.jobs.length'), 2);
  },
  async quick() {
    // What a press does shows at once, however slow the line is. The next press waits for nothing, and all of it is taken back when the server says no.
    for (const words of ['a red fox', 'a green teapot', 'a stone bridge', 'a small boat']) await make(words);
    await p.run(`{const real=window.fetch;window.slow=0;window.refuse=false;window.verdicts=[];window.hang=false;window.fetch=async(a,o)=>{if(o?.method==='POST'){if(window.hang)return new Promise((_,bad)=>o.signal?.addEventListener('abort',()=>bad(o.signal.reason)));await new Promise(r=>setTimeout(r,window.slow));if(verdicts.length&&/archive|star/.test(a)?verdicts.shift():window.refuse)return Response.json({error:'測試說不行。'},{status:503});}return real(a,o);};}`); // verdicts: whether it refuses the next ones, in their order
    const [a, b, c, d] = await p.run('data.jobs.map(j=>j.id)'), now = `[data.jobs.map(j=>j.id),document.querySelectorAll('#reel .tile-slot').length]`, still = () => p.until('!archiving', 'the server has answered'), said = text('#toastText');
    await p.run('slow=1200');
    assert.deepEqual(await p.run(`(()=>{void archiveNow(['${b}'],true);void archiveNow(['${c}'],true);return ${now};})()`), [[a, d], 2], 'two, one straight after the other');
    await still(); assert.deepEqual(await p.run(now), [[a, d], 2]); assert.deepEqual(await p.run('data.trash.map(j=>j.id).sort()'), [b, c].sort());
    // Undo, while the server has not even heard of it. It brings back this one and not the one before.
    assert.deepEqual(await p.run(`(()=>{void archiveNow(['${d}'],true);const gone=${now};void undoArchive();return gone;})()`), [[a], 1]);
    await still(); assert.deepEqual(await p.run(now), [[a, d], 2], 'only the last one came back'); assert.match(await p.run(said), /^已復原 1 筆/);
    // The server says no.
    await p.run('slow=300;refuse=true'); assert.deepEqual(await p.run(`(()=>{void archiveNow(['${d}'],true);return ${now};})()`), [[a], 1]);
    await still(); assert.deepEqual(await p.run(now), [[a, d], 2], 'it is back in its place'); assert.match(await p.run(said), /^變更沒有完成。/);
    assert.equal(await p.run(`(()=>{void toggleStar(data.jobs[1]);return data.jobs[1].starred;})()`), true); await p.until(`!data.jobs[1].starred&&/測試說不行/.test(${said})`, 'the star is taken back');
    await p.run('refuse=false'); await p.run(`void archiveNow(['${a}'],true)`); await still(); await p.run('refuse=true');
    assert.deepEqual(await p.run(`(()=>{void undoArchive();return archiving;})()`), true); await p.until(`${now}[0].length===2`, 'it is seen before the answer'); await still(); assert.deepEqual(await p.run(now), [[d], 1], 'and stays in the trash'); assert.match(await p.run(said), /^復原沒有完成。/);
    await p.run('refuse=false;slow=0;listingTag=null;void poll()'); await p.until(`data.trash.length===3`); assert.deepEqual(await p.run(now), [[d], 1], 'the server says the same');
    // All four again. A star that was pressed twice and refused twice is as it was before, and so is one that nobody answers.
    const post = (path, body) => p.run(`fetch('/api/${path}',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(${JSON.stringify(body)})}).then(r=>r.json())`), anew = 'listingTag=null;listingBody=null;void poll()';
    await post('archive', {ids: [a, b, c], archive: false}); await p.run(anew); await p.until('data.jobs.length===4');
    const star = `data.jobs.find(j=>j.id==='${a}').starred`, twice = `(()=>{const j=()=>data.jobs.find(j=>j.id==='${a}'),seen=[];for(let i=0;i<2;i++){void toggleStar(j());seen.push(j().starred);}return seen;})()`, answered = () => p.until('!starring.size', 'every press on the star has its answer'), kept = () => p.run(`fetch('/api/jobs').then(r=>r.json()).then(d=>!!d.jobs.find(j=>j.id==='${a}').starred)`);
    await p.run('slow=300;verdicts=[true,true]'); assert.deepEqual(await p.run(twice), [true, false]); await answered(); assert.deepEqual([await p.run(star), await kept()], [false, false], 'both were refused');
    await p.run('verdicts=[false,true]'); await p.run(twice); await answered(); assert.deepEqual([await p.run(star), await kept()], [true, true], 'only the second was refused'); await p.run(`void toggleStar(data.jobs.find(j=>j.id==='${a}'))`); await answered();
    await p.run('slow=1500'); assert.equal(await p.run(`(async()=>{void toggleStar(data.jobs.find(j=>j.id==='${a}'));listingTag=null;listingBody=null;await poll();return ${star};})()`), true, 'a list that comes before the answer does not take it back'); await answered(); assert.deepEqual([await p.run(star), await kept()], [true, true]);
    await p.run(`{const real=AbortSignal.timeout.bind(AbortSignal);AbortSignal.timeout=ms=>real(ms===12000?300:ms);window.usual=()=>{AbortSignal.timeout=real;};}hang=true;void toggleStar(data.jobs.find(j=>j.id==='${a}'))`); assert.equal(await p.run(star), false); await p.until(`${star}&&/^等候工作台回應逾時。/.test(${said})`, 'nobody answers, and it says so'); await p.run('hang=false;slow=0;usual();hideToast()');
    // Large: the second press takes back the first one, also when a new list has come since it was opened.
    await p.run(`studio.show(data.jobs.find(j=>j.id==='${a}'))`); await p.until(`${shown('#canvasPhoto')}&&!document.querySelector('#canvasLarge').disabled`); await p.click('#canvasLarge'); await p.until('imagePreview.open'); await p.run(anew); await p.until(`data.jobs.find(j=>j.id==='${a}')!==previewJob`, 'a new list');
    await p.run(`slow=300;{const b=document.querySelector('#previewStar');b.click();b.click();}`); await answered(); assert.deepEqual([await p.run(star), await kept(), await p.run(`document.querySelector('#previewStar').ariaPressed`)], [true, true, 'true'], 'off and on again'); await p.key('Escape', 27); await p.until('!imagePreview.open');
    // The first of three is refused. That stays on the screen, whatever goes well behind it. Somebody who goes on later has read it.
    const failed = `document.querySelector('#toast').classList.contains('failed')&&${shown('#toast')}`, throwAway = (...ids) => p.run(`{${ids.map(id => `void archiveNow(['${id}'],true);`).join('')}}`);
    await p.run('slow=250;verdicts=[true]'); await throwAway(b, c); await p.until(failed, 'it is said'); await throwAway(d); await still(); assert.deepEqual(await p.run(now), [[a, b], 2]); assert.equal(await p.run(failed), true, 'and stays'); assert.match(await p.run(said), /^變更沒有完成。/);
    await sleep(1600); await throwAway(b); assert.match(await p.run(said), /^已移到垃圾桶 1 筆/); await still(); assert.match(await p.run(said), /^已移到垃圾桶 1 筆/);
    // It is thrown away again while its undo is on its way: it never comes back for a moment.
    await p.run('slow=500;void undoArchive()'); await p.until('data.jobs.length===2', 'the undo is seen'); await throwAway(b); assert.deepEqual(await p.run(`new Promise(done=>{const seen=new Set();(function look(){seen.add(data.jobs.map(j=>j.id).join());if(archiving)requestAnimationFrame(look);else done([...seen]);})();})`), [a], 'it is away all the time');
    await post('archive', {ids: [b, c, d], archive: false}); await p.run('slow=0;' + anew); await p.until('data.jobs.length===4');
    // A key that is held takes one picture.
    const enter = async (repeats = 0) => { for (let i = 0; i <= repeats; i++) { await p.send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', autoRepeat: i > 0}); await sleep(i ? 60 : 300); } await p.send('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13}); };
    await p.run(`studio.show(data.jobs[0])`); await p.until(shown('#canvasDrop')); await p.run(`document.querySelector('#canvasDrop').focus()`); await enter(5); await still(); assert.equal(await p.run('data.jobs.length'), 3, 'one of them'); await p.run('void undoArchive()'); await still(); assert.equal(await p.run('data.jobs.length'), 4);
    // By the keyboard in the library: it is said once, and after a refusal the keyboard is at the same picture.
    await p.click('#historyToggle'); await p.until(shown('#jobs .job')); const row = `document.activeElement.closest('.job')?.id??document.activeElement.id`, on = id => p.run(`document.querySelector('#job-${id} .archive-row').focus()`);
    await p.run(`{window.heard=[];const t=document.querySelector('#toastText');new MutationObserver(()=>{if(t.textContent)heard.push(t.textContent);}).observe(t,{childList:true,characterData:true,subtree:true});}slow=200`);
    await on(b); await enter(); await still(); assert.deepEqual(await p.run('heard'), ['已移到垃圾桶 1 筆']); await p.run('verdicts=[true]'); await on(c); await enter(); await still(); assert.equal(await p.run(failed), true); assert.equal(await p.run(row), 'job-' + c, 'back at its place');
  },
  // A press shows at once in a long history too, and nothing between the pages gets lost, however it ends.
  async older() {
    const id = n => n.toString(16).padStart(32, '0'), run = (from, to) => Array.from({length: to - from + 1}, (_, n) => id(from + n)), down = (from, to) => Array.from({length: from - to + 1}, (_, n) => from - n);
    await p.run(`fetch('/api/archive',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({ids:${JSON.stringify(run(1, 230))},archive:false})}).then(r=>r.json())`);
    await p.go(HOME); await p.until('data.jobs.length>0'); await p.click('#historyToggle'); for (let i = 0; i < 40 && await p.run(shown('#more')); i++) { await p.run(`document.querySelector('#more').click()`); await p.until('!olderBusy'); }
    const listed = `data.jobs.map(j=>parseInt(j.id,16))`, all = down(230, 1), without = (...gone) => all.filter(n => !gone.includes(n)), is = async (wanted, why) => assert.deepEqual(await p.run(listed), wanted, why), still = () => p.until('!archiving', 'the server has answered');
    const press = what => p.run(`(()=>{void ${what};return ${listed};})()`), said = text('#toastText'), anew = async () => { const n = await p.run('requestNumber'); await p.run('listingTag=null;listingBody=null;void poll()'); await p.until('applied>' + n, 'the list has come'); await sleep(300); };
    await is(all, 'all of them are loaded'); const page = await p.run('data.recent'); assert.ok(page < 200, 'which are more than one page: ' + page);
    await p.run(`{const real=window.fetch;window.refuse=false;window.fetch=async(a,o)=>{if(o?.method==='POST'&&a==='/api/archive'){await new Promise(r=>setTimeout(r,400));if(window.refuse)return Response.json({error:'測試說不行。'},{status:503});}return real(a,o);};}`);
    const edge = 230 - page + 1; // the last one of the first page
    for (const n of [229, edge, edge - 1, 50]) {
      assert.deepEqual(await press(`archiveNow(['${id(n)}'],true)`), without(n), n + ' leaves at the press'); await still(); await is(without(n)); await anew(); await is(without(n), n + ' stays away');
      await press('undoArchive()'); await p.until(`data.jobs.length===230`, n + ' is seen before the answer'); await is(all, n + ' comes back to its place'); await still(); await is(all); await anew(); await is(all, 'and nothing else has left');
      await p.run('refuse=true'); assert.deepEqual(await press(`archiveNow(['${id(n)}'],true)`), without(n)); await still(); await is(all, 'the server says no: ' + n); assert.match(await p.run(said), /^變更沒有完成。/); await anew(); await is(all);
      await p.run('refuse=false'); await press(`archiveNow(['${id(n)}'],true)`); await still(); await p.run('refuse=true'); await press('undoArchive()'); await still(); assert.match(await p.run(said), /^復原沒有完成。/); await is(without(n), 'and no to the undo'); await anew(); await is(without(n));
      assert.equal(await p.run(`data.trash.some(j=>j.id==='${id(n)}')`), true, 'it is in the trash'); await p.run('refuse=false'); await press(`archiveNow(['${id(n)}'],false)`); await still(); await anew(); await is(all, 'until it is taken out of there');
    }
    // All of the first page at once. What was chosen is chosen again when the server says no.
    const first = run(edge, 230); await p.run(`refuse=true;managing=true;selected=new Set(${JSON.stringify(first)});draw()`); assert.deepEqual(await press(`archiveNow([...selected],true)`), down(edge - 1, 1)); assert.equal(await p.run('selected.size'), 0);
    await still(); await is(all, 'all of them are back'); assert.equal(await p.run('selected.size'), first.length); await p.run('refuse=false'); await press(`archiveNow([...selected],true)`); await still(); await is(down(edge - 1, 1)); await anew(); await is(down(edge - 1, 1), 'and now they are gone, and only they');
  },
  async strokes() {
    // The area window loads its picture once and shows a smaller one until then. Only what a stroke changed is painted, and it leaves the same as painting all of it.
    await make('a red fox'); await p.click('#canvasEdit'); await p.until('!!slots[0]'); await p.phone(390, 844); await p.go(HOME); await p.click('#homeOn'); await p.until('!!slots[0]?.result');
    const open = () => p.run(`document.querySelector('#drawOpen').click()`), base = what => `document.querySelector('#drawBase').${what}`, ready = `!document.querySelector('#drawApply').disabled`, original = await p.run('slots[0].url'), size = await p.run('slots[0].result.size');
    await p.run(`{const real=window.fetch;window.bad=false;window.fetch=async(a,o)=>{if(String(a).startsWith('/image/')){await new Promise(r=>{window.come=r;});if(window.bad)return new Response('',{status:500});}return real(a,o);};performance.clearResourceTimings();}`);
    // The page keeps what was not applied when the browser tells it that the window is closed, which is a moment after it is gone.
    const leave = async () => { await p.key('Escape', 27); await p.until(`!document.querySelector('#drawDialog').open&&noctqUnapplied()`, 'what was drawn is kept'); };
    // widths: how wide the picture has stood there since the window was opened. It never jumps.
    const chosen = `!/尚未選取/.test(${text('#maskStats')})&&/%/.test(${text('#maskStats')})`, touch = (type, ...points) => p.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y], id) => ({x, y, id}))}), steady = async what => { await sleep(150); const all = await p.run('[...widths]'); assert.equal(all.length, 1, `${what}: ${all}`); };
    await p.run(`{window.widths=new Set();const b=document.querySelector('#drawBase');(function look(){if(b.naturalWidth&&b.checkVisibility())widths.add(Math.round(b.getBoundingClientRect().width));requestAnimationFrame(look);})();document.querySelector('#drawDialog').addEventListener('close',()=>widths.clear());}`);
    await open(); await p.until(`${base('naturalWidth')}>0&&new URL(${base('src')}).pathname.startsWith('/api/thumb/')`, 'a smaller one is seen at once'); assert.equal(await p.run(ready), false, 'nothing is applied before all of it is there');
    // Somebody can draw on it already, and the glass beside the finger shows the same place.
    await p.until(`document.querySelector('#drawDialog').hasAttribute('data-draws')`, 'one can draw'); const [mx, my, mw] = await p.run(`(r=>[r.x+r.width/2,r.y+r.height/2,r.width])(document.querySelector('#drawCanvas').getBoundingClientRect())`), ring = t => [mx + mw * .25 * Math.cos(t), my + mw * .12 * Math.sin(t)];
    await touch('touchStart', ring(0)); for (let i = 1; i <= 16; i++) await touch('touchMove', ring(i / 16 * 6.2)); await touch('touchEnd'); await p.until(chosen, 'an area before all of the picture is there'); assert.equal(await p.run(ready), false); const drew = await p.run(text('#maskStats'));
    await p.run('come()'); await p.until(ready); assert.equal(await p.run(text('#maskStats')), drew, 'and it stays'); await p.until(`${base('src')}.startsWith('blob:')&&${base('naturalWidth')}===${size[0]}`, 'the picture itself'); assert.equal(await p.run(`performance.getEntriesByType('resource').filter(e=>new URL(e.name).pathname===${JSON.stringify(original)}).length`), 1, 'it is loaded once');
    await steady('the first time'); await leave(); await p.run('come=null'); await open(); await p.until('!!come'); await sleep(200); await p.run('come()'); await p.until(ready); await steady('the second time'); assert.equal(await p.run(text('#maskStats')), drew, 'what was not applied is back');
    await leave(); await p.run('bad=true;come=null'); await open(); await p.until('!!come'); await p.run('come()'); await p.until(`/無法讀取底圖。/.test(document.querySelector('#drawDialog').innerText)`, 'it says so when it does not come'); assert.equal(await p.run(ready), false); await leave(); await p.run('bad=false;come=null');
    await p.size(1366, 768); await open(); await p.until('!!come'); await sleep(200); await p.run('come()'); await p.until(ready); await steady('on a desk'); assert.equal(await p.run(chosen), true, 'what was drawn without a line is kept'); await p.click('#drawClear'); await sleep(300);
    const box = await p.run(`(r=>[r.left,r.top,r.width,r.height])(document.querySelector('#drawCanvas').getBoundingClientRect())`), spot = ([x, y]) => [box[0] + box[2] * x, box[1] + box[3] * y], mouse = (type, at, buttons) => { const [x, y] = spot(at); return p.send('Input.dispatchMouseEvent', {type, x, y, button: 'left', buttons, clickCount: 1}); };
    const sum = () => p.run(`(()=>{const c=document.querySelector('#drawCanvas'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let a=0,n=0;for(let i=0;i<d.length;i+=4){if(d[i+3])n++;a=Math.imul(a^(d[i]<<24|d[i+1]<<16|d[i+2]<<8|d[i+3]),16777619)+i|0;}return [n,a];})()`), seen = at => p.run(`(()=>{const c=document.querySelector('#drawCanvas');return c.getContext('2d').getImageData(Math.floor(c.width*${at[0]}),Math.floor(c.height*${at[1]}),1,1).data[3]>0;})()`);
    const go = async points => { await mouse('mousePressed', points[0], 1); for (const q of points.slice(1)) await mouse('mouseMoved', q, 1); }, end = at => mouse('mouseReleased', at, 0);
    const again = async what => { const now = await sum(); assert.ok(now[0] > 0, what); await p.click('#maskUndo'); await p.click('#maskRedo'); assert.deepEqual(await sum(), now, what + ' leaves the same as painting all of it'); };
    await p.run(`{const s=document.querySelector('#drawSize');s.value=80;s.oninput();}`);
    await p.click('#drawPaint'); await go([[.2, .2], [.4, .5], [.7, .6], [.5, .3], [.3, .25]]); await end([.3, .25]); await again('the brush'); await p.click('#drawErase'); await go([[.3, .3], [.5, .5], [.6, .5]]); await end([.6, .5]); await again('the eraser');
    // An outline that gets smaller leaves nothing behind where it was.
    await p.click('#drawClear'); await p.click('#drawFrame'); await go([[.1, .1], [.5, .5], [.95, .95]]); assert.equal(await seen([.8, .8]), true); await mouse('mouseMoved', [.4, .4], 1); assert.deepEqual([await seen([.8, .8]), await seen([.95, .5]), await seen([.3, .3])], [false, false, true], 'the box'); await end([.4, .4]); await again('the box');
    await p.click('#drawClear'); await p.click('#drawLoop'); const round = Array.from({length: 24}, (_, n) => [.5 + .2 * Math.cos(n / 24 * 6.28), .5 + .3 * Math.sin(n / 24 * 6.28)]); await go(round.slice(0, 13)); const half = await sum(); assert.ok(half[0] > 0); assert.equal(await seen([.5, .3]), false); for (const q of round.slice(13)) await mouse('mouseMoved', q, 1); assert.deepEqual([await seen([.5, .3]), await seen([.5, .7]), await seen([.1, .1])], [true, true, false], 'the outline by hand'); await end(round.at(-1)); await again('the outline by hand');
  },
  async zoom() {
    // Two fingers on any picture take it to the whole screen, whatever a press on it does. It stays below them from the first moment on.
    const hands = fingersOf(p), {touch, press, pinch, push, box, frame, lie} = hands, big = '#imagePreviewPhoto', open = () => p.run('imagePreview.open'), look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `zoom-${name}.png`)); };
    const scale = `document.querySelector('#previewZoom').value`, sign = `document.querySelector('#imagePreview .zoom-sign')`, near = (a, b, far, what) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= far), `${what}: ${a.map(v => v.toFixed(1))} and not ${b.map(v => v.toFixed(1))}`);
    const motion = on => p.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: on ? 'no-preference' : 'reduce'}]});
    await p.phone(390, 844); await make('a small wooden boat'); await make('a red fox'); await p.run('prompt.blur()'); await sleep(500); await p.click('#canvasEdit'); await make('make it green'); await p.run('prompt.blur()'); await sleep(500); await p.click('#reel .tile-slot:nth-child(1) .tile');
    for (const [w, h] of [[390, 844], [844, 390]]) {
      const name = w < h ? 'upright' : 'turned', at = text => `${text}, ${name}`; await p.phone(w, h); await sleep(200);
      const c = await box('#canvasFrame'), was = await lie('#canvasPhoto'), from = [[c[0] - 20, c[1] - 10], [c[0] + 30, c[1] + 12]], spot = (l, q) => [(q[0] - l[0]) / l[2], (q[1] - l[1]) / l[3]], held = from.map(q => spot(was, q)), shows = await p.run('studio.current()');
      await touch('touchStart', from[0]); await sleep(30); await touch('touchStart', ...from);
      for (let i = 1; i <= 8; i++) {
        const now = [[from[0][0] - i * 9, from[0][1] - i * 5], [from[1][0] + i * 11, from[1][1] + i * 4]]; await touch('touchMove', ...now); await frame(); if (i === 1) assert.equal(await open(), true, at('the first move is enough'));
        const l = await lie(big), u = [(held[0][0] + held[1][0]) / 2, (held[0][1] + held[1][1]) / 2]; near([l[0] + u[0] * l[2], l[1] + u[1] * l[3]], [(now[0][0] + now[1][0]) / 2, (now[0][1] + now[1][1]) / 2], 1, at('the same place of the picture is between the fingers')); near([l[2] / was[2]], [Math.hypot(now[1][0] - now[0][0], now[1][1] - now[0][1]) / Math.hypot(from[1][0] - from[0][0], from[1][1] - from[0][1])], .02, at('as large as the fingers are apart'));
      }
      await touch('touchEnd'); await sleep(200); assert.deepEqual(await p.run(`[visualViewport.scale,studio.current(),${scale}]`), [1, shows, 'wheel'], at('the page itself did not grow, and nothing was turned')); assert.match(await p.run(`${sign}.textContent`), /^[2-5]\.\d 倍$/); near([parseFloat(await p.run(`${sign}.textContent`))], [(await lie(big))[2] / await p.run(`(i=>{const f=i.closest('.image-preview-frame').getBoundingClientRect();return Math.min(f.width,f.height*i.naturalWidth/i.naturalHeight);})(document.querySelector('${big}'))`)], .06, at('the sign says how many times larger than all of it')); await tidy(at('a picture that is enlarged')); await look(name);
      // One finger moves it now, and turns nothing and closes nothing.
      let a = await lie(big); await push([w / 2 + 40, h / 2 - 30], [w / 2 + 10, h / 2 + 10]); let b = await lie(big); near([b[0] - a[0]], [-30], 1.5, at('it follows the finger')); assert.deepEqual(await p.run(`[imagePreview.open,studio.current()]`), [true, shows]);
      await push([w / 2 - 80, h / 2], [w / 2 + 90, h / 2]); await push([w / 2 - 80, h / 2], [w / 2 + 90, h / 2]); assert.deepEqual(await p.run(`[imagePreview.open,studio.current()]`), [true, shows], at('at the edge it still turns nothing'));
      await press(await box('#imagePreview .zoom-sign')); assert.equal(await p.run(`${scale}==='fit'&&${sign}.hidden`), true, at('the sign shows all of it again'));
      // The same from all of it, in the large view itself.
      a = await lie(big); const two = [[w / 2 - 50, a[1] - 15], [w / 2 + 10, a[1] + 15]], to = [[w / 2 - 120, a[1] - 40], [w / 2 + 60, a[1] + 40]], half = ([m, n]) => [(m[0] + n[0]) / 2, (m[1] + n[1]) / 2], kept = spot(a, half(two)); await pinch(...two, ...to, false); b = await lie(big); near([b[0] + kept[0] * b[2], b[1] + kept[1] * b[3]], half(to), 1, at('it follows both fingers')); await touch('touchEnd'); await sleep(60); await press(await box('#imagePreview .zoom-sign'));
      // Two presses, for a place that is not the middle. Two more show all of it.
      a = await lie(big); const there = [a[0] + a[2] * .2, a[1] - a[3] * .2], place = spot(a, there); await sleep(400); await press(there); await sleep(60); await press(there); await sleep(100); b = await lie(big); near(spot(b, there), place, .08, at('it grows around the finger')); assert.ok(b[2] / a[2] >= 2, 'and is large: ' + b[2] / a[2]);
      await sleep(400); await press(there); await sleep(60); await press(there); await sleep(100); assert.equal(await p.run(scale), 'fit');
      // Smaller than all of it does not stay. Then the side of the screen turns it again, and a finger that goes down closes it.
      await pinch([w / 2 - 120, h / 2], [w / 2 + 120, h / 2], [w / 2 - 40, h / 2], [w / 2 + 40, h / 2]); near(await lie(big), a, .5, at('all of it again')); assert.equal(await p.run(scale), 'fit');
      const side = await p.run(`document.querySelector('.image-preview-frame').getBoundingClientRect().right`); await push([side * .25, h / 2], [side * .8, h / 2 + 5]); await p.until(`studio.current()!==${JSON.stringify(shows)}`, at('a finger to the side turns it')); await push([side * .8, h / 2], [side * .25, h / 2 + 5]); await p.until(`studio.current()===${JSON.stringify(shows)}`); await push([w / 2, h * .3], [w / 2 + 5, h * .8]); await p.until(`!imagePreview.open`, at('and down closes it'));
    }
    await p.phone(390, 844); await sleep(200);
    // A push goes on for a while. Past its edge the picture comes back.
    await motion(true); let c = await box('#canvasFrame'); await pinch([c[0] - 20, c[1]], [c[0] + 20, c[1]], [c[0] - 90, c[1]], [c[0] + 90, c[1]]); await sleep(500); let a = await lie(big);
    await push([300, 420], [220, 425], true); const b = await lie(big); await sleep(1500); let rest = await lie(big); assert.ok(rest[0] < a[0] - 95 && rest[0] < b[0] - 5, 'it goes on: ' + [a[0], b[0], rest[0]]); await push([60, 420], [370, 425], true); await push([60, 420], [370, 425], true); await push([60, 420], [370, 425], true); await sleep(1500); rest = await lie(big); near([rest[0] - rest[2] / 2], [0], .6, 'its edge is at the edge of the screen');
    await motion(false); await p.key('Escape', 27); await p.until('!imagePreview.open');
    // Small ones, wherever they are. Nothing below is pressed, and the next layer is still there afterwards.
    const small = async (what, e, still = '', by = [-50, 60]) => {
      const now = `JSON.stringify([studio.current(),slots[0]?.name??'',document.querySelectorAll('dialog[open]').length,!document.querySelector('#history').hidden,!document.querySelector('#info').hidden])`, before = await p.run(now); await p.run(`document.querySelector(${JSON.stringify(e)}).scrollIntoView({block:'nearest'})`); c = await box(e); await pinch([c[0] - 12, c[1]], [c[0] + 12, c[1]], [c[0] + by[0], c[1] - 20], [c[0] + by[1], c[1] + 20]); assert.deepEqual(await p.run(`[imagePreview.open,visualViewport.scale]`), [true, 1], what);
      await p.until(`${big_}.naturalWidth>1000`, what + ' comes as large as it is'); await tidy(what); await p.key('Escape', 27); await p.until('!imagePreview.open'); await sleep(350); assert.equal(await p.run(now), before, what + ': all else is as it was'); if (still) assert.equal(await p.run(still), true, what);
    }, big_ = `document.querySelector('${big}')`;
    await small('a picture of the row', '#reel .tile-slot:nth-child(2) .tile'); await p.click('#canvasEdit'); await p.click('#addImage'); await p.until(shown('#thumb1')); await small('the base picture', '#thumb1'); await p.click('#backToLook');
    // A group: one of the two fingers may go up as if to spread it out, or may have done so already. Those that are spread out can be enlarged too.
    const fan = `document.querySelector('#fan').hidden`, stack = '#reel .tile-slot.stacked .tile', pair = async (what, count) => { await p.until(`imagePreview.open&&${text('#imagePreviewSize')}.endsWith('${count}')`, what); assert.deepEqual(await p.run(`[${fan},visualViewport.scale]`), [true, 1], what); await p.key('Escape', 27); await p.until('!imagePreview.open'); await sleep(350); assert.equal(await p.run(`${fan}&&!document.querySelector('dialog[open]:not(.batch-dialog)')`), true, what); };
    await p.send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: 2, y: 2}); // The mouse of the first presses still rests on it, and a phone has none.
    c = await box(stack); await pinch([c[0] - 12, c[1]], [c[0] + 12, c[1]], [c[0] - 8, c[1] - 70], [c[0] + 12, c[1] + 10]); await pair('one of the two goes up', '');
    const up = async at => { await touch('touchStart', at); for (const d of [12, 24, 36, 48]) { await touch('touchMove', [at[0], at[1] - d]); await frame(); } await p.until(`!${fan}`, 'a finger that goes up spreads it out'); };
    c = await box(stack); await up([c[0] - 12, c[1]]); await touch('touchMove', [c[0] - 12, c[1]]); await touch('touchStart', [c[0] - 12, c[1]], [c[0] + 12, c[1]]); assert.equal(await p.run(fan), true, 'the second finger puts it away'); for (const d of [10, 25, 40]) { await touch('touchMove', [c[0] - 12 - d, c[1]], [c[0] + 12 + d, c[1]]); await frame(); } await touch('touchEnd'); await pair('then two of them', '');
    await up(c.slice(0, 2)); await touch('touchEnd'); await sleep(200); c = await box('#fan button:nth-child(2)'); await pinch([c[0] - 12, c[1]], [c[0] + 12, c[1]], [c[0] - 50, c[1] + 50], [c[0] + 40, c[1] + 60]); await pair('one that is spread out', '1 / 2');
    await up((await box(stack)).slice(0, 2)); await touch('touchEnd'); await sleep(200); await press(await box('.fan-all')); await p.until(`document.querySelectorAll('.batch-dialog[open] .batch-card img.is-loaded').length===2`); c = await box('.batch-card:nth-child(2) img'); await pinch([c[0] - 12, c[1]], [c[0] + 12, c[1]], [c[0] - 60, c[1] - 20], [c[0] + 60, c[1] + 20]); await pair('one of the sheet', '/ 2'); assert.equal(await p.run(`document.querySelector('.batch-dialog').open`), true, 'the sheet is still there'); await press(await box('.batch-close')); await p.until(`!document.querySelector('dialog[open]')`);
    await p.run('studio.info(true)'); await p.until(shown('#infoRefs img')); await small('a picture that was used', '#infoRefs img', shown('#infoRefs')); await p.click('#infoClose');
    await p.click('#historyToggle'); await p.until(shown('#jobs .job .preview')); await small('a picture of the library', '#jobs .job .preview', shown('#jobs'));
    // Fingers that only rest there, come closer or change their mind open nothing, and press nothing.
    c = await box('#jobs .job .preview'); const nothing = async what => { await sleep(350); assert.deepEqual(await p.run(`[imagePreview.open,visualViewport.scale,document.querySelector('#history').hidden]`), [false, 1, false], what); };
    await touch('touchStart', [c[0] - 30, c[1]], [c[0] + 30, c[1]]); await sleep(60); await touch('touchEnd'); await nothing('two fingers that rest'); await pinch([c[0] - 60, c[1]], [c[0] + 60, c[1]], [c[0] - 20, c[1]], [c[0] + 20, c[1]]); await nothing('two that come closer');
    await touch('touchStart', [c[0] - 20, c[1]], [c[0] + 20, c[1]]); for (const d of [10, 25, 40, 25, 10, 0]) { await touch('touchMove', [c[0] - 20 - d, c[1]], [c[0] + 20 + d, c[1]]); await frame(); } await touch('touchEnd'); await nothing('two that go back'); await p.click('#historyClose');
    // On the words the page grows, as everywhere on the web. No box to write in makes it grow by itself.
    c = await box('#aboutWords'); await pinch([c[0] - 30, c[1]], [c[0] + 30, c[1]], [c[0] - 80, c[1]], [c[0] + 80, c[1]]); assert.ok(await p.run('visualViewport.scale') > 1.2, 'the words can be enlarged'); assert.equal(await open(), false);
    // While the page is large, two fingers make it small again, also on a picture. Nobody is caught in it.
    await pinch([100, 400], [290, 400], [165, 400], [215, 400]); await p.until('visualViewport.scale===1', 'the page is as it was'); assert.equal(await open(), false); await sleep(100);
    assert.deepEqual(await p.run(`[...document.querySelectorAll('textarea,select,input:not([type=checkbox],[type=radio],[type=range],[type=file],[type=hidden])')].filter(e=>parseFloat(getComputedStyle(e).fontSize)<16).map(e=>e.id)`), [], 'a phone enlarges the page for smaller letters');
    // Before the large one has come, the small one can be enlarged. Nothing moves when it arrives.
    await pictures(); await p.until(`[...document.querySelectorAll('#reel img')].every(i=>i.naturalWidth>0)`); await p.send('Network.enable'); await p.send('Network.emulateNetworkConditions', {offline: false, latency: 1500, downloadThroughput: -1, uploadThroughput: -1});
    c = await box('#reel .tile-slot:nth-child(2) .tile'); await pinch([c[0] - 10, c[1]], [c[0] + 14, c[1]], [c[0] - 40, c[1] - 60], [c[0] + 200, c[1] - 90], false); a = await lie(big); assert.ok(a[4] < 1000, 'the small one is there: ' + a[4]); await p.until(`${big_}.naturalWidth>1000`); near((await lie(big)).slice(0, 4), a.slice(0, 4), .5, 'nothing moves'); await touch('touchEnd');
    await p.send('Network.emulateNetworkConditions', {offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1}); await p.key('Escape', 27); await p.until('!imagePreview.open');
    // The selection: two fingers draw nothing, and afterwards one of them draws where it is.
    await press(await box('#reel .tile-slot:nth-child(2) .tile')); await sleep(500); if (await p.run(`!${shown('#modePicture')}`)) await p.click('#canvasEdit'); await p.until(shown('#modePicture')); await p.click('#regionPanel summary'); await p.click('#drawOpen'); await p.until(`document.querySelector('#drawCanvas').width>0&&!document.querySelector('#drawPaint').disabled`); await sleep(300);
    c = await box('#drawCanvas'); await pinch([c[0] - 30, c[1]], [c[0] + 30, c[1]], [c[0] - 90, c[1] - 30], [c[0] + 90, c[1] + 30]); const drawn = await box('#drawCanvas'); assert.ok(drawn[2] / c[2] > 2.9 && drawn[2] / c[2] < 3.4, 'as far as the fingers: ' + drawn[2] / c[2]); assert.equal(await p.run(`${text('#maskStats')}==='尚未選取'&&document.querySelector('#maskUndo').disabled`), true); await tidy('a selection that is enlarged'); await look('selection');
    await p.click('#drawPaint'); const dot = [c[0] - 50, c[1] + 25]; await p.pick('#drawSize', '40'); await press(dot); await p.until(`/可修改/.test(${text('#maskStats')})`); const mid = await p.run(`(()=>{const c=document.querySelector('#drawCanvas'),x=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let l=1e9,t=1e9,r=-1,b=-1;for(let i=3;i<x.length;i+=4)if(x[i]>20){const q=(i-3)/4,u=q%c.width,v=Math.floor(q/c.width);l=Math.min(l,u);t=Math.min(t,v);r=Math.max(r,u);b=Math.max(b,v);}return [(l+r)/2/c.width,(t+b)/2/c.height]})()`);
    near(mid, [(dot[0] - drawn[0]) / drawn[2] + .5, (dot[1] - drawn[1]) / drawn[3] + .5], .01, 'the dot is below the finger'); await p.phone(844, 390); await sleep(200); await tidy('a selection that is enlarged, turned'); await look('selection-turned'); await p.phone(390, 844); await sleep(200); await press(await box('#maskWhole')); await sleep(100); assert.ok(Math.abs((await box('#drawCanvas'))[2] - c[2]) < 2, 'all of it'); await p.click('#drawClose');
    // Before and after: both move, and the copy over the left one as well.
    if (await p.run(shown('#backToLook'))) await p.click('#backToLook');
    await press(await box('#reel .tile-slot:nth-child(1) .tile')); await sleep(400); await p.run(`document.querySelector('#canvasCompare').click()`); await p.until(`document.querySelector('#compareDialog').open&&document.querySelector('#compareBefore').naturalWidth>0`); await sleep(300); c = await box('.compare-track'); await pinch([c[0] - 20, c[1]], [c[0] + 20, c[1]], [c[0] - 70, c[1]], [c[0] + 70, c[1]]);
    const places = await p.run(`[...document.querySelectorAll('.compare-track img')].map(i=>new DOMMatrix(getComputedStyle(i).transform).a)`); assert.ok(places.length > 2 && places.every(v => Math.abs(v - places[0]) < .05) && places[0] > 3, 'all of them: ' + places); await tidy('a comparison that is enlarged'); await press(await box('.compare-track .zoom-sign')); assert.equal(await p.run(`document.querySelector('#compareZoom').value`), 'fit'); await p.key('Escape', 27);
    // A tablet has the room to do it on the canvas itself.
    await p.phone(1024, 1366); await sleep(200); c = await box('#canvasFrame'); await pinch([c[0] - 40, c[1]], [c[0] + 40, c[1]], [c[0] - 120, c[1]], [c[0] + 120, c[1]]); assert.ok(await p.run(`!imagePreview.open&&new DOMMatrix(getComputedStyle(document.querySelector('#canvasPhoto')).transform).a>2.5`), 'it grows where it is'); await tidy('a canvas that is enlarged on a tablet'); await press(await box('#canvasFrame .zoom-sign')); assert.equal(await p.run(`document.querySelector('#canvasZoom').value`), 'fit'); await p.touch(false);
  },
  async closer() {
    // The pictures of a training, with two fingers.
    const {touch, press, pinch, push, box, lie} = fingersOf(p), look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `closer-${name}.png`)); }, wide = id => `document.querySelector('${id}').naturalWidth`;
    const trials = await training('camera.jpg', 'photo.png'), made = path.join(folder, 'trials'); for (const file of fs.readdirSync(made)) fs.copyFileSync(path.join(made, file), path.join(trials, file));
    await p.until(`[...document.querySelectorAll('.train-card img')].some(i=>i.checkVisibility()&&i.naturalWidth>0)`);
    for (const [w, h] of [[390, 844], [844, 390]]) {
      await p.phone(w, h); await sleep(200); await side('prep'); await p.run(`document.querySelector('.train-card img').scrollIntoView({block:'center'})`);
      // A card. It has no large picture of its own in the list, so it comes in three steps: the card, 2048 pixels, and all of them for somebody who looks closely.
      await p.until(`document.querySelector('.train-card img').naturalWidth>0`, 'this one is there, not only the other'); let c = await box('.train-card img'); await pinch([c[0] - 15, c[1]], [c[0] + 15, c[1]], [c[0] - 60, c[1]], [c[0] + 60, c[1]]); assert.deepEqual(await p.run(`[imagePreview.open,visualViewport.scale,document.querySelector('#picDialog').open]`), [true, 1, false]); await p.until(`${wide('#imagePreviewPhoto')}>=1536`); await tidy('a picture of the training'); await look('card-' + w);
      c = [w / 2, h / 2]; for (let i = 0; i < 2; i++) await pinch([c[0] - 30, c[1]], [c[0] + 30, c[1]], [c[0] - 150, c[1]], [c[0] + 150, c[1]]); const a = await lie('#imagePreviewPhoto'); await p.until(`${wide('#imagePreviewPhoto')}===3000`, 'all of its pixels'); const b = await lie('#imagePreviewPhoto'); assert.ok(a.slice(0, 4).every((v, i) => Math.abs(v - b[i]) < 1), 'nothing moves: ' + [a, b]); assert.match(await p.run(text('#imagePreviewSize')), /^3000 × 4000 · 1 \/ 2$/); await p.key('Escape', 27); await p.until(`!imagePreview.open&&document.querySelector('#trainDialog').open`);
      if (w === 390) { await p.run(`document.querySelector('.train-card .train-pair').click()`); await p.until(`document.querySelector('#picDialog').open`); await p.phone(360, 250); await sleep(200); assert.ok(await p.run(`document.querySelector('.pic-panel textarea:not(#picHint)').clientHeight`) >= 80, 'two lines above the keyboard'); await p.phone(w, h); await p.key('Escape', 27); await p.until(`!document.querySelector('#picDialog').open`); }
      // Beside its words. One that is opened again at once keeps its picture: the page hears of the closing only later.
      await p.run(`(()=>{const d=document.querySelector('#picDialog'),b=document.querySelector('.train-card .train-pair');b.click();d.close();b.click();})()`); await p.until(`${wide('#picPhoto')}>0&&!document.querySelector('#picPhoto').hidden`); await sleep(300); assert.ok(await p.run(`document.querySelector('#picDialog').open&&!document.querySelector('#picPhoto').hidden&&${wide('#picPhoto')}>0`), 'opened again at once'); await p.key('Escape', 27); await p.until(`!document.querySelector('#picDialog').open`);
      await p.run(`document.querySelector('.train-card .train-pair').click()`); await p.until(`document.querySelector('#picDialog').open&&${wide('#picPhoto')}>=1536`); c = await box('#picDialog .image-preview-frame'); await pinch([c[0] - 15, c[1]], [c[0] + 15, c[1]], [c[0] - 165, c[1] + 10], [c[0] + 165, c[1] + 10]); await p.until(`new DOMMatrix(getComputedStyle(document.querySelector('#picPhoto')).transform).a>5`, 'the fingers enlarge it'); if (w < h) await p.until(`${wide('#picPhoto')}===3000`, 'all of its pixels here too'); await tidy('a picture beside its words'); await look('pic-' + w); await p.run(`document.querySelector('#picDialog').close()`); await sleep(200);
    }
    await p.phone(390, 844); const result = steps => ({file: steps ? `厚塗人物-v1-${steps}.safetensors` : null, steps, pictures: [0, 1, 2].map(n => `${steps}-${n}.jpg`)}), scenes = ['一位少年', '一位老人', '下雨的街道'].map((words, n) => ({words, text: null, file: n ? null : 'photo.png'}));
    await p.run(`window.run=${JSON.stringify({step: 'train', phase: 'train', version: 1, trying: null, done: 1100, total: 2000, left: 1300, after: 420, began: Date.now() / 1000 - 1200, text: '正在訓練', curve: [[10, .2], [20, .15], [30, .1]], scenes, next: 'try', results: [0, 500, 1000].map(result), trials: [1000, 500].flatMap(steps => [2, 1, 0].map(n => [`${steps}-${n}.jpg`, steps, n]))})}`);
    await p.until(`document.querySelectorAll('#liveTrials img').length===6&&[...document.querySelectorAll('#liveTrials img')].every(i=>i.naturalWidth>0)`); await p.run(`document.querySelector('#liveTrials figure:nth-child(3) button').scrollIntoView({inline:'center',block:'nearest'})`);
    let c = await box('#liveTrials figure:nth-child(3) button'); await pinch([c[0] - 12, c[1]], [c[0] + 12, c[1]], [c[0] - 40, c[1] - 10], [c[0] + 40, c[1] + 10]); assert.deepEqual(await p.run(`[imagePreview.open,visualViewport.scale,document.querySelector('#trialDialog').open]`), [true, 1, false], 'a trial picture of the row'); await p.key('Escape', 27); await p.until('!imagePreview.open');
    // The curve is no picture. There the page grows.
    await p.run(`document.querySelector('.curve').scrollIntoView({block:'center'})`); c = await box('.curve'); await pinch([c[0] - 30, c[1]], [c[0] + 30, c[1]], [c[0] - 90, c[1]], [c[0] + 90, c[1]]); assert.ok(await p.run('visualViewport.scale') > 1.2, 'the curve can be enlarged'); await p.send('Emulation.setPageScaleFactor', {pageScaleFactor: 1});
    // The line between the two pictures lies where one of the fingers comes down. Both of them enlarge, one of them still moves the line.
    await p.run(`document.querySelector('#liveTrials figure:nth-child(3) button').click()`); await p.until(`document.querySelector('#trialDialog').open&&${wide('#trialPhoto')}>1000`); await p.click('text=拉動比較'); await sleep(200); const line = `document.querySelector('#trialStage').style.getPropertyValue('--cut')`, was = await p.run(line); c = await box('#trialCut');
    await pinch([c[0], c[1]], [c[0] + 60, c[1] + 10], [c[0] - 60, c[1] - 20], [c[0] + 150, c[1] + 30]); assert.equal(await p.run(line), was, 'two fingers leave the line where it is'); assert.ok(await p.run(`['trialPhoto','trialOwn'].every(id=>new DOMMatrix(getComputedStyle(document.getElementById(id)).transform).a>2.5)`), 'both pictures grow'); await tidy('two pictures that are enlarged'); await look('line');
    const a = await lie('#trialPhoto'); await push(c.slice(0, 2), [c[0] + 70, c[1]]); assert.notEqual(await p.run(line), was, 'one finger moves it'); assert.deepEqual(await lie('#trialPhoto'), a, 'and not the pictures'); await press(await box('#trialStage .zoom-sign')); assert.equal(await p.run(`document.querySelector('#trialZoom').value`), 'fit'); await p.key('Escape', 27);
    await side('pick'); await p.until(`document.querySelectorAll('#trainScenes img').length>0&&[...document.querySelectorAll('#trainScenes img')].every(i=>!i.checkVisibility()||i.naturalWidth>0)`); await p.run(`document.querySelector('#trainScenes img').scrollIntoView({block:'center'})`); c = await box('#trainScenes img'); await pinch([c[0] - 15, c[1]], [c[0] + 15, c[1]], [c[0] - 60, c[1]], [c[0] + 60, c[1]]); assert.deepEqual(await p.run(`[imagePreview.open,visualViewport.scale,document.querySelector('#trialDialog').open]`), [true, 1, false], 'a picture of a scene'); await p.key('Escape', 27); await p.touch(false);
  },
  async interrupt() {
    // Somebody asks the next question while the answer before is still being written.
    const model = values => control(values, ollama).then(r => r.json()), look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(150); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'interrupt-' + name + '.png')); } };
    const nth = (n, part) => `(document.querySelectorAll('.turn')[${n}]?.querySelector('${part}')?.textContent??'')`, buttons = `[${text('#talkSend')},${shown('#talkStop')},document.querySelector('#talkSend').disabled]`, box = `document.querySelector('#talkText').value`;
    const ask = async words => { await p.type('#talkText', words); await p.key('Enter', 13); await p.until(`${box}===''`, 'the question leaves the box'); };
    const answered = (n, words) => p.until(`${text('#talkSend')}==='送出'&&${nth(n, '.answer')}===${JSON.stringify(words)}`, 'the answer: ' + words), long = '這是一段很長的回答。'.repeat(40), asked = async () => (await model({})).asked.messages.filter(m => m.role !== 'system');
    await p.click('#talkOpen'); await p.until(shown('.talk-hello')); assert.deepEqual(await p.run(buttons), ['送出', false, true]);
    await model({answer: long, pace: .03, delay: 0}); await ask('第一題'); assert.deepEqual(await p.run(buttons), ['停止', false, false]);
    await p.until(`${nth(0, '.answer')}.length>12`); assert.equal(await p.run(`document.querySelector('#talkText').placeholder`), '可以直接打岔，問下一句');
    await p.type('#talkText', '換個方向，說短一點'); assert.deepEqual(await p.run(buttons), ['打岔', true, false]);
    for (const [w, h] of [[1920, 1080], [1181, 768], [820, 1100], [390, 844], [360, 740], [844, 390]]) { await p.size(w, h); await tidy('two buttons at ' + w); await look('buttons-' + w); }
    await p.size(1366, 768); await model({answer: '短的回答', pace: 0}); await p.key('Enter', 13); await answered(1, '短的回答');
    // What was written stays, says why it ends there, and goes along to the model.
    const part = await p.run(nth(0, '.answer')); assert.equal(part.length > 12 && part.length < long.length && long.startsWith(part), true); assert.equal(await p.run(nth(0, '.talk-note')), '你打岔了，寫到這裡停住。'); await tidy('an answer that was cut in on'); await look('answer');
    assert.deepEqual((await asked()).map(m => [m.role, m.content]), [['user', '第一題'], ['assistant', part], ['user', '換個方向，說短一點']]); assert.equal((await model({})).loads, 1);
    // Before the first word: the questions go together, also three of them.
    await model({delay: 4}); await ask('問一'); await p.until(`${nth(2, '.talk-wait strong')}==='正在讀你的問題'`); await ask('問二'); await p.type('#talkText', '問三'); await p.click('#talkSend'); await p.until(`${box}===''`); await look('three');
    // The box empties before the note of the second question is written.
    await p.until(`[${nth(2, '.talk-note')},${nth(3, '.talk-note')}].every(x=>x==='還沒回答，會和下一句一起回答。')`, 'both questions say they wait'); await model({delay: 0, answer: '一起回答'}); await answered(4, '一起回答');
    assert.equal((await asked()).at(-1).content, '問一\n\n問二\n\n問三'); assert.equal((await model({})).loads, 1); await tidy('three questions, one answer'); await look('together');
    // The button beside it stops, and the words stay in the box.
    await model({answer: long, pace: .03}); await ask('慢慢寫'); await p.until(`${nth(5, '.answer')}.length>12`); await p.type('#talkText', '還沒想好'); await p.click('#talkStop'); await p.until(`${nth(5, '.talk-note')}==='已停止'`);
    assert.deepEqual(await p.run(`[${buttons},${box}]`), [['送出', false, false], '還沒想好']);
    // Read anew, all of it is still there.
    await sleep(400); await p.go(HOME); await p.until(`document.querySelectorAll('.turn').length===6`, 'the conversation is back'); assert.deepEqual(await p.run(`[${[0, 2, 3, 5].map(n => nth(n, '.talk-note'))}]`), ['你打岔了，寫到這裡停住。', '還沒回答，會和下一句一起回答。', '還沒回答，會和下一句一起回答。', '已停止']);
    await p.until(`${text('#talkSend')}==='送出'`); await model({answer: '接著說', pace: 0}); await ask('繼續'); await answered(6, '接著說');
    assert.deepEqual((await asked()).map(m => m.role), ['user', 'assistant', 'user', 'assistant', 'user', 'assistant', 'user', 'assistant', 'user'], 'each question has one answer');
    // The same with a diagnosis. After its first words: they stay, half a prompt is no card, and the answer to what was asked in between has one, with the picture that the diagnosis knows.
    await p.click('#talkClose'); await make('a red kite over a stone bridge'); await p.click('#canvasEdit'); await make('make the kite larger'); const [, one] = await p.run(`data.jobs.map(j=>j.id)`), block = '\n\n```\n底圖：版本 1\n';
    const begin = async () => { await p.click('#canvasDiagnose'); await p.until(`document.querySelector('#diagnoseDialog').open`); await p.click('#diagnoseGo'); await p.until(`!document.querySelector('#diagnoseDialog').open`); }, cards = `[...document.querySelectorAll('.turn')].map(t=>t.querySelector('.next-step h3')?.textContent??'')`;
    await model({answer: '主要原因：太含糊。' + block + '風箏'.repeat(200), pace: .03}); await begin(); await p.until(`${nth(0, '.answer')}.includes('風箏風箏')`, 'it writes the new prompt'); await p.type('#talkText', '石橋不要動'); await model({answer: '好。' + block + '把風箏放大，石橋不變\n```', pace: 0}); await p.key('Enter', 13);
    await p.until(`${text('#talkSend')}==='送出'&&${cards}.at(-1)!==''`, 'the new prompt'); assert.deepEqual(await p.run(cards), ['', '新提示詞 · 從版本 1 改'], 'half a prompt is no card'); assert.equal(await p.run(nth(0, '.talk-note')), '你打岔了，寫到這裡停住。');
    let sent = await asked(); assert.deepEqual(sent.map(m => [m.role, m.images?.length ?? 0]), [['user', 2], ['assistant', 0], ['user', 0]]); assert.match(sent[0].content, /^我用繪圖模型畫了一組圖/); assert.match(sent[1].content, /^主要原因：太含糊。[^]+風箏/); assert.equal(sent[2].content, '石橋不要動'); await tidy('a diagnosis that was cut in on'); await look('diagnosis');
    await p.click('.next-step [data-do=next]'); await p.until(`document.querySelector('#prompt').value==='把風箏放大，石橋不變'`); assert.equal(await p.run('previous?.id'), one); await p.run(`document.querySelector('#undoArchive').click()`);
    // Before its first word: what is asked goes along with it, as one question with all its pictures.
    const {loads} = await model({}); await model({delay: 4}); await begin(); await p.until(`${nth(0, '.talk-wait strong')}==='正在讀你的問題'`); await ask('石橋要更清楚'); assert.equal(await p.run(nth(0, '.talk-note')), '還沒回答，會和下一句一起回答。'); await look('diagnosis-waits'); await model({delay: 0}); await p.until(`${text('#talkSend')}==='送出'&&${cards}.at(-1)!==''`, 'one answer for both');
    sent = await asked(); assert.deepEqual(sent.map(m => [m.role, m.images?.length ?? 0]), [['user', 2]]); assert.match(sent[0].content, /^我用繪圖模型畫了一組圖[^]+\n\n石橋要更清楚$/); assert.deepEqual(await p.run(cards), ['', '新提示詞 · 從版本 1 改']); assert.equal((await model({})).loads, loads, 'the model stays');
    // A diagnosis that waits lets somebody cut in on the answer before it. Then its turn comes.
    await p.click('#talkNew'); await model({answer: long, pace: .03}); await ask('別的問題'); await p.until(`${nth(0, '.answer')}.length>12`); await begin(); await p.until(`${nth(0, '.talk-fit')}.includes('上一題答完就送出診斷。')`, 'it waits');
    await p.click('#talkNew'); await p.until(`document.querySelectorAll('.talk-past').length>2`); await p.run(`[...document.querySelectorAll('.talk-past')].find(x=>x.innerText.includes('別的問題')).click()`); await p.until(buttons + '[0]==="停止"'); const {chats} = await model({}); await p.type('#talkText', '打個岔'); await model({answer: '好', pace: 0}); await p.key('Enter', 13); await answered(1, '好');
    for (let n = 0; n < 200 && (await model({})).chats < chats + 2; n++) await sleep(50); sent = await asked(); assert.deepEqual([sent.length, sent[0].images?.length, (await model({})).chats], [1, 2, chats + 2], 'the diagnosis went out last, and alone');
    // The conversation can lie over the wall. The new words lead to the picture that they are for, and taken back they leave the wall as it was.
    await p.click('#talkClose'); for (const what of ['a red fox', 'a paper boat', 'a tall tower', 'a green apple', 'a yellow bus']) { await p.click('#newPicture'); await make(what); }
    await model({answer: '好。' + block + '把風箏放大，石橋不變\n```', pace: 0}); await p.run(`studio.show(data.jobs.find(j=>j.id==='${one}'))`); await begin(); await p.until(`${text('#talkSend')}==='送出'&&${cards}.at(-1)!==''`, 'the new words'); await p.click('#talkClose');
    for (const [w, h] of [[1440, 900], [390, 844], [844, 390]]) {
      await p.size(w, h); await p.run('studio.toWall()'); await p.until('studio.onWall()', 'the wall'); const had = await p.run('slots[0]?.url??null'); await p.click('#talkOpen'); await p.until(shown('.next-step [data-do=next]')); assert.ok(await p.run(`[...document.querySelectorAll('#reel .tile')].some(t=>t.checkVisibility({visibilityProperty:true}))`), 'the wall goes on below the conversation at ' + w); await look('wall-' + w); await p.click('.next-step [data-do=next]');
      await p.until(`prompt.value==='把風箏放大，石橋不變'&&${shown('#submit')}`, 'the box'); assert.deepEqual(await p.run(`[studio.onWall(),studio.making(),studio.current(),previous?.id]`), [false, true, one, one]); await tidy('the new words from the wall at ' + w); await look('taken-' + w);
      await p.click('#undoArchive'); await p.until(`prompt.value===''`, 'taken back'); assert.deepEqual(await p.run(`[studio.onWall(),studio.making(),slots[0]?.url??null]`), [true, false, had], 'the wall is there again at ' + w); await p.run(`document.querySelector('#talk').hidden||document.querySelector('#talkClose').click()`);
    }
  },
  async talk() {
    const model = values => control(values, ollama).then(r => r.json()), other = values => control(values, guest).then(r => r.json()); // The Ollama of the workbench, and the one of another program.
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(150); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'talk-' + name + '.png')); } };
    const visible = `document.querySelector('#talk').checkVisibility({visibilityProperty:true})`, top = `document.querySelector('#talkLog').scrollTop`;
    const turns = `document.querySelectorAll('.turn').length`, last = part => `(document.querySelector('.turn:last-child ${part}')?.textContent??'')`, box = `document.querySelector('#talkText').value`;
    const ready = `${text('#talkSend')}==='送出'`, card = text('#talkCardText'), stands = `Math.round(document.querySelector('.turn:last-child').getBoundingClientRect().top-document.querySelector('#talkLog').getBoundingClientRect().top)`;
    const ask = async words => { await p.type('#talkText', words); await p.key('Enter', 13); await p.until(`${box}===''`, 'the question leaves the box'); };
    const answered = async part => p.until(`${ready}&&${last('.answer')}.includes(${JSON.stringify(part)})`, 'the answer: ' + part);
    const sizes = [[1920, 1080], [1366, 768], [1181, 768], [820, 1100], [390, 844], [360, 740]], focus = `document.activeElement.id`;
    await make('a small wooden boat');
    assert.equal(await p.run(visible), false, 'a new tab starts without it');
    await p.click('#talkOpen'); await p.until(shown('.talk-hello'), 'the empty panel');
    assert.equal(await p.run(`document.activeElement.id`), 'talkText', 'the box is ready for the question');
    await p.until(`/^要先載入模型，約 40 秒。$/.test(${card})`, 'it says that a question loads the model');
    for (const [w, h] of sizes) { await p.size(w, h); await tidy('an empty conversation at ' + w); await look('empty-' + w); }
    await p.size(1366, 768);
    // An input method uses Enter for its own words. That one, and one that is still held down, sends nothing.
    await model({answer: '你好，**今天**想畫什麼？', pace: 0, delay: 9, leaving: 1}); // A model that leaves at once can be gone before the page looks.
    await p.send('Input.imeSetComposition', {text: '你好', selectionStart: 2, selectionEnd: 2}); await p.key('Enter', 13);
    await p.send('Input.insertText', {text: '你好'}); await p.send('Input.dispatchKeyEvent', {type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, autoRepeat: true}); await sleep(200);
    assert.deepEqual(await p.run(`[${turns},${box}]`), [0, '你好'], 'nothing was sent'); assert.equal((await model({})).chats, 0);
    await p.key('Enter', 13); await p.until(`${last('.talk-wait strong')}==='正在載入模型'&&document.querySelector('.talk-wait progress').checkVisibility()`, 'it loads the model'); await tidy('while the model is loaded'); await look('loading');
    // Taken back while it loads: the question is in the box again, and the line does not blame another one.
    await p.click('#talkSend'); await p.until(`${ready}&&${box}==='你好'&&${turns}===0`, 'the question is back'); await p.until(`${card}==='剛才那一題正在收尾，送出後排在它後面。'`, 'it is on its way out'); await look('loading-stopped');
    await p.until(`/^要先載入模型/.test(${card})`, 'the card is free'); assert.equal((await model({delay: .5, leaving: 0})).unloads, 1); await model({unloads: 0}); await p.key('Enter', 13);
    await answered('你好，今天想畫什麼？'); assert.equal(await p.run(`document.querySelector('.answer strong').textContent`), '今天');
    await p.until(`/^模型已載入/.test(${card})&&${text('#talkFree')}==='放開顯示卡'`, 'the next answer comes at once');
    assert.equal(await p.run(`JSON.parse(localStorage.getItem('noctq.talkLoad'))['ollama']>1`), true, 'the time of the loading is kept');
    // The question goes to the top once. Then nothing moves while 200 lines come.
    await model({answer: Array(200).fill('雨').join('\n'), pace: .001, delay: 0}); await ask('寫兩百行');
    await p.run(`(()=>{window.places=new Set();window.looker=setInterval(()=>{if(${last('.answer')})places.add(${top}+' '+${stands});},30);})()`);
    await p.until(shown('#talkDown'), 'there is more below'); await p.type('#talkText', '下一題');
    assert.deepEqual([await p.run(text('#talkSend')), await p.run(shown('#talkStop'))], ['打岔', true], 'the next question can cut in'); await look('growing');
    await p.until(`${ready}&&${last('.answer')}.split('\\n').length===200`, '200 lines', 60000);
    const places = await p.run(`(clearInterval(looker),[...places])`); assert.equal(places.length, 1, 'the view stood still: ' + places); assert.match(places[0], /^[1-9]\d* 1[0-9]$/, 'the question is at the top');
    await tidy('a long answer'); await p.click('#talkDown'); assert.equal(await p.run(`${top}>${parseInt(places[0])}`), true); await p.type('#talkText', '');
    // Sent with the mouse, the box has the focus as well. Else the next space would press the button, which stops the answer now.
    await model({answer: '好。'.repeat(40), pace: .02}); await p.type('#talkText', '用滑鼠送'); await p.click('#talkSend'); await p.until(`${last('.answer')}.length>4`); await p.key(' ', 32); await p.send('Input.insertText', {text: '下一題'});
    await answered('好。'.repeat(40)); assert.deepEqual(await p.run(`[${box},${last('.talk-note')},${focus}]`), ['下一題', '', 'talkText']);
    // A long question is folded. Opened, it pushes the answer out of view, and the button for that appears.
    await model({pace: 0, answer: '讀完了。'}); await ask(Array(60).fill('很長的問題').join('\n')); await answered('讀完了。'); assert.equal(await p.run(shown('#talkDown')), false); await p.click('.turn:last-child .asked .text-action'); await p.until(shown('#talkDown'), 'the answer lies below');
    // Stopped in the middle the words stay, and so does the model.
    await model({answer: '這是一段很長的回答。'.repeat(40), pace: .02}); await ask('慢慢寫'); await p.until(`${last('.answer')}.length>12`); await p.click('#talkSend');
    await p.until(`${ready}&&${last('.talk-note')}==='已停止'`, 'it says that it was stopped'); assert.equal(await p.run(`${last('.answer')}.length>12`), true); await look('stopped');
    assert.match(await p.run(card), /^模型已載入/, 'the line says so at once'); await sleep(500); assert.equal((await model({})).unloads, 0, 'the model stays'); assert.match(await p.run(card), /^模型已載入/);
    // Pictures: the one on the canvas, one that is pasted and one that is dropped. The base picture of the canvas is not touched.
    // What the workbench adds can be read and left out, and the browser remembers it.
    await p.click('#talkRules summary'); await p.until(`/繁體中文/.test(${text('#talkRule')})&&document.querySelector('#talkRule').checkVisibility()`, 'the rules can be read'); await tidy('the rules'); await look('rules');
    await p.click('#talkPlain'); await p.until(`document.querySelector('#talkRules summary').title==='指示：純 prompt'&&!document.querySelector('#talkRule').checkVisibility()&&localStorage['noctq.talkPlain']==='true'`, 'and left out'); await tidy('without rules'); await look('plain');
    await p.click('#talkPlain'); await p.until(`document.querySelector('#talkRules summary').title==='指示'`); await p.click('#talkRules summary');
    // Pressed twice while a picture is still on its way: the question goes once, with its picture, and nobody is told that something changed.
    await model({answer: '看到了。', pace: 0, chats: 0}); await p.run(`el('toastText').textContent=''`);
    await p.run(`(async()=>{const cv=document.createElement('canvas');cv.width=cv.height=600;cv.getContext('2d').fillRect(0,0,300,300);const d=new DataTransfer();d.items.add(new File([await new Promise(f=>cv.toBlob(f))],'x.png',{type:'image/png'}));const b=document.querySelector('#talkText');b.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:d}));b.value='按兩次';b.dispatchEvent(new Event('input',{bubbles:true}));for(let i=0;i<2;i++)b.form.requestSubmit();})()`);
    await answered('看到了。'); { const {chats, asked} = await model({}); assert.deepEqual([chats, asked.messages.at(-1).content, asked.messages.at(-1).images.length, await p.run(box), await p.run(text('#toastText'))], [1, '按兩次', 1, '', '']); }
    await p.click('#talkAdd summary'); await tidy('the menu for pictures'); await look('add'); await p.click('#talkCanvas'); const tiles = `document.querySelectorAll('#talkPictures .ref.has-file').length`; await p.until(`${tiles}===1`);
    const bring = (kind, event, data) => p.run(`(async()=>{const cv=document.createElement('canvas');cv.width=2400;cv.height=1200;cv.getContext('2d').fillRect(0,0,900,600);const d=new DataTransfer();d.items.add(new File([await new Promise(f=>cv.toBlob(f))],'x.png',{type:'image/png'}));document.querySelector('#talkText').dispatchEvent(new ${event}('${kind}',{bubbles:true,cancelable:true,${data}:d}));})()`);
    await bring('paste', 'ClipboardEvent', 'clipboardData'); await p.until(`${tiles}===2`); await bring('drop', 'DragEvent', 'dataTransfer'); await p.until(`${tiles}===3`); assert.equal(await p.run(`slots[0]`), null);
    await tidy('three pictures'); await look('pictures');
    // Stopped before the first word, the question and its pictures are in the box again.
    await model({delay: 3}); const count = await p.run(turns); await p.type('#talkText', '這三張有什麼不同？'); await p.key('Enter', 13); await p.until(`${last('.talk-wait strong')}==='正在讀你的問題'`); await look('reading');
    await p.click('#talkSend'); await p.until(`${ready}&&${box}==='這三張有什麼不同？'&&${tiles}===3&&${turns}===${count}`, 'nothing is lost'); await sleep(500); assert.equal((await model({})).unloads, 0, 'what was loaded before the question stays'); await p.until(`/^模型已載入/.test(${card})`, 'and the line says so');
    const prompt = 'A small wooden boat on a calm lake at dawn, thin fog above the water, soft light from the left';
    await model({delay: 0, pace: 0, answer: `差在光線：\n\n### 哪裡不同\n\n1. 第一張最亮\n   - 天空佔一半\n2. 其他兩張偏暗\n\n| 圖 | 尺寸 | 光 |\n| --- | --- | --- |\n| 1 | 1920x1080 | 光線柔和，天空佔了畫面的一半，水面有一層薄霧，遠處看得到山的輪廓。 |\n\n可以這樣寫：\n\n\`\`\`text\n${prompt}\n\`\`\`\n\n<img src=x onerror="window.bad=1">`});
    await p.key('Enter', 13); await answered('差在光線'); const sent = (await model({})).asked;
    assert.deepEqual([sent.stream, sent.messages.at(-1).images.length, sent.messages.at(-1).content], [true, 3, '這三張有什麼不同？']); assert.equal(sent.messages.some(m => m.content === '你好'), true, 'the conversation goes along');
    const picture = Buffer.from(sent.messages.at(-1).images[1], 'base64'); let at = 2; while (picture[at + 1] < 0xC0 || picture[at + 1] > 0xC3) at += 2 + picture.readUInt16BE(at + 2); // The head of a JPEG file names its size.
    assert.deepEqual([picture.readUInt16BE(at + 7), picture.readUInt16BE(at + 5)], [2048, 1024], 'a large picture is made smaller');
    assert.deepEqual(await p.run(`[document.querySelectorAll('.answer img').length,window.bad??0,!!document.querySelector('.turn:last-child ol ul li'),!!document.querySelector('.turn:last-child table td')]`), [0, 0, true, true], 'an answer is words, never a part of the page'); await weights('an answer');
    assert.equal(await p.run(`getComputedStyle(document.querySelector('.turn:last-child .answer p')).fontWeight`), '400', 'a long text is light, so that what the model stresses stands out');
    for (const [w, h] of sizes) { await p.size(w, h); await tidy('a conversation at ' + w); await look('answer-' + w);
      assert.deepEqual(await p.run(`['th:nth-child(2)','td:nth-child(2)'].map(s=>{const r=document.createRange();r.selectNodeContents(document.querySelector('.turn:last-child '+s));return r.getClientRects().length;})`), [1, 1], 'a short value stays in one line at ' + w); }
    assert.equal(await p.run(`getComputedStyle(document.querySelector('.turn:last-child h4')).marginBottom`), '0px', 'a heading belongs to what is below it');
    // The prompt of an answer goes into the box of the canvas, and back out.
    await p.size(1366, 768); await p.type('#prompt', 'mine'); await p.run(`document.querySelector('.code [data-do=prompt]').scrollIntoView({block:'center'})`); await p.click('.code [data-do=prompt]');
    await p.until(`document.querySelector('#prompt').value===${JSON.stringify(prompt)}&&document.activeElement.id==='prompt'`); await look('to-prompt'); await p.click('#undoArchive'); assert.equal(await p.run(`document.querySelector('#prompt').value`), 'mine');
    await p.size(1000, 768); await p.click('.code [data-do=prompt]'); assert.equal(await p.run(visible), false, 'on a small window the panel makes way for the box'); await p.size(1366, 768); await p.type('#prompt', '');
    // The info of the picture and the gallery lie over it. It is still there when they close.
    await p.click('#talkOpen'); await p.until(visible); await p.click('#canvasInfo'); assert.deepEqual(await p.run(`[${visible},document.querySelector('#talkOpen').getAttribute('aria-expanded')]`), [false, 'false']); await tidy('info over the conversation');
    await p.click('#infoClose'); assert.equal(await p.run(visible), true); await p.click('#historyToggle'); await p.run(`hideToast()`); await tidy('the gallery over the conversation'); await p.click('#historyClose'); assert.equal(await p.run(`document.querySelector('#history').hidden&&${visible}`), true, 'and it is there again');
    // An answer that ends while the panel is closed leaves a dot. Escape closes the panel.
    await model({answer: '寫好了。', delay: .6}); await ask('再說一次'); await p.key('Escape', 27); assert.equal(await p.run(visible), false); await p.until(`document.querySelector('#talkOpen').classList.contains('news')`, 'the dot'); await look('news');
    await p.until(`hardware?.lease?.state==='free'`, 'the model leaves with the panel'); for (let n = 0; n < 50 && (await model({})).loaded; n++) await sleep(100); assert.equal((await model({})).loaded, false);
    await p.click('#talkOpen'); await answered('寫好了。'); assert.equal(await p.run(`document.querySelector('#talkOpen').classList.contains('news')`), false);
    // Asked again, the same question gets another answer in its place.
    await model({answer: '換一個說法。', delay: 0}); const before = await p.run(turns); const repeat = async () => { await p.hover('.turn:last-child'); await p.click('.turn:last-child .talk-deeds button:last-child'); }; await repeat(); await answered('換一個說法。'); assert.equal(await p.run(focus), 'talkText'); assert.equal(await p.run(turns), before);
    await model({refuse: 'x'}); await repeat(); await p.until(`${ready}&&${text('#toastText')}==='Ollama 沒有完成這次回答。\\n模型的程式說：x'`, 'it did not work'); assert.equal(await p.run(last('.answer')), '換一個說法。', 'the earlier answer is still there'); await model({refuse: ''}); await p.click('#toastClose');
    // A reload brings everything back, and the answer goes on where it was.
    await model({answer: '第一句。' + '然後還有下一句。'.repeat(60), pace: .02}); await ask('長一點'); await p.until(`${last('.answer')}.length>70`, 'a part is there'); await p.go(HOME);
    await p.until(`${visible}&&${turns}===${before + 1}&&${ready}&&${last('.answer')}.length===${4 + 8 * 60}&&${last('.talk-note')}===''`, 'the conversation is back, with all of the answer'); assert.equal(await p.run(`${last('.answer')}.startsWith('第一句。然後')`), true); assert.equal(await p.run(`document.querySelectorAll('.asked-pictures img').length`), 4); await look('after-reload');
    // Another conversation, the list of the earlier ones, and one that is deleted by mistake.
    await model({answer: '藍色。', pace: 0}); await p.click('#talkNew'); await p.until(`document.querySelectorAll('.talk-row').length===1`); await ask('一種顏色'); await answered('藍色。'); assert.equal((await model({})).asked.messages.length, 2, 'the rules and the question, nothing of before');
    await p.click('#talkNew'); await p.until(`document.querySelectorAll('.talk-row').length===2`); for (const [w, h] of sizes) { await p.size(w, h); await tidy('earlier conversations at ' + w); await look('earlier-' + w); } await p.size(1366, 768); await weights('earlier conversations');
    // One conversation is answered while another one is looked at.
    await model({answer: '慢慢來。'.repeat(20), pace: .02}); await ask('慢的'); await p.click('#talkNew'); await p.until(`document.querySelector('.talk-row small')?.textContent==='回答中…'`, 'the list says so');
    await p.type('#talkText', '再一題'); await p.key('Enter', 13); assert.deepEqual([await p.run(text('#toastText')), await p.run(box)], ['上一段對話還在回答，答完再送。', '再一題']); await p.type('#talkText', '');
    await p.until(`${text('#toastText')}==='上一段對話回答好了。'&&/\\d/.test(${text('.talk-row small')})`, 'it is told');
    // Several are deleted one after another: only the rows below move, and the message leaves the head of the panel free.
    const heads = `[...document.querySelectorAll('.talk-start :is(h3,h4),.talk-row:first-of-type')].map(e=>Math.round(e.getBoundingClientRect().top)).join()`, stand = await p.run(heads);
    await p.hover('.talk-row'); await p.click('.talk-row .icon'); await p.until(`document.querySelectorAll('.talk-row').length===2`); await model({pace: 0}); assert.equal(await p.run(heads), stand, 'the next one is at the same place');
    await p.hover('.talk-row'); await p.click('.talk-row .icon'); await p.until(`document.querySelectorAll('.talk-row').length===1`); await p.size(390, 844); await tidy('a message on a phone'); await look('message-phone'); await p.click('#talkNew'); await p.size(1366, 768); await p.click('#undoArchive'); await p.until(`document.querySelectorAll('.talk-row').length===2`, 'it is back');
    await p.click('.talk-past'); await answered('藍色。'); assert.equal(await p.run(turns), 1);
    // On a phone with its keyboard and a picture, the first press on the button sends. Nothing moves away under the finger, and a long question leaves the buttons in sight.
    await p.phone(390, 844); await bring('paste', 'ClipboardEvent', 'clipboardData'); await p.until(`${tiles}===1`); await p.click('#talkText'); await p.phone(390, 420); const hand = fingersOf(p), seen = `(r=>r.top>=0&&r.bottom<=innerHeight&&document.querySelector('#talkSend').contains(document.elementFromPoint(r.x+r.width/2,r.bottom-4)))(document.querySelector('#talkSend').getBoundingClientRect())`;
    await p.type('#talkText', '很長的問題'.repeat(80)); await sleep(150); assert.equal(await p.run(seen), true, 'the button beside a long question'); await look('keyboard-long'); await model({answer: '看過了。'});
    await p.type('#talkText', '這張呢？'); await sleep(150); assert.equal(await p.run(seen), true); await look('keyboard'); await hand.press(await hand.box('#talkSend')); await p.until(`${box}===''`, 'one press is enough', 3000); await answered('看過了。'); await p.touch(false); await p.size(1366, 768);
    // Another Ollama crowds the card: the sign says so, a word before the question, and a button that asks it to leave. Ours stays.
    const ours = (await model({})).unloads; await other({loaded: true, vram: 5400 * 2 ** 20}); await p.until(`${isle.says}==='顯存被佔用'&&document.querySelector('#isle').dataset.tone==='need'&&/^另一個 Ollama（guest:7b）佔用 5.3 GB 顯存。/.test(${card})`, 'the warning');
    await tidy('a warning'); await look('warning'); await isle.open(); assert.equal(await p.run(shown('#outsideFree')), true); await tidy('the warning beside the card'); await look('warning-card'); await isle.shut();
    await p.size(390, 844); await tidy('a warning on a phone'); await look('warning-phone'); await p.size(1366, 768);
    await p.click('#talkFree'); await p.until(`/^已讓出顯卡/.test(${text('#toastText')})`); await p.until(`${isle.says}!=='顯存被佔用'&&!/另一個/.test(${card})`, 'the warning goes');
    assert.deepEqual([(await other({})).unloads, (await model({})).unloads], [1, ours]);
    // A picture that was sent during an answer takes the card behind it, and the line says so at once.
    await control({steps_delay: .04}); await model({answer: '慢慢來。'.repeat(15), pace: .03}); await ask('先回答我'); await p.until(`${last('.answer')}.length>4`); await send('another boat'); await p.until(`${isle.says}==='等待顯卡'`, 'the picture waits'); await isle.open(); await p.until(`/對話/.test(${text('#isleWay .now')})`, 'the picture says what it waits for'); await isle.shut();
    await p.until(ready); assert.equal(await p.run(card), '正在生圖，送出後排在它後面。'); await p.until(finished(2)); await control({steps_delay: .01}); await model({pace: 0});
    // While a style is trained the line says so before a question, and the question says what it waits for. It can be taken back.
    await p.run(`(()=>{window.realFetch=window.fetch;window.fetch=async(u,o)=>{
      if(u==='/api/gpu-status'){const r=await (await realFetch(u,o)).json();return Response.json({...r,lease:{state:'busy',mine:true,environment:'test',task:'train',label:'訓練畫風',seconds:5400,waiting:[]}});}
      if(u!=='/api/talk')return realFetch(u,o);
      return new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(JSON.stringify({state:'wait',text:'顯卡由本工作台使用中（訓練畫風，已 5400 秒），做完這一步就會讓出來'})+'\\n'));o.signal.addEventListener('abort',()=>c.error(o.signal.reason));}}));};})()`);
    await p.until(`${card}==='正在訓練畫風。送出後，訓練會先讓出顯卡。'`, 'it says who has the card'); await tidy('a training'); await look('training'); await ask('訓練時問的');
    await p.until(`${last('.talk-wait strong')}==='排隊中'&&${last('.talk-wait')}.includes('訓練畫風')`, 'the question waits'); await tidy('a question during a training'); await look('training-waits');
    await p.size(390, 844); await tidy('a question during a training on a phone'); await look('training-waits-phone'); await p.size(1366, 768);
    // It stands in the list of what waits, and can be taken back there too.
    const waits = `[...document.querySelectorAll('#queueList li')].find(x=>x.querySelector('b').textContent==='訓練時問的')`;
    await p.run(`document.querySelector('#lineOpen').click()`); await p.until(`${waits}?.querySelector('small').textContent==='對話，等顯示卡'&&${waits}.querySelector('button').textContent==='取消'`, 'the list has the question'); await look('in-the-list');
    await p.run(`${waits}.querySelector('button').click()`); await p.until(`!${waits}`, 'it leaves the list'); await p.click('#queueDialog .image-preview-close'); await p.until(`!document.querySelector('#queueDialog').open`);
    await p.until(`${ready}&&${box}==='訓練時問的'`, 'it is taken back'); await p.run(`window.fetch=realFetch`); await p.type('#talkText', ''); await p.until(`!/訓練/.test(${card})`, 'the training is over');
    // The words of an error stand in the place of the answer, and the question can be sent again.
    await model({refuse: 'x'}); await ask('會壞掉的'); await p.until(`${ready}&&${last('.talk-note.error')}==='Ollama 沒有完成這次回答。\\n模型的程式說：x'`, 'the error'); await tidy('an error'); await look('error');
    await p.run(`hideToast()`); await repeat(); await p.until(`${ready}&&${last('.talk-note.error')}==='Ollama 沒有完成這次回答。\\n模型的程式說：x'`, 'it fails again');
    assert.equal(await p.run(shown('#toast')), false, 'it is said once, in its place'); await model({refuse: '', answer: '這次成功了。'}); await repeat(); await answered('這次成功了。'); assert.equal(await p.run(shown('.talk-note.error')), false);
    p.problems.splice(0, p.problems.length, ...p.problems.filter(x => !/api\/talk/.test(x))); // The reload and the stops cut their connections.
  },
  // Two tabs with one conversation, and what else a person does beside the canvas while an answer comes.
  async tabs() {
    const url = HOME, model = values => control(values, ollama).then(r => r.json());
    const all = `[...document.querySelectorAll('.turn')].map(t=>t.querySelector('.asked').textContent+'>'+t.querySelector('.answer').textContent+'|'+t.querySelector('.talk-note').textContent)`;
    const box = `document.querySelector('#talkText').value`, focus = `document.activeElement.id`, tiles = `document.querySelectorAll('#talkPictures .ref').length`, rows = `document.querySelectorAll('.talk-row').length`;
    const last = part => `(document.querySelector('.turn:last-child ${part}')?.textContent??'')`, ready = `${text('#talkSend')}==='送出'&&!!document.querySelector('.turn')`, note = text('#toastText');
    const click = async (page, what) => { await page.send('Page.bringToFront'); await page.click(what); }; // A tab behind another one draws nothing.
    const go = async page => { await page.send('Page.bringToFront'); await page.go(url); await page.until(`performance.getEntriesByType('paint').length>0`, 'the page is drawn'); await page.run(`new Promise(f=>requestAnimationFrame(()=>requestAnimationFrame(f)))`); }; // The browser drops keys that come earlier.
    const ask = async (page, words) => { await page.send('Page.bringToFront'); await page.type('#talkText', words); await page.key('Enter', 13); await page.until(`${box}===''`, 'the question leaves the box'); };
    const says = (page, wanted, what) => page.until(`${ready}&&JSON.stringify(${all})===${JSON.stringify(JSON.stringify(wanted))}`, what);
    const history = async () => (await model({})).asked.messages.slice(1).map(m => m.content);
    const q = person(await browser.page(1366, 768)); await go(q); // The second tab.
    await model({answer: '甲', pace: 0}); await click(p, '#talkOpen'); await click(q, '#talkOpen'); await q.until(shown('.talk-hello'), 'the empty panel'); await p.pick('#talkModel', 'ollama'); await q.until(`document.querySelector('#talkModel').value==='ollama'`, 'the other tab follows');
    await ask(p, '一'); await says(p, ['一>甲|'], 'the first answer'); await q.until(`${rows}===1`, 'the other tab has it in its list'); await click(q, '.talk-past'); await says(q, ['一>甲|'], 'it is there too');
    await model({answer: '乙'}); await ask(q, '二'); await says(q, ['一>甲|', '二>乙|'], 'the second answer'); await says(p, ['一>甲|', '二>乙|'], 'the first tab shows it');
    // The other tabs do not hear of it from this one, only from the workbench, and one that asks at once may not know it yet. Nothing gets lost, and the model gets the whole conversation.
    await q.run(`BroadcastChannel.prototype.postMessage=()=>{}`); await model({answer: '丙'}); await ask(q, '三'); await says(q, ['一>甲|', '二>乙|', '三>丙|']);
    await model({answer: '丁'}); await ask(p, '四'); await says(p, ['一>甲|', '二>乙|', '三>丙|', '四>丁|'], 'both are there'); assert.deepEqual(await history(), ['一', '甲', '二', '乙', '三', '丙', '四']);
    await go(q); const four = ['一>甲|', '二>乙|', '三>丙|', '四>丁|']; await says(q, four, 'and after a reload');
    // An answer that another tab writes is no broken one. A question that comes meanwhile waits for it.
    const long = '慢慢寫。'.repeat(30); await model({answer: long, pace: .03}); await ask(p, '五');
    await q.until(`${last('.answer')}.length>3&&${last('.talk-note')}==='另一個分頁正在回答這一題。'`, 'the other tab says who answers'); assert.equal(await q.run(`document.querySelector('.turn:last-child .talk-deeds button:last-child').checkVisibility()`), false, 'and does not offer to ask again');
    await ask(q, '六'); await q.until(`${last('.talk-wait')}.includes('排隊中另一個分頁還在回答上一題')`, 'it waits'); await model({answer: '己', pace: .03});
    const six = [...four, '五>' + long + '|', '六>己|']; await says(q, six, 'then it is answered'); await says(p, six, 'and the first tab shows it'); assert.deepEqual((await history()).slice(-3), ['五', long, '六'], 'with the whole answer before it');
    // The list says so as well. When the tab that answers goes away, the part stands there as what it is.
    await click(q, '#talkNew'); await q.until(`${rows}===1`); await model({answer: '長'.repeat(300), pace: .03}); await ask(p, '七'); await q.until(`${text('.talk-row small')}==='回答中…'&&!document.querySelector('.talk-row .icon')`, 'the list says that it is being answered');
    await click(q, '.talk-past'); await q.until(`${last('.talk-note')}==='另一個分頁正在回答這一題。'`); await p.until(`${last('.answer')}.length>70`); await go(p);
    for (const page of [p, q]) await page.until(`${last('.talk-note')}===''&&${last('.answer')}.length===300`, 'it is written to its end', 40000); assert.equal(await p.run(last('.answer')), await q.run(last('.answer')));
    // Deleted here, gone there. Taken back, it is there again, and the box has the focus.
    await model({pace: 0, answer: '好'}); for (const page of [p, q]) { await click(page, '#talkNew'); await page.until(`${rows}===1&&!!document.querySelector('.talk-row .icon')`); }
    await p.send('Page.bringToFront'); await p.hover('.talk-row'); await click(p, '.talk-row .icon'); await p.until(`${rows}===0`); await q.until(`${rows}===0`, 'the other list'); await click(p, '#undoArchive'); await q.until(`${rows}===1`); await p.until(`${rows}===1`); assert.equal(await p.run(focus), 'talkText');
    // A reload keeps the pictures of a draft as well as its words. The browser needs a moment to store them, and longer on a busy computer.
    const stored = `new Promise(f=>{indexedDB.open('noctq.talk',1).onsuccess=e=>{const db=e.target.result;db.transaction('talks').objectStore('talks').getAll().onsuccess=e=>{db.close();f(e.target.result.some(t=>t.id.startsWith('draft.')&&t.pictures.length===1));};};})`;
    await p.run(`(async()=>{const cv=document.createElement('canvas');cv.width=cv.height=64;cv.getContext('2d').fillRect(0,0,40,40);const d=new DataTransfer();d.items.add(new File([await new Promise(f=>cv.toBlob(f))],'x.png',{type:'image/png'}));document.querySelector('#talkText').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:d}));})()`);
    await p.until(`${tiles}===1`); await p.type('#talkText', '這是什麼？'); await p.until(stored, 'the picture is stored'); await go(p); await p.until(`${tiles}===1&&${box}==='這是什麼？'`, 'the draft is whole');
    await click(p, '#talkSend'); await p.until(`${ready}&&${last('.answer')}==='好'`); assert.equal((await model({})).asked.messages.at(-1).images.length, 1); await go(p); await p.until(`${last('.answer')}==='好'`); assert.equal(await p.run(tiles), 0, 'it was sent');
    // A model of the other engine.
    await p.pick('#talkModel', 'basalt:Fast-35B-Uncensored'); await ask(p, '換你'); await p.until(`${ready}&&${last('.answer')}.includes('人物')`, 'Basalt answers'); await p.until(`${text('#talkCardText')}==='模型已載入，會馬上回答。'`, 'its model stays'); await p.until(`/Fast/.test(${text('#leaseModel')})`, 'the line about the card names it');
    await click(p, '#talkFree'); await p.until(`/^要先載入模型/.test(${text('#talkCardText')})`, 'and leaves'); assert.equal(await p.run(focus), 'talkText');
    // The report about a picture does not come over the box in the middle of a word. Without one it opens by itself.
    await click(p, '#talkNew'); await p.file('#file1', [path.join(folder, 'base.png')]); await p.until(`!!slots[0]`);
    await p.run(`(()=>{const real=window.fetch;window.fetch=async(u,...r)=>{if(u!=='/api/describe')return real(u,...r);await new Promise(f=>setTimeout(f,600));return Response.json({prompt:'Soft light',prompt_pair:{en:'Soft light',zh:'柔和的光'}});};})()`);
    await click(p, '#talkText'); await p.run(`void describe(0)`); await p.send('Input.insertText', {text: '一邊等'}); await p.until(`!reading&&${note}==='中英分析已完成。'&&${text('#undoLabel')}==='查看'`, 'it is ready'); await p.send('Input.insertText', {text: '一邊寫'});
    assert.deepEqual(await p.run(`[${box},${focus},document.querySelector('#styleAnswer').hidden]`), ['一邊等一邊寫', 'talkText', true]); await tidy('a report that waits');
    await click(p, '#undoArchive'); await p.until(shown('#styleAnswer'), 'the message leads to it'); await p.key('Escape', 27); await p.until(`document.querySelector('#styleAnswer').hidden&&${focus}==='talkText'`, 'back in the box');
    if (!await p.run(shown('#insight summary'))) await click(p, '#addImage'); await click(p, '#insight summary'); await click(p, '#viewReport'); await p.until(shown('#styleAnswer'), 'and later it is found where the next one is asked for'); assert.equal(await p.run(`document.querySelector('#insight').open`), false); await p.key('Escape', 27); await p.until(`document.querySelector('#styleAnswer').hidden&&${focus}==='talkText'`, 'back in the box again');
    await p.type('#talkText', ''); await p.key('Backspace', 8); await p.until(`${box}===''`); await p.run(`document.querySelector('#prompt').focus()`); await p.run(`void describe(0)`); await p.until(shown('#styleAnswer'), 'nobody writes, so it opens'); await p.key('Escape', 27);
    // A browser that stores nothing still has the conversation: it is on the workbench. It says something only when that is not so.
    await q.send('Page.addScriptToEvaluateOnNewDocument', {source: `Object.defineProperty(window,'indexedDB',{value:undefined})`}); await go(q); await q.until(shown('.talk-hello')); await q.pick('#talkModel', 'ollama'); await model({answer: '有'}); await ask(q, '還在嗎'); await says(q, ['還在嗎>有|']);
    assert.equal(await q.run(`/沒有存下對話/.test(${note})`), false); await click(q, '#talkNew'); await q.until(`${rows}>0&&document.querySelector('.talk-past span').textContent==='還在嗎'`, 'it is in the list'); await click(q, '.talk-past'); await says(q, ['還在嗎>有|'], 'and opens');
    assert.deepEqual(q.problems, [], 'the console of the second tab');
    p.problems.splice(0, p.problems.length, ...p.problems.filter(x => !/api\/talk/.test(x))); // The reload cut its connection.
  },
  // The computer goes on with an answer when its tab is loaded again. Nobody loses it, whoever needs it next.
  async reload() {
    const model = values => control(values, ollama).then(r => r.json()), sent = async () => (await model({})).asked.messages.filter(m => m.role !== 'system').map(m => m.content);
    const all = `[...document.querySelectorAll('.turn')].map(t=>t.querySelector('.asked').textContent+'>'+t.querySelector('.answer').textContent+'|'+t.querySelector('.talk-note').textContent)`;
    const last = part => `(document.querySelector('.turn:last-child ${part}')?.textContent??'')`, box = `document.querySelector('#talkText').value`, theirs = `${last('.talk-note')}==='另一個分頁正在回答這一題。'`;
    const front = page => page.send('Page.bringToFront'), go = async page => { await front(page); await page.go(HOME); await page.until(`performance.getEntriesByType('paint').length>0`, 'the page is drawn'); await page.run(`new Promise(f=>requestAnimationFrame(()=>requestAnimationFrame(f)))`); };
    const ask = async (page, words) => { await front(page); await page.type('#talkText', words); await page.key('Enter', 13); await page.until(`${box}===''`, 'the question leaves the box'); };
    const says = (page, wanted, what) => page.until(`${text('#talkSend')}==='送出'&&JSON.stringify(${all})===${JSON.stringify(JSON.stringify(wanted))}`, what).catch(async e => { throw Error(e.message + '\nIt says ' + JSON.stringify(await page.run(all)) + '\nThe model was sent ' + JSON.stringify(await sent())); });
    const q = person(await browser.page(1366, 768)); await go(q); // The second tab.
    // The next question waits in the second tab, and the first one is loaded again in the middle of its answer. The question goes out with all of it.
    const long = '慢慢寫。'.repeat(40); await model({answer: long, pace: .03, delay: 0}); await front(p); await p.click('#talkOpen'); await ask(p, '一'); await p.until(`${last('.answer')}.length>3`);
    await front(q); await q.click('#talkOpen'); await q.until(shown('.talk-past')); await q.click('.talk-past'); await q.until(theirs, 'the first tab answers'); await ask(q, '二'); await q.until(`${last('.talk-wait')}.includes('另一個分頁還在回答上一題')`, 'it waits');
    await model({answer: '乙'}); await go(p); await q.until(`${last('.talk-wait')}==='排隊中上一題還沒答完'`, 'it says what it waits for'); assert.equal(await q.run(`document.querySelector('.turn .talk-note').textContent`), '', 'nothing was cut off');
    const two = ['一>' + long + '|', '二>乙|']; await says(q, two, 'both answers'); assert.deepEqual(await sent(), ['一', long, '二'], 'the whole answer goes along'); await says(p, two, 'the first tab shows them');
    // The same before its first word, and the first connection for it breaks.
    await model({answer: '丙', pace: 0, delay: 3}); await ask(p, '三'); await p.until(`${last('.talk-wait strong')}==='正在讀你的問題'`); await q.until(theirs); await ask(q, '四'); await q.until(`${last('.talk-wait')}.includes('另一個分頁還在回答上一題')`);
    await q.run(`(()=>{const real=window.fetch;window.sought=0;window.fetch=(u,...r)=>/^.api.talk.[^/]+$/.test(u)&&!window.sought++?Promise.reject(new TypeError('cut')):real(u,...r);})()`);
    await model({delay: 0}); await go(p); const four = [...two, '三>丙|', '四>丙|']; await says(q, four, 'both answers again'); assert.deepEqual((await sent()).slice(-3), ['三', '丙', '四']); assert.ok(await q.run(`sought`) > 1, 'it asked a second time'); await says(p, four, 'in the first tab too');
    // Taken back while it waits, the question is in the box again, and the answer before it is not lost.
    await model({answer: '戊', delay: 4}); await ask(p, '五'); await p.until(`${last('.talk-wait strong')}==='正在讀你的問題'`); await q.until(theirs); await ask(q, '六'); await model({delay: 0}); await go(p); await q.until(`${last('.talk-wait')}==='排隊中上一題還沒答完'`);
    await front(q); await q.click('#talkSend'); await q.until(`${box}==='六'&&${text('#talkSend')}==='送出'&&${all}.length===5`, 'it is taken back'); await q.click('#talkSend'); const six = [...four, '五>戊|', '六>戊|'];
    await says(q, six, 'sent again'); assert.deepEqual((await sent()).slice(-3), ['五', '戊', '六']); await says(p, six, 'and in the first tab');
    // Asked again, and the page is loaded again after the first words: the new answer comes to its end, and the earlier one does not come back.
    const again = async () => { await front(p); await p.hover('.turn:last-child'); await p.click('.turn:last-child .talk-deeds button:last-child'); }, reads = () => p.until(`['正在載入模型','正在讀你的問題'].includes(${last('.talk-wait strong')})`, 'the model has the question');
    await model({answer: '舊的', delay: 0}); await front(p); await p.click('#talkNew'); await ask(p, '題目'); await says(p, ['題目>舊的|'], 'the earlier answer');
    const fresh = '新的回答。'.repeat(40), renewed = ['題目>' + fresh + '|']; await model({answer: fresh, pace: .03}); await again(); await p.until(`${last('.answer')}.startsWith('新的')`, 'the new answer begins'); await go(p); await says(p, renewed, 'the new answer is whole');
    // Before its first word too. The other tab says who answers.
    const opens = async wanted => { await front(q); await q.click('#talkNew'); await q.until(shown('.talk-past')); await q.click('.talk-past'); await says(q, wanted, 'the other tab has it'); }; await opens(renewed);
    await model({answer: '更新的', pace: 0, delay: 3}); await again(); await reads(); await q.until(theirs, 'the first tab answers'); await go(p); const newer = ['題目>更新的|']; await says(p, newer, 'the newer answer'); await says(q, newer, 'there too');
    // When nothing comes of it, the earlier answer is still good: after an error, and when the workbench was started anew and knows nothing of the question. The other tab looks at something else, or it would bring the answer.
    await front(q); await q.click('#talkNew'); await model({answer: '', error_line: 'x', delay: 3}); await again(); await reads(); await go(p); await p.until(`${text('#toastText')}.endsWith('模型的程式說：x')`, 'it says why'); await says(p, newer, 'the earlier answer after an error');
    const {identifier} = await p.send('Page.addScriptToEvaluateOnNewDocument', {source: `(()=>{const real=window.fetch;window.fetch=(u,...r)=>/^.api.talk.[^/]+$/.test(u)?Promise.resolve(Response.json({},{status:404})):real(u,...r);})()`});
    await model({answer: '沒人聽到', error_line: ''}); await again(); await reads(); await go(p); await says(p, newer, 'the earlier answer after a new start'); await p.send('Page.removeScriptToEvaluateOnNewDocument', {identifier}); await go(p); await says(p, newer, 'and it is kept');
    // The next question waits in the other tab for an answer that is asked for again. Nothing comes of that, so it takes the earlier one along.
    await opens(newer); await model({answer: '', error_line: 'x', delay: 3}); await again(); await reads(); await q.until(theirs); await ask(q, '然後呢'); await q.until(`${last('.talk-wait')}.includes('另一個分頁還在回答上一題')`); await go(p);
    await q.until(`${text('#talkSend')}==='送出'&&${last('.talk-note.error')}!==''`, 'the next question went out'); assert.deepEqual(await sent(), ['題目', '更新的', '然後呢']); assert.equal((await q.run(all))[0], newer[0]);
    // Somebody asks something else before the first word of 再問一次: the earlier answer is back, and the workbench does not go on with what nobody waits for.
    await front(q); await q.click('#talkNew'); await front(p); await p.click('#talkNew'); await model({answer: '舊的', error_line: '', delay: 0}); await ask(p, '另一題'); await says(p, ['另一題>舊的|'], 'one more conversation');
    await model({delay: 25}); await again(); await reads(); await sleep(300); await model({answer: '馬上', delay: 0}); await ask(p, '先問這個'); await p.until(`${last('.answer')}==='馬上'`, 'it is answered at once', 10000); await says(p, ['另一題>舊的|', '先問這個>馬上|'], 'the earlier answer stays'); assert.deepEqual(await sent(), ['另一題', '舊的', '先問這個']);
    // The tab of 再問一次 is closed. The other one asked something and took it back, and then asks the same again. Nothing comes of that either, and the earlier answer is still there.
    await p.click('#talkNew'); await ask(p, '第三題'); await says(p, ['第三題>馬上|'], 'a third conversation'); await opens(['第三題>馬上|']); await model({answer: '', error_line: 'x', delay: 6}); await again(); await reads(); await q.until(theirs); await ask(q, '等一下'); await p.send('Page.navigate', {url: 'about:blank'});
    await q.until(`${last('.talk-wait')}==='排隊中上一題還沒答完'`); await q.click('#talkSend'); await q.until(`${box}==='等一下'&&${text('#talkSend')}==='送出'`, 'it is taken back'); await q.click('.turn:last-child .talk-deeds button:last-child'); await model({delay: 0}); await q.until(`${text('#toastText')}.endsWith('模型的程式說：x')`, 'it says why'); await says(q, ['第三題>馬上|'], 'the earlier answer after two tries');
    // A question that was too long goes out once more with less beside it, and the page is loaded again right then. The model does not write that answer twice.
    await go(p); await p.click('#talkNew'); await model({refuse: 'request (9000 tokens) exceeds the available context size (7500 tokens)', error_line: ''});
    await p.run(`(()=>{const real=window.fetch,open=new Promise(ok=>{window.letGo=ok;});let n=0;window.fetch=(u,...r)=>u==='/api/talk'&&r[0]?.method==='POST'&&++n===2?(window.second=true,open.then(()=>real(u,...r))):real(u,...r);})()`);
    const {chats} = await model({}); await ask(p, '很長的題目'); await p.until('window.second', 'it goes out again'); await model({refuse: '', answer: '短的', delay: 3}); await p.run('letGo()'); await reads(); for (let n = 0; n < 200 && (await model({})).chats === chats; n++) await sleep(20);
    await sleep(300); await go(p); await says(p, ['很長的題目>短的|'], 'the answer'); assert.equal((await model({})).chats, chats + 1, 'it was asked once');
    for (const page of [p, q]) page.problems.splice(0, page.problems.length, ...page.problems.filter(x => !/api\/talk/.test(x))); // The reloads cut their connections.
    assert.deepEqual(q.problems, [], 'the console of the second tab');
  },
  // Thin letters and weak grey were hard to read.
  async letters() {
    assert.equal(await p.run(`['body','#submit','#prompt','#aboutWords'].some(s=>/JhengHei/.test(getComputedStyle(document.querySelector(s)).fontFamily))`), false, 'that font has no weight between thin and bold, and Brave takes it before Noto Sans TC');
    const weight = id => p.run(`getComputedStyle(document.querySelector('${id}')).fontWeight`);
    await p.type('#prompt', '一隻狐狸'); await p.click('#exampleMenu summary'); await weights('more');
    assert.deepEqual([await weight('.foot'), await weight('#prompt'), await weight('#backdropTitle')], ['400', '450', '600'], 'what explains, what is read, what names');
    await p.key('Escape', 27); await p.key('Escape', 27); await p.click('#settingsOpen'); for (const id of ['drawBox', 'backupBox', 'settingsMore', 'modelBox']) { await group(id); await weights('settings: ' + id); }
    assert.deepEqual([await weight('.prompt-option'), await weight('#keepWarm')], ['600', '450'], 'a name and its value differ');
    await p.run(`document.querySelector('#settingsDialog').close()`);
    // How much brighter than what lies behind it. The panel is the darkest one that explanations stand on, after the page itself.
    const contrast = (color, behind) => p.run(`((...both)=>{const [a,b]=both.map(c=>{const n=document.createElement('i');n.style.color=c;document.body.append(n);const rgb=getComputedStyle(n).color.match(/[0-9]+/g).slice(0,3).map(v=>(v/=255)<=.03928?v/12.92:((v+.055)/1.055)**2.4);n.remove();return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]+.05}).sort((x,y)=>y-x);return a/b})('${color}','${behind}')`);
    const color = id => p.run(`getComputedStyle(document.querySelector('${id}')).color`), named = name => p.run(`(()=>{const n=document.createElement('i');n.style.color='var(--${name})';document.body.append(n);const c=getComputedStyle(n).color;n.remove();return c})()`);
    const [dim, hue, plain] = [await named('dim'), await named('hue'), await named('text')];
    // The same three sizes in every group, for the name of the group, the title of a part or of what folds away, and what explains.
    const sizes = names => p.run(`[...new Set([...document.querySelectorAll('${names}')].map(e=>{const s=getComputedStyle(e);return s.fontSize+' '+s.color}))]`);
    for (const [names, size, shade] of [['.layer-name', 20, 'text'], ['.layer-title,.fold>summary>span', 15, 'dim'], ['.layer .quiet:not([data-verdict=no]),.fold>summary>small', 14, 'dim']]) assert.deepEqual(await sizes(names), [size + 'px ' + await named(shade)], names);
    await p.click('#artMenu summary'); await p.click('#styleOpen'); await weights('own style');
    assert.ok(await contrast(await color('#recipeMissing'), 'var(--raised)') >= 9.9, 'an explanation can be read'); assert.equal(await color('.foot'), dim);
    assert.ok(await contrast(await p.run(`getComputedStyle(document.querySelector('#recipeName'),'::placeholder').color`), 'var(--raised)') >= 7.2, 'and so can the hint in an empty field');
    assert.deepEqual([await color('#styleImport'), await p.run(`getComputedStyle(document.querySelector('#styleImport')).textDecorationLine`)], [plain, 'underline'], 'words to press have a line below them'); assert.equal(await p.run(`getComputedStyle(document.querySelector('.foot')).textDecorationLine`), 'none', 'an explanation has none'); await p.click('#styleClose');
    await p.file('#file1', [path.join(folder, 'base.png')]); await p.until(shown('#insight')); await p.type('#prompt', '生成一張類似的圖'); await p.until(shown('#editHint'));
    assert.equal(await color('#editHint'), dim, 'a hint that cannot be pressed does not look like it');
    const menus = ['#exampleMenu', '#regionPanel', '#insight', '#deeds'], arrows = () => p.run(`${JSON.stringify(menus)}.map(m=>getComputedStyle(document.querySelector(m+'>summary'),'::after')).map(s=>s.content!=='none'&&s.display!=='none')`);
    for (const menu of menus) assert.equal(await color(menu + '>summary'), plain, menu); assert.deepEqual(await arrows(), [true, false, false, false], 'a menu with a name shows its arrow, a sign says it itself'); await tidy('arrows');
    for (const width of [360, 390]) {
      await p.size(width, 844); await sleep(100); assert.deepEqual(await arrows(), [true, false, false, false], 'also on a phone');
      assert.equal(await p.run(`Math.abs(document.querySelector('#regionPanel').getBoundingClientRect().top-document.querySelector('#insight').getBoundingClientRect().top)<3`), true, 'the menus of the picture stay in one row');
    }
    // The words over the picture of a step can be read, whatever it shows. Here it is white, the words are taken away, and what is left behind them is measured.
    await p.size(1366, 768); await p.click('#rm1'); await control({steps_delay: .5}); await send('一隻狐狸站在樹林裡，' + '遠方有一點光，'.repeat(12)); await p.until(shown('#canvasWaiting .step-picture'), 'the picture of a step');
    await p.run(`(async()=>{const c=document.createElement('canvas');c.width=96;c.height=54;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,96,54);const url=URL.createObjectURL(await new Promise(f=>c.toBlob(f)));
      window.white=setInterval(()=>{const i=document.querySelector('#canvasWaiting .step-picture');if(i.getAttribute('src')!==url)i.src=url;for(const e of document.querySelectorAll('#canvasWaiting :is(p,button,strong,span)'))e.style.opacity=0;},10);})()`);
    for (const over of [false, true]) for (const [w, h] of [[1366, 768], [390, 844]]) {
      if (over) await p.run(`document.querySelector('.wait-words').style.setProperty('display','block','important')`);
      await p.size(w, h); await sleep(200); const shot = (await p.send('Page.captureScreenshot', {format: 'png'})).data;
      const light = await p.run(`(async()=>{const i=await createImageBitmap(new Blob([Uint8Array.from(atob('${shot}'),c=>c.charCodeAt(0))])),c=document.createElement('canvas');c.width=i.width;c.height=i.height;const x=c.getContext('2d');x.drawImage(i,0,0);
        const f=document.querySelector('#canvasWaiting').getBoundingClientRect();return ['#canvasAsked'].map(id=>document.querySelector(id)).filter(e=>e.checkVisibility()&&e.textContent).map(e=>{const r=e.getBoundingClientRect(),top=Math.max(r.top,f.top);return Math.max(...x.getImageData(r.left,top,r.width,r.bottom-top).data.filter((v,n)=>n%4<3));});})()`);
      // The words stand beside the picture or below it, so nothing lies over it. Where nobody says them, they lie over it, and can be read there too.
      if (over) assert.equal(light.length, 1); else { assert.equal(light.length, 0); assert.deepEqual(await p.run(`((a,b)=>[!!a.width&&(a.left>=b.right-1||a.top>=b.bottom-1),${text('#aboutWords')}.startsWith('一隻狐狸站在樹林裡')])(document.querySelector('#aboutWords').getBoundingClientRect(),document.querySelector('#canvasWaiting').getBoundingClientRect())`), [true, true], 'the words are clear of the picture at ' + w); }
      for (const v of light) assert.ok(await contrast(dim, `rgb(${v},${v},${v})`) >= 4.5, `the words over a white picture at ${w}: ${light}`);
    }
    await p.run(`clearInterval(white)`);
    // The same for the island, closed and open, with a white page behind it.
    await p.run(`{const d=document.createElement('div');d.id='behind';document.body.append(d);Object.assign(d.style,{position:'fixed',inset:'0',background:'#fff',zIndex:65});}`);
    for (const [w, h] of [[1366, 768], [390, 844]]) for (const [open, words] of [[false, ['#isleSay', '#isleStep']], [true, ['#isleSub', '#isleWay .next>.i-n', '#isleWay .done>.i-n', '#isleWay .now>.i-num', '.i-facts', '.i-cap']]]) {
      await p.size(w, h); await p.until(shown('#isleSay')); if (open) await isle.open(); await sleep(250);
      const seen = await p.run(`${JSON.stringify(words)}.map(q=>document.querySelector(q)).filter(e=>e?.checkVisibility()).map(e=>{const r=e.getBoundingClientRect();window.pale=[...(window.pale??[]),e];e.style.opacity=0;return [r.left,r.top,r.width,r.height,getComputedStyle(e).color];})`);
      await sleep(80); const shot = (await p.send('Page.captureScreenshot', {format: 'png'})).data; await p.run(`pale.forEach(e=>{e.style.opacity='';});pale=[]`);
      const light = await p.run(`(async()=>{const i=await createImageBitmap(new Blob([Uint8Array.from(atob('${shot}'),c=>c.charCodeAt(0))])),c=document.createElement('canvas');c.width=i.width;c.height=i.height;const x=c.getContext('2d');x.drawImage(i,0,0);
        return ${JSON.stringify(seen)}.map(([l,t,w,h])=>Math.max(...x.getImageData(l,t,w,h).data.filter((v,n)=>n%4<3)));})()`);
      assert.ok(seen.length >= (open ? 5 : 1), 'the words are there'); for (const [n, v] of light.entries()) assert.ok(await contrast(seen[n][4], `rgb(${v},${v},${v})`) >= 4.5, `${words[n]} of the island over white at ${w}: ${seen[n][4]} on ${v}`);
      if (open) await isle.shut();
    }
    await p.run(`document.querySelector('#behind').remove()`); await p.size(1366, 768); await p.click('#emergencyStop'); await p.until(`!data.active`);
  },
  async reach() {
    const {bad, tell, see, step} = walk();
    await p.phone(390, 844); await sleep(200);
    await see('home'); await p.phone(390, 844); await p.click('#homeAll'); await p.until('studio.onWall()'); await see('the wall'); for (const [w, h] of [[390, 844], [844, 390]]) { await p.phone(w, h); await sleep(150); await aside(tell, `the wall ${w}x${h}`); }
    // A picture is opened from far down, and the way back leads to it. The wall stands as it stood.
    await p.phone(390, 844);
    for (const down of [900, 2600, 4400]) await step('the place on the wall, ' + down, async () => {
      await p.run(`desktop.scrollTop=${down}`); await sleep(400); const place = id => p.run(`(r=>[Math.round(r.top),desktop.scrollTop])(document.querySelector('#reel .tile[data-job="${id}"]').getBoundingClientRect())`);
      const [id, x, y] = await p.run(`(()=>{const t=[...document.querySelectorAll('#reel .tile')].find(t=>(r=>r.top>200&&r.bottom<620)(t.getBoundingClientRect())),r=t.getBoundingClientRect();return [t.dataset.job,r.x+r.width/2,r.y+r.height/2]})()`), was = await place(id);
      await fingersOf(p).press([x, y]); await p.until(`studio.current()==='${id}'&&!studio.onWall()`, 'it opens'); await sleep(350); await p.click('#toWall'); await p.until(`studio.onWall()`); await sleep(300); const now = await place(id);
      if (Math.abs(now[0] - was[0]) > 3) tell(`the picture stood at ${was[0]} and stands at ${now[0]} after the way back, ${down} px down`);
    });
    await p.run(`desktop.scrollTop=3000`); await sleep(200); await p.click('#reelTop'); await p.until(`desktop.scrollTop===0`, 'one press to the newest one'); await sleep(200);
    await step('library', async () => {
      const count = `document.querySelectorAll('#jobs .job').length`, over = `document.querySelector('#more').hidden`, order = `[...document.querySelectorAll('#jobs .job')].map(j=>parseInt(j.id.slice(4),16)).join()`, from = (a, b) => Array.from({length: a - b + 1}, (_, n) => a - n).join();
      // The end comes near, and more is there without a press. What somebody looks at stays where it is meanwhile, in every frame.
      const stands = async (screens, where) => {
        const [more, ...places] = await p.run(`(async()=>{const h=document.querySelector('#history'),had=${count},frame=()=>new Promise(requestAnimationFrame),seen=new Set();h.scrollTop=h.scrollHeight-h.clientHeight*${screens};
          const card=[...document.querySelectorAll('#jobs .job')].find(j=>j.getBoundingClientRect().bottom>150),look=()=>seen.add(h.scrollTop+' '+card.getBoundingClientRect().top);look();
          for(let i=0;i<400&&${count}===had;i++){await frame();look();}for(let i=0;i<5;i++){await frame();look();}return [${count}-had,...seen]})()`);
        if (more < 1 || more > 48 || places.length !== 1) tell(`${where}: ${more} more, and what is looked at stood at ${places.slice(0, 4).join(', ')}`);
      };
      const down = async (where, wanted) => { // With a finger alone.
        const hand = fingersOf(p); for (let i = 0; i < 160 && !await p.run(`${over}&&(h=>h.scrollHeight-h.clientHeight-h.scrollTop<2)(document.querySelector('#history'))`); i++) await hand.push([200, 780], [200, 160], true);
        await p.until(over, where + ' comes to its end', 3000); assert.equal(await p.run(order), wanted, where);
      };
      // A half of them lies in a folder. Some of each half is on the server only.
      const id = await p.run(`fetch('/api/folders',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({name:'一個很長很長的資料夾名稱，用來看看版面會不會壞掉',ids:Array.from({length:130},(_,n)=>(n+1).toString(16).padStart(32,'0'))})}).then(r=>r.json()).then(f=>f.id)`); await p.go(HOME);
      await p.run(`(()=>{window.calls=[];window.sends=window.fetch;window.fetch=(u,...r)=>{if(String(u).startsWith('/api/jobs?')){calls.push(u);if(window.broken)return Promise.reject(new TypeError('Failed to fetch'));}return sends(u,...r);};})()`);
      await p.click('#historyToggle'); await p.until(shown('#history')); await sleep(600); const few = await p.run(count);
      if (few > 48 || (await p.run('calls')).length) tell(`the library begins with ${few} pictures and ${await p.run('calls')}`);
      await stands(1.5, 'near the end'); await stands(1, 'at the end');
      // The server is away: it is tried once, the button stays for another try, and it works then.
      await p.run('window.broken=true'); await p.until(`(document.querySelector('#history').scrollTop=1e6,calls.length>0&&!olderBusy)`); await sleep(900);
      assert.deepEqual(await p.run(`[calls.length,document.querySelector('#more').disabled,${over},${text('#toastText')}]`), [1, false, false, '連不上工作台。請稍後再試。'], 'one try, and then the button'); await tidy('the button after a failure');
      await p.run('window.broken=false'); const had = await p.run(count); await p.run(`document.querySelector('#more').focus()`); await p.key(' ', 32); await p.until(`${count}>${had}`, 'the button brings the next ones');
      await down('the gallery', from(260, 131)); await see('library', [[390, 844], [360, 640], [300, 560], [844, 390]]); await p.phone(390, 844);
      // The same in a folder, and in what a search finds.
      await p.run(`document.querySelector('#history').scrollTop=0`); await p.click('#gallery'); await p.until(`document.querySelector('#folderDialog').open`); await see('the folders', [[390, 844], [300, 560], [844, 390]]); await p.phone(390, 844);
      await p.click(`#folderDialog [data-place="${id}"]`); await p.until(`${count}>0`); assert.ok(await p.run(count) <= 48, 'a folder begins with some of them'); await down('a folder', from(130, 1)); await see('in a folder', [[390, 844], [360, 640]]); await p.phone(390, 844);
      await p.run(`document.querySelector('#history').scrollTop=0`); await p.click('#folderEdit'); await see('the name of a folder', [[390, 844], [390, 510], [844, 390]]); await p.phone(390, 844); await p.key('Escape', 27);
      await p.run(`document.querySelector('.places [aria-pressed=true]').click()`); await p.click(`#folderDialog [data-place=""]`); await p.type('#search', '海邊'); await p.until(`${count}>0`); await p.until(`(document.querySelector('#history').scrollTop=1e6,${over})`, 'a search comes to its end'); assert.equal(await p.run(order), from(260, 1), 'all that it finds');
      await p.type('#search', '沒有這種圖'); await p.until(`${over}&&${shown('#jobs .empty')}`, 'and says when there is nothing'); assert.equal(await p.run(`document.querySelector('#toast').hidden`), true, 'without a message about it'); await p.run(`document.querySelector('#historyClose').click()`);
    });
    await p.phone(390, 844);
    await step('settings', async () => {
      await p.click('#settingsOpen'); await see('settings');
      for (const id of await p.run(`[...document.querySelectorAll('#settingsDialog [aria-controls]')].filter(e=>e.checkVisibility()).map(e=>e.getAttribute('aria-controls'))`)) await step('settings ' + id, async () => { await p.phone(390, 844); await p.run(`document.querySelector('#settingsDialog').open||document.querySelector('#settingsOpen').click()`); await p.run(`document.querySelector('[aria-controls=${id}]').click()`); await sleep(250); await see('settings ' + id, [[390, 844], [360, 640], [844, 390]]); await p.run(`document.querySelector('#settingsDialog').close()`); });
      await p.run(`document.querySelector('#settingsDialog').close()`);
    });
    await p.phone(390, 844);
    await step('arts', async () => { await p.click('#artMenu summary'); await see('arts'); await p.phone(390, 844); await p.click('#styleOpen'); await see('style window'); await p.run(`document.querySelector('#styleDialog').close()`); });
    assert.deepEqual(bad, []);
  },
  async reach2() {
    const {bad, tell, see, step} = walk();
    await p.phone(390, 844); await p.click('#homeAll'); await sleep(200);
    await step('looking', async () => { await p.click('#reel .tile'); await p.until(shown('#canvasPhoto')); await sleep(300); await see('looking'); await p.phone(390, 844);
      await p.click('#aboutMore'); await sleep(200); await see('all its words'); await p.phone(390, 844); if (await p.run(`document.querySelector('#about').classList.contains('open')`)) await p.click('#aboutMore');
      await p.click('#deeds summary'); await see('deeds'); await p.phone(390, 844); if (!await p.run(`document.querySelector('#deeds').open`)) await p.click('#deeds summary'); await p.click('#canvasInfo'); await sleep(300); await see('info'); await p.run(`document.querySelector('#infoClose').click()`); });
    await p.phone(390, 844);
    await step('large', async () => { await p.run(`document.querySelector('#canvasLarge').click()`); await p.until('imagePreview.open'); await sleep(300); await p.run(`imagePreview.classList.remove('bare')`); await sleep(200); await see('large', [[390, 844], [360, 640], [844, 390]]); await p.key('Escape', 27); });
    await p.phone(390, 844);
    await step('changing', async () => { await p.click('#canvasEdit'); await p.until(shown('#modePicture')); await sleep(300); await see('changing'); await p.phone(390, 844);
      await p.type('#prompt', LONG); await sleep(200); await see('changing with long words'); await p.phone(390, 844); await p.run(`document.querySelector('#prompt').focus()`); await see('with the keyboard', [[390, 510], [360, 380], [844, 200]]);
      await p.phone(390, 844); await p.click('#writeWide'); await sleep(200); await see('the whole screen for the words'); await p.phone(390, 844); await p.click('#wideDone'); });
    await p.phone(390, 844);
    await step('how it is drawn', async () => { await p.type('#prompt', ''); await p.click('#modeNew'); await p.click('#setOpen'); await sleep(200); await see('how it is drawn'); await p.phone(390, 844); for (const id of ['exampleMenu', 'writeMenu']) { await p.click(`#${id} summary`); await sleep(150); await see('how it is drawn, ' + id); await p.phone(390, 844); await p.click(`#${id} .sheet-back`); } await p.click('#backToLook'); });
    await p.phone(390, 844);
    await step('drawing', async () => { await p.click('#modeEdit').catch(() => {}); if (!await p.run(shown('#circleOpen'))) await p.click('#canvasEdit'); await p.click('#circleOpen'); await p.until(`document.querySelector('#drawDialog').open&&document.querySelector('#drawBase').naturalWidth>0`); await sleep(300); await see('drawing'); await p.run(`document.querySelector('#drawClose').click()`); });
    await p.phone(390, 844);
    await step('the menu', async () => { await p.click('#moreOpen'); await sleep(200); await see('the menu'); await p.phone(390, 844); await p.click('#wayCard'); await sleep(300); await see('the page of the card'); await p.click('#isleShut'); });
    assert.deepEqual(bad, []);
  },
  // The screens that only come with work: an upright picture with its versions, a series, and one that did not come out.
  async reach4() {
    const {bad, tell, see, step} = walk(), whole = `(d=>d.scrollHeight-d.clientHeight-d.scrollTop<2)(desktop)`;
    await p.phone(390, 844); await sleep(200);
    await step('versions', async () => {
      await p.click('#setOpen'); await p.click('#shapeQuick [data-pick=more]'); await p.click('text=9:16'); await p.key('Escape', 27); await make('一座很高的塔'); for (const words of ['改成傍晚的光', '塔頂多一面旗子', LONG.slice(0, 200)]) await make2(words);
      for (const [w, h] of [[360, 640], [390, 600], [300, 560], [390, 844], [844, 390]]) {
        await p.phone(w, h); await sleep(250); await p.run(`desktop.scrollTop=0`); const goes = await p.run(`!(${whole})`), [x, y] = await fingersOf(p).box('#canvasFrame');
        for (let i = 0; i < 8 && goes && !await p.run(whole); i++) { const at = await p.run(`(r=>Math.max(70,Math.min(r.bottom,innerHeight)-30))(document.querySelector('#canvasFrame').getBoundingClientRect())`); await fingersOf(p).push([x, Math.max(y, at) > h - 150 ? Math.max(60, h - 180) : at], [x, 20]); }
        if (goes && !await p.run(whole)) tell(`versions ${w}x${h}: a finger on the picture does not bring the page to its end, ${await p.run('[desktop.scrollTop,desktop.scrollHeight-desktop.clientHeight]')}`);
        if (goes && await p.run(shown('#fan'))) tell(`versions ${w}x${h}: a push upwards opens the group instead of going on`);
        if (await p.run(shown('#fan'))) await p.key('Escape', 27);
      }
      await see('versions');
    });
    await p.phone(390, 844);
    await step('a series', async () => { await p.click('#newPicture'); await p.run(`quantity.value='8';quantity.oninput()`); await send('八座高塔'); await p.until(`!data.active&&!isBusy()&&document.querySelectorAll('#canvasSet .ready').length===4`, 'four of them', 90000); await p.click('#setMore'); await p.until(`document.querySelectorAll('#canvasSet .ready').length===8`, 'eight of them'); await sleep(300); await see('a series'); await p.phone(390, 844); await p.click('#canvasSet button:nth-child(3)'); await sleep(300); await see('one of a series'); });
    await p.phone(390, 844);
    await step('failures', async () => {
      await control({mode: 'oom'}); await p.click('#newPicture'); await send('不會成功的一張'); await p.until(`!data.active&&data.jobs[0].status==='failed'`); await sleep(300); await see('a new one that failed'); await p.phone(390, 844);
      await p.type('#prompt', ''); await p.click('#toWall'); await p.click('#reel .tile'); await p.click('#canvasEdit'); await send('也不會成功'); await p.until(`!data.active&&data.jobs[0].status==='failed'&&!!data.jobs[0].reference_url`); await sleep(300); await see('a change that failed'); await control({mode: 'ok'}); await p.phone(390, 844); await p.type('#prompt', '');
    });
    assert.deepEqual(bad, []);
  },
  async reach3() {
    const {bad, see, step} = walk();
    await p.phone(390, 844); await sleep(200);
    await step('talk', async () => {
      await control({answer: '第一行，說得久一點，看看這一行會不會超出畫面的邊界。\n\n'.repeat(16) + '`' + 'x'.repeat(90) + '`\n\n最後一行。', pace: 0, delay: 0}, ollama);
      await p.click('#talkOpen'); await p.until(shown('.talk-hello')); await sleep(300); await see('talk, empty', [[390, 844], [300, 560], [844, 390]]); await p.phone(390, 844);
      await p.type('#talkText', '說一個很長的故事'); await p.click('#talkSend'); await p.until(`${text('#talkSend')}==='送出'&&(document.querySelector('.turn:last-child .answer')?.textContent??'').includes('最後一行')`, 'the answer'); await sleep(200); await see('talk'); await p.phone(390, 844);
      await p.click('#talkRules summary'); await sleep(100); await see('talk, its rules', [[390, 844], [300, 560], [844, 390]]); await p.phone(390, 844); await p.run(`document.querySelector('#talkRules').open=false`);
      await p.type('#talkText', LONG); await sleep(100); await see('talk with long words', [[390, 844], [360, 640], [844, 390]]); await p.phone(390, 844); await p.run(`document.querySelector('#talkText').focus()`); await see('talk with the keyboard', [[390, 510], [360, 380], [844, 200]]);
    });
    assert.deepEqual(bad, []);
  },
  // What was wrong with the first screen once, each fault by itself.
  async first() {
    const onWall = `studio.onWall()`, bar = text('#barWords'), low = `document.querySelector('#islePill').getBoundingClientRect().bottom`, back = async () => { await p.click('#toWall'); await p.until(onWall); };
    for (const [n, words] of ['a red fox', 'a red fox', 'a stone bridge', 'a paper boat', 'a tall tower', 'a green apple', 'a yellow bus', 'a quiet harbour'].entries()) { if (!await p.run('studio.home()')) await p.click('#newPicture'); await make(words);
      if (n === 1 || n === 2) assert.deepEqual(await p.run(`[${shown('#aboutMates')},${shown('#reel')}]`), [n === 1, n === 2], 'two of one sentence stand below it, and not a second time in the row of the others'); }
    await p.phone(390, 844); await pictures(); await p.until(onWall); const all = await p.run('data.jobs.length');
    // The library begins with everything, whatever was looked for last time, and choosing ends with it.
    await p.click('#bigOpen'); await p.click('#canvasStar'); await p.until('data.jobs[0].starred'); await back();
    await p.click('#wayStars'); await p.until(`document.querySelectorAll('#jobs .job').length===1`); await p.click('#historyClose'); await p.click('#historyToggle'); assert.deepEqual(await p.run(`[document.querySelector('#filter').value,document.querySelectorAll('#jobs .job').length]`), ['all', all], 'all of them again');
    await p.type('#search', 'harbour'); await p.until(`document.querySelectorAll('#jobs .job').length===1`); await p.click('#historyClose'); await p.click('#wayPick'); assert.deepEqual(await p.run(`[managing,document.querySelector('#search').value,document.querySelectorAll('#jobs .job').length]`), [true, '', all]);
    await p.click('#historyClose'); assert.equal(await p.run('managing'), false, 'nothing is chosen any more'); await p.click('#historyToggle'); await p.click('#jobs .job:nth-child(2) .preview'); await p.until('imagePreview.open', 'a press opens a picture again'); await p.key('Escape', 27); await p.click('#historyClose');
    // On a phone too a picture goes with one press on the wall, and comes back with one.
    for (const bin of ['#reel .tile-slot:nth-child(3) .tile-drop', '#bigDrop']) { const id = await p.run(bin === '#bigDrop' ? 'studio.current()' : `document.querySelector('#reel .tile-slot:nth-child(3) .tile').dataset.job`), at = await fingersOf(p).box(bin); assert.ok(at[2] >= 44 && at[3] >= 44, 'large enough for a finger');
      if (bin === '#bigDrop') { await p.run(`toggleStar(data.jobs[0])`); await p.until('!data.jobs[0].starred'); } await fingersOf(p).press(at); await p.until(`!data.jobs.some(j=>j.id==='${id}')`, 'it is gone'); assert.equal(await p.run(onWall), true); await p.click('#undoArchive'); await p.until(`data.jobs.some(j=>j.id==='${id}')`, 'and back'); }
    // One that failed takes no place on the wall. A word leads to it, until it was read. Its reason stands below the island and keeps away from the edges.
    await control({mode: 'oom'}); await p.click('#newPicture'); await p.type('#prompt', 'it will not come out'); await p.click('#submit'); await p.until(`data.jobs[0].prompt==='it will not come out'&&studio.current()===data.jobs[0].id&&!studio.onWall()`); if (await p.run('!!data.active')) await back(); else { await back(); await p.run(`localStorage.removeItem('noctq.readFailed')`); await pictures(); }
    await p.until(`!data.active&&data.jobs[0].status==='failed'&&${shown('#folderRow .lost')}`, 'a word on the wall'); assert.deepEqual(await p.run(`[${onWall},!!data.jobs.find(j=>j.id===studio.current()).result,document.querySelectorAll('#reel .lacks').length,${text('#folderRow .lost')}]`), [true, true, 0, '沒畫成 1']); await tidy('a failure and the wall'); await phones('a failure and the wall'); await p.phone(390, 844);
    for (const [w, h] of [[390, 844], [360, 640]]) {
      await p.phone(w, h); if (await p.run(onWall)) await p.click('#folderRow .lost'); await p.until(shown('#canvasRetry')); await sleep(100);
      const [top, left, right] = await p.run(`(()=>{const g=document.createRange();g.selectNodeContents(document.querySelector('#canvasStatus'));const r=g.getBoundingClientRect();return [r.top,r.left,innerWidth-r.right]})()`); assert.ok(top >= 52 && left >= 16 && right >= 16, `its reason has room at ${w}x${h}: ${[top, left, right]}`);
      assert.equal(await p.run(shown('#canvasDrop')), true, 'it can be thrown away');
    }
    await p.click('#canvasRetry'); await p.until(`prompt.value==='it will not come out'&&studio.home()`, 'one press brings its words back'); await p.type('#prompt', ''); await p.click('#backToLook'); if (!await p.run(onWall)) await back(); assert.equal(await p.run(shown('#folderRow .lost')), false, 'it was read'); await p.until(`${isle.says}!=='沒畫成'`, 'the island says it no more');
    // A change that failed says why below the picture, and what can be done.
    await p.click('#bigOpen'); await p.click('#canvasEdit'); await send('it fails too'); await p.until(`!data.active&&data.jobs[0].status==='failed'&&${shown('#lostWhy')}`); assert.match(await p.run(text('#lostWhy')), /顯存/); for (const [w, h] of [[412, 836], [360, 640], [390, 844]]) { await p.phone(w, h); await sleep(120); assert.deepEqual(await p.run(`['#lostWhy','#canvasRetry','#canvasWhy'].filter(q=>{const r=document.querySelector(q).getBoundingClientRect(),e=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return !e?.closest(q);})`), [], `the reason and what can be done are in sight at ${w}x${h}`); } assert.deepEqual(await p.run(`['#canvasRetry','#canvasWhy','#canvasDrop'].map(q=>document.querySelector(q).checkVisibility())`), [true, true, true]); await tidy('a change that failed'); await phones('a change that failed');
    await p.phone(844, 390); await sleep(200); await p.run(`toast('提示詞已放回輸入框。')`); await sleep(100); assert.equal(await p.run(`(r=>document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.id)(document.querySelector('#canvasRetry').getBoundingClientRect())`), 'canvasRetry', 'the message covers no button'); await p.run('hideToast()'); await p.phone(390, 844);
    await p.click('#canvasDrop'); await p.until(`data.jobs[0].status!=='failed'||data.jobs[0].prompt!=='it fails too'`, 'it can go'); await p.run('hideToast()'); await p.type('#prompt', ''); await control({mode: 'ok'}); if (!await p.run(onWall)) { if (await p.run(shown('#backToLook'))) await p.click('#backToLook'); if (!await p.run(onWall)) await back(); }
    // The picture never goes away while a change of it begins: no frame without it.
    await p.click('#bigOpen'); await p.until(`${shown('#canvasPhoto')}&&document.querySelector('#canvasPhoto').naturalWidth>0`); const origin = await p.run('studio.current()'); await p.click('#canvasEdit'); await p.type('#prompt', 'at night');
    await p.run(`(()=>{window.black=0;window.watching=true;(function f(){if(!watching)return;if(document.querySelector('#canvasPhoto').hidden&&!document.querySelector('#canvasSurface').style.backgroundImage)black++;requestAnimationFrame(f);})();})()`); await p.click('#submit'); await p.until(`!data.active&&data.jobs[0].status==='done'&&data.jobs[0].options.previous==='${origin}'`); await sleep(400); await p.run('watching=false'); assert.equal(await p.run('black'), 0, 'frames without a picture');
    // The one before the change is looked at: then the bar means that one.
    await p.click('#viewBase'); await p.until(`${bar}==='改這張原圖'`); const before = await p.run(`document.querySelector('#canvasPhoto').src`); await p.click('#canvasEdit'); await sleep(200); assert.deepEqual(await p.run(`[previous?.id,document.querySelector('#canvasPhoto').src]`), [origin, before], 'it is the one that is changed, and it stays on the screen'); await p.click('#backToLook'); await back();
    // Of a series one is looked at, and the way back leads to the others first.
    for (const phone of [true, false]) {
      if (phone) await p.phone(390, 844); else { await p.touch(false); await p.size(1440, 900); }
      await p.click('#newPicture'); await p.run(`quantity.value='3';quantity.oninput()`); await make(phone ? 'three birds' : 'three boats', 3); if (phone) await p.run(`{const Real=CloseWatcher;window.CloseWatcher=class extends Real{constructor(...a){super(...a);window.watcher=this;}};}`); await p.click('#canvasSet button:nth-child(2)'); await p.until(shown('#canvasPhoto')); assert.match(await p.run(`document.querySelector('#toWall').innerText`), /^這 3 張$/); await sleep(350);
      if (phone) await p.run('watcher.requestClose()'); else await p.key('Escape', 27); await p.until(shown('#canvasSet'), 'the three again'); assert.equal(await p.run(onWall), false); if (phone) await p.click('#toWall'); else await p.key('Escape', 27); await p.until(phone ? onWall : 'studio.home()', 'and then the wall, or home, where they were begun');
    }
    // Escape closes one layer: the whole screen for the words, and then the box. On home the box is the page, and it stays.
    for (const at of ['home', 'a picture']) {
      if (at === 'home') { if (!await p.run('studio.home()')) await p.click('#newPicture'); } else await p.click('#homeOn'); await p.type('#prompt', LONG); await p.click('#writeWide'); await p.key('Escape', 27); assert.deepEqual(await p.run(`[studio.home()||studio.making(),document.querySelector('#wideBar').hidden]`), [true, true], at);
      await p.key('Escape', 27); assert.deepEqual(await p.run('[studio.home(),studio.making(),prompt.value.length>500]'), [at === 'home', false, true], at); if (at === 'home') await p.type('#prompt', '');
    }
    // A sentence that waits leaves the way to a new picture, and goes on with one press.
    await p.click('#newPicture'); assert.deepEqual(await p.run(`[prompt.value,studio.home()]`), ['', true]); await p.click('#homeOn'); assert.equal(await p.run('prompt.value.length>500'), true); await p.click('#promptClear'); await p.click('#backToLook'); await p.click('#newPicture');
    // A style that has something to fill in leaves its fields open.
    await p.phone(390, 844); await p.click('#homeArt'); await p.until(`document.querySelector('#artMenu').open`, 'two presses to the styles'); await p.click('#artLooks .look:nth-child(2)'); await p.until(`!document.querySelector('#artMenu').open&&document.querySelector('#setBox').hidden`, 'one is chosen, and the list is away'); assert.notEqual(await p.run(text('#homeArt')), '畫風');
    await p.click('#homeArt'); await p.click('#styleOpen'); await p.until(`document.querySelector('#styleDialog').open`); await p.pick('#styleChoice', 'new'); await p.type('#recipeName', '季節卡片'); await p.type('#recipeSource', '一張[季節]主題的卡片。'); await p.click('#recipeSave'); await p.until(`ownLooks.some(x=>x.name==='季節卡片')`); await p.click('#styleClose'); await p.run('hideToast()');
    if (!await p.run(`document.querySelector('#artMenu').open`)) await p.click('#homeArt'); await p.click('#artOwn .look:nth-child(1)'); await sleep(200); if (!await p.run(`document.querySelector('#artMenu').open`)) await p.click('#homeArt'); await p.click('#artOwn .look:has([value="m:季節卡片"])'); await sleep(400);
    assert.deepEqual(await p.run(`[document.querySelector('#artMenu').open,${shown('#artFields [data-key="季節"]')}]`), [true, true], 'its fields are there to be filled in');
  },
  async phone() {
    await p.size(390, 844);
    await tidy('phone start');
    await p.touch(true);
    assert.deepEqual(await p.run(`[...document.querySelectorAll('input:not([type=checkbox],[type=radio],[type=range],[type=file]),select,textarea')].filter(e=>parseFloat(getComputedStyle(e).fontSize)<16).map(e=>e.id)`), [], 'a phone enlarges the page for smaller letters');
    await tidy('phone with large letters');
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'phone-letters.png'));
    for (const width of [360, 390]) {
      await p.size(width, 844);
      if (!await p.run(shown('#addImage'))) await p.click('#newPicture');
      const row = await p.run(`['#setOpen','#addImage','#submit'].map(q=>{const e=document.querySelector(q),r=e.getBoundingClientRect();return e.checkVisibility()&&[r.top,r.bottom]})`);
      assert.ok(row.every(Boolean) && new Set(row.map(([top, end]) => Math.round((top + end) / 2))).size === 1, `the settings, picture and start are one line at ${width}: ${row}`);
      await p.click('#settingsOpen'); await tidy('phone list of settings at ' + width); await group('modelBox'); await p.until(shown('#helper'));
      // The note names the model that really looks at the pictures: a large one leaves that to the built-in one.
      for (const [value, said] of [['ollama', /看圖核對仍用 Qwen3-VL 8B/], ['builtin', /看圖核對都用它/]]) { await p.pick('#helper', value); assert.equal(await p.run(`withFollow({}).follow`), 'builtin'); assert.match(await p.run(`document.querySelector('#helperNote').ariaLabel`), said); }
      await tidy('phone settings at ' + width); await p.run(`document.querySelector('#settingsDialog').close()`);
    }
    // What starts along with the workbench has a switch here, when the settings file names something.
    await p.run(`{const real=window.fetch;window.sides=[];window.fetch=(a,o)=>{if(a!=='/api/start-with')return real(a,o);if(o?.body)sides.push(JSON.parse(o.body).on);return Promise.resolve(Response.json({there:true,on:sides.at(-1)??true,test:true}));};}`);
    await p.click('#settingsOpen'); await group('phoneBox'); await p.until(shown('#alongOn'), 'the switch is there'); await tidy('the switch for what starts along'); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'phone-along.png'));
    await p.click('#alongOn'); await p.until(`/不會一起打開/.test(${text('#alongState')})`); assert.deepEqual(await p.run('[sides,document.querySelector("#alongOn").checked]'), [[false], false]); await p.run(`document.querySelector('#settingsDialog').close()`);
    await p.click('#artMenu summary'); await p.click('#styleOpen'); await tidy('phone own style with large letters');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#styleDialog :is(button,select,input,textarea)')].filter(e=>e.checkVisibility()&&e.getBoundingClientRect().right>document.querySelector('#styleDialog').getBoundingClientRect().right).map(e=>e.id||e.textContent)`), [], 'nothing is cut off on the right');
    await p.click('#styleClose');
    await p.touch(false);
    await make('a small wooden boat');
    await tidy('phone result');
    await p.click('#deeds summary'); await p.click('#canvasInfo'); await sleep(300); await tidy('phone info');
    assert.equal(await p.run(`document.querySelector('#info').getBoundingClientRect().left>=0`), true, 'the panel is inside the screen');
    await p.click('#infoClose');
    await p.click('#historyToggle');
    await p.run(`document.querySelector('#trash-count').hidden=false;document.querySelector('#trash-count').textContent='1230'`);
    assert.equal(await p.run(`Math.abs(document.querySelector('#historyClose').getBoundingClientRect().top-document.querySelector('#trash').getBoundingClientRect().top)<6`), true, 'a long count leaves the close button in its row');
    await tidy('phone library'); await p.click('#historyClose');
    assert.equal(await p.run(`document.querySelector('#desktop').classList.contains('looking')`), true, 'the picture is still there after its panel and the library'); await p.run(`studio.make(true)`);
    await p.click('#exampleMenu summary'); await tidy('phone more'); await p.key('Escape', 27);
    await p.click('#artMenu summary'); await tidy('phone art styles');
    await p.click('#styleOpen'); await tidy('phone styles'); await p.click('#styleClose');
    await p.click('#canvasEdit'); await p.until(shown('#modePicture'), 'the switch shows the picture that is changed'); await tidy('phone attached');
    await p.click('#regionPanel summary'); await p.click('#drawOpen');
    await p.until(`document.querySelector('#drawDialog').open`); await sleep(300); await tidy('phone selection');
    await p.click('#drawClose');
    await p.click('#deeds summary').catch(() => { }); await tidy('phone deeds'); await p.run(`document.querySelector('#deeds').open=false`);
    await make('make the boat red'); await tidy('phone edited');
    // The picture stays large enough to judge it, what one can do with it shares one row in the reach of a thumb, and the bar is on the screen. While one writes, so is the button to start.
    const centre = q => `[...document.querySelectorAll(${JSON.stringify(q)})].filter(e=>e.checkVisibility()).map(e=>(r=>[Math.round((r.top+r.bottom)/8),r.height,r.bottom])(e.getBoundingClientRect()))`;
    for (const [width, height, least] of [[412, 780, 231], [390, 844, 219], [360, 740, 202], [360, 640, 202]]) {
      await p.size(width, height); await sleep(200);
      if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `phone-edited-${width}x${height}.png`));
      const [high, foot, tools, bar] = await p.run(`[document.querySelector('#canvasSurface').getBoundingClientRect().height,document.querySelector('#nextRow').getBoundingClientRect().top,${centre('#canvasToolbar .ghost')},${centre('#canvasEdit,#moreOpen')}]`);
      assert.ok(high >= least, `the picture has ${high} of ${height}`); assert.ok(tools.length >= 4 && new Set(tools.map(t => t[0])).size === 1, 'one row at ' + width); assert.ok(tools.every(t => t[1] >= 44 && t[2] <= foot), `the tools end above the bar at ${width}x${height}: ${tools} of ${foot}`);
      assert.ok(bar.length === 2 && bar.every(t => t[2] <= height), `the bar ends at ${bar} of ${height}`);
      await tidy(`phone edited at ${width}x${height}`);
      await p.click('#canvasEdit'); await sleep(200);
      const [attach, end] = await p.run(`[new Set(${centre('.attach-tools>:not([hidden])')}.map(t=>t[0])).size,document.querySelector('#submit').getBoundingClientRect().bottom]`);
      assert.ok(attach <= 1, 'one row at ' + width); assert.ok(end <= height, `the button ends at ${end} of ${height}`); assert.ok(await p.run(`(([a,b])=>Math.abs(b-a)<=1)(['#setOpen','#submit'].map(q=>(r=>(r.top+r.bottom)/2)(document.querySelector(q).getBoundingClientRect())))`), 'the settings and the start are one line at ' + width);
      await tidy(`phone writing at ${width}x${height}`); await p.click('#backToLook');
    }
    await p.size(390, 844);
    await p.click('#canvasCompare'); await p.until(`document.querySelector('#compareDialog').open`); await sleep(200); await tidy('phone compare'); await phones('compare');
  },
};

const browser = await launch(folder, 1, way?.flags);
try {
  p = person(await browser.page(1366, 768));
  await p.go(HOME);
  await p.run(`{const x=document.querySelector('#mendCheck');x.checked=false;x.onchange();}`); // Many pictures of these tests are alike, and one that looks like its base is drawn again. The flow `redraw` looks at that.
  if (flow !== 'steps') await p.run(`lengths.new='usual';lengthChanged()`); // The writer of these tests has little to say, and a long text only makes every picture wait. The flow `steps` looks at the length that a new page has.
  await flows[flow]();
  assert.deepEqual(p.problems, [], 'console');
  console.log(flow + ' ok');
} catch (error) {
  process.exitCode = 1;
  console.log(error.stack, '\nconsole:', p?.problems.join('\n'));
  await p?.shot(path.join(process.env.NOCTQ_PAGE_SHOTS || folder, `failed-${flow}.png`)).catch(() => { });
} finally { await browser.close(); }
process.exit(); // a browser that is slow to end must not hold the test
