// What the flows share: how to press and type like a person, what a page must always hold, and the open page itself.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from './driver.mjs';
import {serve} from './serve.mjs';
import {PHONES, OVERLAPS, SMALL} from './phones.mjs';

export const [flow, board, comfy, folder, ollama, guest] = process.argv.slice(2);
const first = fs.readFileSync(new URL('./flows/' + flow + '.mjs', import.meta.url), 'utf8').split('\n', 1)[0];
export const wants = first.startsWith('// {') ? JSON.parse(first.slice(3)) : {};
// With NOCTQ_PAGE_AWAY a flow opens the page as a phone does: through the address of the private network, see serve.mjs. The computer itself uses HERE.
export const HERE = `http://127.0.0.1:${board}/`, away = !!process.env.NOCTQ_PAGE_AWAY, way = away || wants.proxy ? await serve('my-pc.yak-bebop.ts.net', board) : null, HOME = away ? way.url : HERE;
export const control = (values, port = comfy) => fetch(`http://127.0.0.1:${port}/control`, {method: 'POST', body: JSON.stringify(values)});
export const shown = id => `!!document.querySelector('${id}')?.checkVisibility()`;
export const shut = async () => {
  await p.run(`(()=>{window.hits=[];for(const type of ['pointerdown','pointerup','click','close'])addEventListener(type,e=>hits.push(type+' '+(e.target.id||e.target.className||e.target.nodeName)),true);})()`); // It stayed open three times on a busy computer. So a failure tells what the press reached.
  await p.click('#trainClose');
  await p.until(`!document.querySelector('#trainDialog').open`, 'the window of the training closes', 5000).catch(async e => { throw new Error(`${e.message}. The press reached ${await p.run('hits.join()')}`); });
};
export const side = async tab => { await p.click(`#trainTabs [value=${tab}]`); await p.until(`document.querySelector('#trainDialog').dataset.tab==='${tab}'`); }; // The training window: its pictures, its run, and what it kept.
export const text = id => `document.querySelector('${id}').textContent`;
// The window that brings a style in is open for whoever asked. A file of this device goes in there.
export const upload = async (button, file) => { await p.click(button); await p.until(`document.querySelector('#importDialog').open`); await p.file('#importFile', [file]); };
// What the export window sends to the disk: the click on the link is caught, and the file is fetched instead.
export const exported = async (look = async () => {}) => {
  await p.until(`document.querySelector('#packDialog').open&&!document.querySelector('#packGo').disabled`, 'the export window'); await tidy('the export window'); await look();
  await p.run(`(()=>{delete window.packed;HTMLAnchorElement.prototype.click=function(){window.packed=this.href;};})()`);
  await p.click('#packGo'); await p.until(`!!window.packed&&!document.querySelector('#packDialog').open`, 'the file is ready');
  return Buffer.from(await p.run(`(delete HTMLAnchorElement.prototype.click,fetch(packed)).then(r=>r.arrayBuffer()).then(b=>btoa(Array.from(new Uint8Array(b),x=>String.fromCharCode(x)).join('')))`), 'base64');
};
// The looks of one's own, as they are on the disk: {folder: [what 畫風.json says, its pictures]}.
export const styles = path.join(folder, 'main', 'data', 'styles');
export const disk = () => Object.fromEntries((fs.existsSync(styles) ? fs.readdirSync(styles) : []).filter(f => fs.existsSync(path.join(styles, f, '畫風.json'))).map(f => [f, [JSON.parse(fs.readFileSync(path.join(styles, f, '畫風.json'), 'utf8')), fs.readdirSync(path.join(styles, f, '畫風圖')).sort()]]));
// The page takes no new work for a moment after it sent some, also when that was done at once.
export const finished = count => `data.jobs.filter(j=>j.status==='done').length>=${count}&&!data.active&&!isBusy()`;
export let p, browser;
// Only this file can set its own names. The start of a flow calls it.
export const opened = (b, page) => { browser = b; p = page; };
// What a person presses first when a control stands behind another one: the panel to write in grows out of the bar, how it is drawn and the pictures have a place of their own in it,
// everything else is behind the round button, and the pictures are on the wall. Every press on the way is a real one, so a way that is lost is found here.
export const wayTo = target => `(()=>{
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
export function person(q) {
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
export const group = async id => { await p.click(`[aria-controls=${id}]`); await p.until(shown('#' + id)); };

// Every control that is on screen can be reached, and nothing makes the page scroll sideways.
// Where the picture lies. It changes only when the person does something.
export const room = `(r=>[r.x,r.y,r.width,r.height].map(Math.round).join())(document.querySelector('#canvasSurface').getBoundingClientRect())`;
// The island at the top: a press opens its page, Escape closes it.
export const isle = {
  open: async () => { await p.until(`document.querySelector('#isle').dataset.form==='pill'`, 'the island is closed'); await p.click('#runtimeOpen'); await p.until(shown('#isleSheet'), 'the page of the island'); await p.until(`!document.querySelector('.i-fly')`); },
  shut: async () => { await p.key('Escape', 27); await p.until(`!${shown('#isleSheet')}`, 'the page of the island is closed'); },
  press: async (deed, id = '') => { const key = `#isleSheet [data-act=${deed}]${id && `[data-id="${id}"]`}`; await p.until(`!!document.querySelector('${key}')`, deed + ' is there'); await p.click(key); },
  says: text('#isleSay'), told: text('#isleTell'), rest: `document.querySelector('#isle').hasAttribute('data-rest')` // Nothing goes on: only the sign of the card is left.
};
// The size that the island says while a picture is drawn is the one that comes. guess() notes it from now on, after a reload too, and guessed() compares.
export const guess = async () => {
  const source = `setInterval(()=>{if(typeof island==='undefined'||!island)return;const j=data.jobs.find(j=>j.id===data.active),s=j&&island.shape(j);if(s?.exact)sessionStorage.setItem('said.'+j.id,s.w+'x'+s.h);},20)`;
  await p.send('Page.addScriptToEvaluateOnNewDocument', {source}); await p.run(source);
};
export const guessed = async least => { const all = await p.run(`data.jobs.map(j=>[kindName(j),sessionStorage.getItem('said.'+j.id),j.result?.size?.join('x')]).filter(x=>x[1]&&x[2])`); assert.ok(all.length >= least, all.length + ' were seen while they were drawn'); assert.deepEqual(all.filter(([, a, b]) => a !== b), []); };
export async function tidy(where) {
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
      if(e.tagName==='BUTTON'&&!e.querySelector('img')&&e.scrollWidth>e.clientWidth+2){const words=document.createRange();words.selectNodeContents(e);if(words.getBoundingClientRect().width>e.getBoundingClientRect().width+2)out.push(name+' text is cut');} // The room for a finger is wider too, and shows nothing.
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
export async function phones(where) {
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
export const LONG = '一位成年女子坐在窗邊的木椅上，午後的陽光從左邊照進來。'.repeat(28);
export const FRONT = `[...document.querySelectorAll('#moreBox')].find(e=>e.checkVisibility())??[...document.querySelectorAll('.pop[open]>.sheet')].filter(e=>e.checkVisibility()).at(-1)??[...document.querySelectorAll('.side,.history,#desktop>#styleAnswer')].find(e=>e.checkVisibility())??document.body`; // An open sheet lies over the page, and a push beside it closes it. So does a panel.
export const SCROLLS = `(()=>{const w=innerWidth,h=innerHeight,open=[...document.querySelectorAll('dialog[open]')],root=open.find(d=>d.contains(document.elementFromPoint(w/2,h/2)))??open.at(-1)??${FRONT};
  const over=e=>/auto|scroll/.test(getComputedStyle(e).overflowY)&&e.scrollHeight>e.clientHeight+1,out=[];window.lists=[];
  for(const e of [root,...root.querySelectorAll('*')]){
    if(!over(e)||e.clientHeight<30||!e.checkVisibility({visibilityProperty:true}))continue;
    const r=e.getBoundingClientRect(),l=Math.max(0,r.left),t=Math.max(0,r.top),b=Math.min(h,r.bottom),right=Math.min(w,r.right);let at=null;
    for(const fx of [.5,.2,.8,.05,.95])for(let y=b-14;y>t+14&&!at;y-=9){const x=l+(right-l)*fx;let q=document.elementFromPoint(x,y);if(e.id==='desktop'&&q?.closest('.composer,#canvasToolbar,.batch-strip,#toWall,#reelAll,#reelTop'))continue;while(q&&!over(q))q=q.parentElement;if(q===e)at=[x,y,t+12];}
    if(at){window.lists.push(e);out.push([e.id||e.className||e.tagName,...at]);}
  }return out})()`;
export const FINGER = n => `(()=>{const e=window.lists[${n}],r=e.getBoundingClientRect(),l=Math.max(0,r.left),t=Math.max(0,r.top),b=Math.min(innerHeight,r.bottom),right=Math.min(innerWidth,r.right),over=e=>/auto|scroll/.test(getComputedStyle(e).overflowY)&&e.scrollHeight>e.clientHeight+1;let far=null;
  for(const fx of [.5,.2,.8,.05,.95])for(let y=b-14;y>Math.max(t+14,far?.[1]??0);y-=9){const x=l+(right-l)*fx;let q=document.elementFromPoint(x,y);if(e.id==='desktop'&&q?.closest('.composer,#canvasToolbar,.batch-strip,#toWall,#reelAll,#reelTop'))continue;while(q&&!over(q))q=q.parentElement;if(q===e){far=[x,y,t+12];break;}}return far})()`; // Where it has the longest way. What stands still over the page moves nothing.
export const LEFT = n => `(()=>{const e=window.lists[${n}],w=innerWidth,h=innerHeight,r=e.getBoundingClientRect(),out=[],rest=Math.round(e.scrollHeight-e.clientHeight-e.scrollTop);
  if(rest>2)out.push('stops '+rest+' px before its end');if(r.bottom>h+1)out.push('ends '+Math.round(r.bottom-h)+' px below the screen');
  if(e.tagName!=='TEXTAREA'){const last=[...e.querySelectorAll('button,a,summary,select,input,textarea,p,span,h2,h3,small,li,label,img')].filter(q=>q.checkVisibility({visibilityProperty:true,opacityProperty:true})&&q.getBoundingClientRect().height>6&&q.getBoundingClientRect().width>6&&!q.closest('.visually-hidden')&&!(e.id==='desktop'&&q?.closest('.composer,#canvasToolbar,.batch-strip,#toWall,#reelAll,#reelTop')))
    .map(q=>[q,q.getBoundingClientRect()]).filter(([,b])=>b.right>0&&b.left<w).sort((a,b)=>b[1].bottom-a[1].bottom)[0];
    if(last){const [q,b]=last,name=(q.id||q.className||q.tagName)+' "'+(q.textContent||q.ariaLabel||'').trim().slice(0,14)+'"';if(b.bottom>Math.min(h,r.bottom)+1)out.push(name+' ends '+Math.round(b.bottom-Math.min(h,r.bottom))+' px too low');
      else{const hit=document.elementFromPoint(b.left+b.width/2,b.bottom-Math.min(6,b.height/2));if(hit&&!q.contains(hit)&&!hit.contains(q)&&(!e.contains(hit)||e.id==='desktop'&&hit.closest('.composer,#canvasToolbar')))out.push(name+' is behind '+(hit.id||hit.className||hit.tagName));}}}
  return out})()`;
export const LOST = `(()=>{const w=innerWidth,h=innerHeight,open=[...document.querySelectorAll('dialog[open]')],root=open.find(d=>d.contains(document.elementFromPoint(w/2,h/2)))??open.at(-1)??${FRONT},out=[];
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
export async function ends(where, sizes = [[390, 844], [412, 700], [360, 640], [300, 560], [844, 390]]) {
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
export const walk = () => {
  const bad = [], began = Date.now(), tell = (...found) => { for (const x of found) console.log(`${Math.round((Date.now() - began) / 1000)} s: ${x}`); bad.push(...found); }; // Told at once, for a flow that takes too long is ended.
  return {bad, tell, see: async (where, sizes) => tell(...await ends(where, sizes)), step: async (name, f) => { try { await f(); } catch (e) { tell(name + ' did not go on: ' + e.message.slice(0, 300)); await p.key('Escape', 27); } console.log(`${Math.round((Date.now() - began) / 1000)} s: after ${name}`); }};
};
// Around the bar and below it the page looks the same with pictures and without them: nobody sees a strip of one there. In the middle of the wall and at its end.
export async function aside(tell, where) {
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
export async function weights(where) {
  const all = `[...(document.querySelector('dialog[open]')??document).querySelectorAll('*')].filter(e=>e.checkVisibility()).map(e=>getComputedStyle(e))`;
  assert.deepEqual(await p.run(`[...new Set(${all}.flatMap(s=>[s.fontWeight,...(/JhengHei/.test(s.fontFamily)?['JhengHei']:[])]))].filter(w=>!['400','450','600'].includes(w))`), [], 'three weights: ' + where);
}
// What a hand does on a phone: one press, two fingers that go somewhere, one that moves or pushes. And where a picture lies, with its middle, its size and how many pixels it has.
export const fingersOf = p => {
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
export const touched = async () => { assert.equal(await p.run(`imagePreview.classList.contains('bare')`), true, 'the picture alone'); await fingersOf(p).press(await p.run('[innerWidth/2,innerHeight/2]')); await p.until(`!imagePreview.classList.contains('bare')`, 'a touch brings the deeds'); await sleep(200); };
// By finger to the diagnosis of the picture: its menu, and the deed in there. menu: what to look at while the menu is open.
export const diagnosis = async (tap, menu = async () => {}) => { await p.until(`(e=>{const r=e.getBoundingClientRect(),at=[r.x,r.y].join(),still=e.was===at;e.was=at;return still&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})(document.querySelector('#deeds>summary'))`, 'the menu of the picture lies still and free'); await tap('#deeds>summary'); await p.until(shown('#canvasDiagnose'), 'the diagnosis is in the menu of the picture'); await sleep(150); await menu(); if (!await p.run(shown('#canvasDiagnose'))) await tap('#deeds>summary'); await tap('#canvasDiagnose'); await p.until(`document.querySelector('#diagnoseDialog').open`, 'the window of the diagnosis'); assert.equal(await p.run(`document.querySelector('#deeds').open`), false, 'the menu makes way'); };
// What the menu of the picture offers.
export const deeds = `[...document.querySelectorAll('#deeds :is(.way,.deed)')].filter(x=>x.checkVisibility()).map(x=>x.id)`;
// A new training with these pictures. From then on it runs as window.run says, and nothing is really trained. Returns the folder of its trial pictures.
export async function training(...files) {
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
export async function strip(n) {
  if (await p.run('studio.home()')) await p.click('#homeAll');
  const [id, cover] = await p.run(`(()=>{const j=data.jobs[${n}];return [j.id,document.querySelector('#reel [data-family="'+familyOf(j)+'"] .tile').dataset.job===j.id]})()`);
  if (cover) return p.click(`#reel .tile[data-job="${id}"]`);
  await p.click(`#reel .tile-slot:has([data-job="${await p.run(`document.querySelector('#reel [data-family="'+familyOf(data.jobs[${n}])+'"] .tile').dataset.job`)}"]) .tile-count`);
  await p.until(shown('#fan')); await p.click(`#fan [data-id="${id}"]`);
}
// Opened anew the page is at home. One press leads to all pictures.
export const pictures = async (url = HOME) => { await p.go(url); await p.click('#homeAll'); await p.until('!studio.home()', 'all pictures'); };
export async function send(words) {
  if (words) await p.type('#prompt', words);
  await p.until(`!document.querySelector('#submit').disabled`, 'the picture can be sent');
  await p.click('#submit');
}
export async function make(words, count = 1) {
  const before = await p.run(`data.jobs.filter(j=>j.status==='done').length`);
  await send(words);
  await p.until(finished(before + count), 'picture for ' + words);
  await p.until(`${shown('#canvasPhoto')}&&document.querySelector('#canvasPhoto').naturalWidth>0`, 'the picture is on the canvas');
}
// A change of the picture that is there.
export const make2 = async words => { await p.click('#canvasEdit'); await make(words); };

// Two sentences can wait: one on home, and one with the picture that it changes. This goes to the one that is there.
export const toWords = async x => { if (await x.run(`!prompt.value&&!!studio.box().text`)) await x.click(await x.run('studio.home()') ? '#homeOn' : '#newPicture'); };
// Home, with nothing in either of them. Each press is one that a person has.
export const fresh = async x => {
  if (!await x.run('studio.home()')) await x.click('#newPicture'); await x.until('studio.home()'); if (await x.run('!!prompt.value')) await x.click('#promptClear');
  if (await x.run(`!!studio.waiting()`)) { await x.click('#homeOn'); await x.until('!studio.home()'); if (await x.run('!!prompt.value')) await x.click('#promptClear'); if (await x.run('ownPhoto(slots[0])')) await x.click('#rm1'); else await x.click('#newPicture'); await x.until('studio.home()'); }
};
// The phone beside the computer: a page at the address of the private network, so it keeps things of its own. p is the computer.
export async function pair(name) {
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
export const drafts = async () => (await (await fetch(HERE + 'api/shared')).json()).drafts.filter(d => d.body);
export const until = async (f, what, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await f().catch(() => false)) return; throw Error('never happened: ' + what + ', stored: ' + JSON.stringify(await drafts().catch(() => null))); };
// The workbench ends hard, or starts again, see test_page.py.
export const workbench = async what => { const note = path.join(folder, what); fs.writeFileSync(note, ''); for (let n = 0; fs.existsSync(note); n++) { if (n > 600) throw Error('the workbench did not ' + what); await sleep(50); } };
// Everything that is wrong is told at the end, so that one mistake does not hide the next.
export function claims() {
  const wrong = [];
  return {claim: (good, what, seen = '') => { if (!good) { wrong.push(what + ': ' + JSON.stringify(seen)); console.error('claim: ' + wrong.at(-1)); } }, end: () => assert.deepEqual(wrong, [])};
}
export const posts = (at, body) => p.run(`fetch('${at}',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:${JSON.stringify(JSON.stringify(body))}}).then(r=>r.status)`);
// A circle on the base picture.
export const circle = async q => {
  await q.run(`studio.make(true)`); await q.click('#regionPanel summary'); await q.click('#drawOpen'); await q.until(`document.querySelector('#drawDialog').open&&document.querySelector('#drawCanvas').width>0&&!document.querySelector('#drawPaint').disabled`); await sleep(300);
  await q.run(`document.querySelector('#drawPaint').click()`); const [left, top, wide, high] = await q.run(`(r=>[r.left,r.top,r.width,r.height])(document.querySelector('#drawCanvas').getBoundingClientRect())`); await q.drag([left + wide * .4, top + high * .4], [left + wide * .6, top + high * .6]);
  await q.until(`/可修改/.test(${text('#maskStats')})`); await q.click('#drawApply'); await q.until(`!document.querySelector('#drawDialog').open&&!!regionFile`);
};
