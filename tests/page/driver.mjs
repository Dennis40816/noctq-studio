// Drive a real Chromium browser over its debugging port, with Node's own WebSocket. Nothing to install.
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const sleep = ms => new Promise(done => setTimeout(done, ms));
const PLACES = ['BraveSoftware/Brave-Browser/Application/brave.exe', 'Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe'];

export function browserPath() {
  if (process.env.NOCTQ_BROWSER) return process.env.NOCTQ_BROWSER;
  for (const place of PLACES) for (const root of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']]) {
    const file = root && path.join(root, place);
    if (file && fs.existsSync(file)) return file;
  }
  return ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(file => fs.existsSync(file)) ?? null;
}

// Node refuses to connect to these ports, as browsers do. The browser takes any free port, so once in a while it is one of them.
const REFUSED = new Set([1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080,
  18188, 18189, 18190, 18191, 18886, 18222, 18223, 18225]); // Leave the workbench and GPU service ports alone.

const over = browser => browser.exitCode !== null || browser.signalCode !== null;
// It ends hard when nobody can ask it any more. It also gets a high priority, see end() in programs.py, which ends what is left of it.
const stop = browser => { if (over(browser)) return; try { os.setPriority(browser.pid, os.constants.priority.PRIORITY_HIGH); } catch { } browser.kill('SIGKILL'); };
// One browser had eight processes. Without a spare renderer and an empty window, and with the network and the drawing inside, it has four.
const FEW = ['--disable-features=SpareRendererForSitePerProcess', '--enable-features=NetworkServiceInProcess2', '--in-process-gpu', '--no-startup-window'];

// more: further flags for the browser.
export async function launch(folder, turn = 1, more = []) {
  const profile = path.join(folder, 'browser' + (turn > 1 ? turn : ''));
  const browser = spawn(browserPath(), ['--headless=new', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--user-data-dir=' + profile, '--remote-debugging-port=0', '--no-first-run',
    '--no-default-browser-check', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-extensions',
    '--disable-gpu', '--disable-breakpad', '--force-prefers-reduced-motion', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', ...FEW, ...more], {stdio: 'ignore'});
  let asked = false; process.on('exit', () => { if (!asked) stop(browser); }); // Also after an error that nobody caught.
  const ready = path.join(profile, 'DevToolsActivePort');
  let lines = [];
  for (let i = 0; i < 1200 && lines.length < 2 && !over(browser); i++) { await sleep(50); try { lines = fs.readFileSync(ready, 'utf8').trim().split('\n'); } catch { } }
  if (lines.length < 2) throw Error('the browser did not start');
  if (REFUSED.has(+lines[0])) { stop(browser); return launch(folder, turn + 1, more); }
  const socket = new WebSocket('ws://127.0.0.1:' + lines[0] + lines[1].trim());
  await new Promise((ok, bad) => { socket.onopen = ok; socket.onerror = bad; });
  let last = 0; const waiting = new Map(), listeners = [];
  socket.onmessage = event => {
    const m = JSON.parse(event.data);
    if (!m.id) { for (const f of listeners) f(m); return; }
    const w = waiting.get(m.id); waiting.delete(m.id);
    m.error ? w.bad(Error(m.error.message)) : w.ok(m.result);
  };
  // While a finger scrolled a long list, a browser drew nothing for up to 18 seconds. Its page still answered.
  const raw = (method, params = {}, sessionId) => new Promise((ok, bad) => { waiting.set(++last, {ok, bad}); setTimeout(() => bad(Error('no answer to ' + method + ' ' + JSON.stringify(params).slice(0, 200))), 60000).unref(); socket.send(JSON.stringify({id: last, method, params, sessionId})); });

  // beside: in a window of its own, so that it is looked at while the first page is, too.
  async function page(width, height, beside = false) {
    const {targetId} = await raw('Target.createTarget', {url: 'about:blank', ...(beside ? {newWindow: true} : {})});
    const {sessionId} = await raw('Target.attachToTarget', {targetId, flatten: true});
    const send = (method, params) => raw(method, params, sessionId), problems = [];
    listeners.push(m => {
      if (m.sessionId !== sessionId) return;
      if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') problems.push(m.params.entry.text + ' ' + (m.params.entry.url ?? ''));
      if (m.method === 'Page.javascriptDialogOpening') void send('Page.handleJavaScriptDialog', {accept: true});
    });
    for (const domain of ['Page', 'Runtime', 'Log', 'DOM']) await send(domain + '.enable');
    if (beside) await send('Emulation.setFocusEmulationEnabled', {enabled: true});
    if (process.env.NOCTQ_PAGE_SLOW) await send('Emulation.setCPUThrottlingRate', {rate: +process.env.NOCTQ_PAGE_SLOW}); // As on a slow computer, for this page alone.
    // The flows were written with the built-in model for the writing. p.unchosen() leaves that to the page, as for somebody who never chose.
    const {identifier} = await send('Page.addScriptToEvaluateOnNewDocument', {source: `try{localStorage.getItem('noctq-backup-told')??localStorage.setItem('noctq-backup-told','none');localStorage.getItem('noctq.helper')??localStorage.setItem('noctq.helper','builtin')}catch{}`});
    const p = {send, problems};
    p.unchosen = async () => { await send('Page.removeScriptToEvaluateOnNewDocument', {identifier}); await p.run(`localStorage.removeItem('noctq.helper')`); };
    p.size = (w, h) => send('Emulation.setDeviceMetricsOverride', {width: w, height: h, deviceScaleFactor: 1, mobile: false});
    p.run = async expression => {
      const r = await send('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true, userGesture: true});
      if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    p.until = async (expression, what = expression, ms = 30000) => {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await p.run(expression).catch(() => false)) return;
      throw Error('never happened: ' + what + ', the newest jobs are ' + await p.run(`data.jobs.slice(0,3).map(j=>j.status+(j.error?' ('+j.error+')':'')).join()+', the page says: '+document.querySelector('#toast').textContent+', the training says: '+document.querySelector('#trainNote').textContent+', the notice: '+document.querySelector('#noticeText').textContent+', the island says: '+(document.querySelector('#islePill')?.checkVisibility()?document.querySelector('#isleSay').textContent:'nothing')+', the canvas shows number '+data.jobs.findIndex(j=>j.id===studio.current())+(pollingError?', and the last look failed':'')`).catch(() => 'unknown'));
    };
    p.go = async url => { await send('Page.navigate', {url}); await p.until('document.readyState==="complete"&&!!studio&&lastBoardRead>0', 'the page is ready'); };
    p.phone = async (w, h) => { await send('Emulation.setDeviceMetricsOverride', {width: w, height: h, deviceScaleFactor: 1, mobile: true}); await p.touch(true); };
    p.touch = on => send('Emulation.setTouchEmulationEnabled', {enabled: on}); // The page then sees a coarse pointer.
    p.shot = async file => fs.writeFileSync(file, Buffer.from((await send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
    const mouse = (type, x, y, button = 'left') => send('Input.dispatchMouseEvent', {type, x, y, button, clickCount: 1});
    // Click where a person would click, and fail when something else lies on top. On a busy computer the page may move things just before the press. What came there gets nothing of it, and the click looks again. A click that the page itself makes on another button is none of its business.
    p.click = async target => {
      const find = `(()=>{const t=${JSON.stringify(target)};return t.startsWith('text=')?[...document.querySelectorAll('button,summary,a,label')].find(n=>n.checkVisibility()&&n.textContent.trim()===t.slice(5)):document.querySelector(t)})()`;
      await p.until(`!${find}?.disabled`).catch(() => { }); // A button is off for a moment after a job ends.
      for (let turn = 1, missed = true, end = Date.now() + 1000; missed; turn++) {
        const at = await p.run(`(async()=>{let e=${find};if(!e)return 'missing';if(e.disabled)return 'disabled';e.scrollIntoView({block:'nearest'});await new Promise(f=>requestAnimationFrame(f));if(!e.isConnected)e=${find}??e;
          const right=hit=>hit&&(e.contains(hit)||hit.contains(e)&&hit.tagName==='LABEL'),r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;if(!r.width)return 'not visible';const hit=document.elementFromPoint(x,y);
          if(!right(hit))return 'covered by '+(hit?hit.tagName+'#'+hit.id+'.'+hit.className:'nothing, it is off the page');
          const types=['pointerdown','mousedown','pointerup','mouseup','click'];let missed=false;
          const look=q=>{if(!q.isTrusted)return;if(!e.isConnected)e=${find}??e;if(q.type==='pointerdown'||q.type==='click'&&!right(document.elementFromPoint(q.clientX,q.clientY)))missed=!right(q.target);if(missed){q.preventDefault();q.stopImmediatePropagation();}};
          for(const type of types)addEventListener(type,look,true);window.pressed=()=>{for(const type of types)removeEventListener(type,look,true);return missed;};
          return [x,y]})()`);
        if (/^covered/.test(at) && Date.now() < end) { turn--; await sleep(40); continue; } // A menu that has just opened may still be on its way to its place.
        if (!Array.isArray(at)) throw Error(target + ' is ' + at);
        await p.press(...at);
        missed = await p.run('window.pressed?.()').catch(() => false); // The page may be another one by now.
        if (missed && turn === 5) throw Error(target + ' moves away from every press');
      }
    };
    p.press = async (x, y, down = 0) => { await mouse('mouseMoved', x, y, 'none'); await mouse('mousePressed', x, y); await sleep(down); await mouse('mouseReleased', x, y); };
    p.hover = async selector => { const [x, y] = await p.run(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); await mouse('mouseMoved', x, y, 'none'); };
    p.drag = async (from, to) => { await mouse('mousePressed', ...from); for (let i = 1; i <= 8; i++) await mouse('mouseMoved', ...from.map((v, k) => v + (to[k] - v) * i / 8)); await mouse('mouseReleased', ...to); };
    p.key = async (key, code, modifiers = 0) => { for (const type of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', {type, key, code: key, windowsVirtualKeyCode: code, modifiers}); };
    p.type = async (selector, text) => { await p.run(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.focus();e.select?.()})()`); await send('Input.insertText', {text}); };
    p.pick = (selector, value) => p.run(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
    p.file = async (selector, files) => { const {root} = await send('DOM.getDocument'), {nodeId} = await send('DOM.querySelector', {nodeId: root.nodeId, selector}); await send('DOM.setFileInputFiles', {nodeId, files}); };
    await p.size(width, height);
    return p;
  }
  // Asked to close, it gives its files back, and its folder can go, see own_folder() in programs.py, which also waits for it. One that is ended hard keeps some of them for minutes on a busy computer.
  const close = async () => { if (over(browser)) return; asked = true; try { os.setPriority(browser.pid, os.constants.priority.PRIORITY_HIGH); } catch { } await Promise.race([raw('Browser.close').catch(() => { }), sleep(2000)]); };
  return {page, close};
}
