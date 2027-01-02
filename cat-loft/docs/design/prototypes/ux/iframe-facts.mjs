// Facts about running inside a sandboxed iframe (opaque origin), measured in Chromium:
//  - does a drag that leaves the iframe still deliver pointermove / pointerup (with and without setPointerCapture)?
//  - does a tap inside the frame unlock AudioContext and navigator.vibrate there?
//  - wheel: can the game stop the host page from scrolling?
import { createRequire } from 'node:module';
import http from 'node:http';
const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');

const inner = `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;overflow:hidden}#c{position:fixed;inset:0;background:#fde;touch-action:none}</style><div id=c></div>
<script>
const AC=window.AudioContext||window.webkitAudioContext; const ac=new AC();
const log=[{t:'load',audio:ac.state}]; const c=document.getElementById('c'); let capture=false, pd=false;
addEventListener('message',e=>{ if(e.data==='capture-on')capture=true; if(e.data==='pd-on')pd=true; if(e.data==='dump'){parent.postMessage({log:log.splice(0)}, '*');} });
for(const t of ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture','pointerleave'])
  c.addEventListener(t,e=>{ const en={t,pt:e.pointerType,x:Math.round(e.clientX),y:Math.round(e.clientY),buttons:e.buttons,act:navigator.userActivation.isActive};
    if(t==='pointerdown'&&capture){ try{c.setPointerCapture(e.pointerId);en.captured=c.hasPointerCapture(e.pointerId)}catch(err){en.capErr=String(err)} }
    if(t==='pointerup'||t==='pointerdown'){ ac.resume(); let v; try{v=navigator.vibrate?navigator.vibrate(5):'n/a'}catch(err){v='throw'} en.vib=v; setTimeout(()=>{en.audioAfter=ac.state},80); }
    log.push(en); });
c.addEventListener('wheel',e=>{ if(pd)e.preventDefault(); log.push({t:'wheel',dy:e.deltaY,cancelable:e.cancelable,prevented:e.defaultPrevented}); },{passive:false});
<\/script>`;

const outer = `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1">
<style>body{margin:0;height:3000px}iframe{position:absolute;left:50px;top:50px;width:400px;height:400px;border:0}</style>
<iframe id=f sandbox="allow-scripts" src="/inner"></iframe>
<script>window.msgs=[];addEventListener('message',e=>window.msgs.push(e.data));
window.dump=()=>new Promise(r=>{const n=window.msgs.length;document.getElementById('f').contentWindow.postMessage('dump','*');const iv=setInterval(()=>{if(window.msgs.length>n){clearInterval(iv);r(window.msgs.pop().log)}},20)});
window.send=m=>document.getElementById('f').contentWindow.postMessage(m,'*');
window.outerUps=0;addEventListener('pointerup',()=>window.outerUps++);
</script>`;

const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(req.url.startsWith('/inner') ? inner.replace('<\\/script>', '</script>') : outer); });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ args: ['--autoplay-policy=document-user-activation-required'] });
const cnt = (log, t) => log.filter(e => e.t === t).length;

// ---- mouse drag leaving the frame
for (const capture of [false, true]) {
  const ctx = await browser.newContext({ viewport: { width: 800, height: 600 } });
  const page = await ctx.newPage(); await page.goto(url); await page.waitForTimeout(300);
  // NB: page.evaluate may carry a user gesture for the OUTER document only; the inner frame's activation is what we read.
  if (capture) await page.evaluate(() => window.send('capture-on'));
  await page.waitForTimeout(50);
  await page.mouse.move(250, 250); await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(250 + i * 40, 250); await page.waitForTimeout(16); }   // leaves the frame at x=450
  await page.mouse.up();                                                                                        // released at x=650, outside
  await page.waitForTimeout(150);
  const log = await page.evaluate(() => window.dump());
  const down = log.find(e => e.t === 'pointerdown');
  const outside = log.filter(e => e.t === 'pointermove' && e.x > 400).length;
  console.log(`MOUSE drag out of the sandboxed frame, setPointerCapture=${capture}:`,
    `moves inside=${log.filter(e => e.t === 'pointermove' && e.x <= 400).length}, moves after leaving=${outside}, pointerup received=${cnt(log, 'pointerup')}, lostpointercapture=${cnt(log, 'lostpointercapture')}`,
    `| pointerdown: active=${down.act} vibrate()=${down.vib} audio ${log[0].audio}->${down.audioAfter}`);
  // come back with no button held: what does the frame see?
  await page.mouse.move(250, 250); await page.mouse.move(260, 250); await page.waitForTimeout(80);
  const back = await page.evaluate(() => window.dump());
  console.log('   re-entering afterwards: first move has buttons =', back.find(e => e.t === 'pointermove')?.buttons);
  await ctx.close();
}

// ---- touch tap inside the frame: audio + vibrate
{
  const ctx = await browser.newContext({ viewport: { width: 500, height: 600 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage(); await page.goto(url); await page.waitForTimeout(300);
  const cdp = await ctx.newCDPSession(page);
  const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, id]) => ({ x, y, id, radiusX: 10, radiusY: 10, force: 1 })) });
  await T('touchStart', [[250, 250, 1]]); await page.waitForTimeout(120);
  for (let i = 1; i <= 6; i++) { await T('touchMove', [[250 + i * 8, 250, 1]]); await page.waitForTimeout(16); }
  await page.waitForTimeout(150);
  await T('touchEnd', []); await page.waitForTimeout(200);
  const log = await page.evaluate(() => window.dump());
  const d = log.find(e => e.t === 'pointerdown'), u = log.find(e => e.t === 'pointerup');
  console.log(`TOUCH inside the sandboxed frame: load audio=${log[0].audio} | pointerdown active=${d.act} vibrate()=${d.vib} audio->${d.audioAfter} | pointerup active=${u.act} vibrate()=${u.vib} audio->${u.audioAfter}`);
  await ctx.close();
}

// ---- wheel over the frame: does the outer page scroll?
for (const pd of [false, true]) {
  const ctx = await browser.newContext({ viewport: { width: 800, height: 600 } });
  const page = await ctx.newPage(); await page.goto(url); await page.waitForTimeout(300);
  if (pd) await page.evaluate(() => window.send('pd-on'));
  await page.waitForTimeout(50);
  await page.mouse.move(250, 250); await page.mouse.wheel(0, 300); await page.waitForTimeout(300);
  const sy = await page.evaluate(() => window.scrollY); const log = await page.evaluate(() => window.dump());
  console.log(`WHEEL over the frame, preventDefault=${pd}: wheel events in frame=${cnt(log, 'wheel')} cancelable=${log.find(e => e.t === 'wheel')?.cancelable}, host page scrolled by ${sy}px`);
  await ctx.close();
}
await browser.close(); server.close();
