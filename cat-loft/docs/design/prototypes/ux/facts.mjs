// Browser platform facts that the control scheme depends on.
// Run: node facts.mjs
import { createRequire } from 'node:module';
const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');

const html = `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1">
<style>
html,body{margin:0;height:100%;overflow:hidden}
#a,#b{position:absolute;left:0;width:100%;height:50%}
#a{top:0;background:#fde;touch-action:none}
#b{top:50%;background:#def}            /* default touch-action:auto */
#hud{position:absolute;left:100px;top:100px;width:100px;height:100px;background:#333}
#tall{height:3000px}
</style>
<div id=a></div><div id=b></div><div id=hud></div>
<script>
window.log=[];
const rec=(tag,e)=>window.log.push({tag,type:e.type,id:e.pointerId,pt:e.pointerType,x:Math.round(e.clientX),y:Math.round(e.clientY),
  act:navigator.userActivation?navigator.userActivation.isActive:null,
  has:navigator.userActivation?navigator.userActivation.hasBeenActive:null,
  tgt:e.target.id, buttons:e.buttons, co:(e.getCoalescedEvents?e.getCoalescedEvents().length:-1)});
for(const id of ['a','b']){
  const el=document.getElementById(id);
  for(const t of ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture','gotpointercapture'])
    el.addEventListener(t,e=>{rec(id,e); if(t==='pointerdown'&&window.capture){try{el.setPointerCapture(e.pointerId)}catch(err){window.log.push({err:String(err)})}}});
}
document.getElementById('hud').addEventListener('pointermove',e=>rec('hud',e));
for(const t of ['touchstart','touchend','mousedown','click','keydown'])
  window.addEventListener(t,e=>window.log.push({tag:'win',type:e.type,act:navigator.userActivation.isActive,has:navigator.userActivation.hasBeenActive}),true);
window.AC = window.AudioContext||window.webkitAudioContext;
</script>`;

const browser = await chromium.launch({ args: ['--autoplay-policy=user-gesture-required'] });
const out = {};

// ---------- touch context ----------
{
  const ctx = await browser.newContext({ viewport: { width: 400, height: 700 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.setContent(html);
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, id]) => ({ x, y, id, radiusX: 12, radiusY: 12, force: 1 })) });
  const take = async () => { const l = await page.evaluate(() => { const l = window.log; window.log = []; return l; }); return l; };

  // 1. AudioContext state before any gesture
  out.audioBefore = await page.evaluate(() => { window.ac = new AC(); return ac.state; });

  // 2. finger down (no lift) in the touch-action:none zone -> is user activation granted? can audio resume?
  await touch('touchStart', [[200, 300, 1]]);
  await page.waitForTimeout(50);
  out.afterTouchStart = await page.evaluate(async () => {
    const p = ac.resume(); const r = await Promise.race([p.then(() => 'resolved'), new Promise(r => setTimeout(() => r('pending'), 300))]);
    return { act: navigator.userActivation.isActive, has: navigator.userActivation.hasBeenActive, resume: r, state: ac.state };
  });
  // drag 80px while still down (a rub): still not activated?
  for (let i = 1; i <= 8; i++) { await touch('touchMove', [[200 + i * 10, 300, 1]]); await page.waitForTimeout(16); }
  out.afterTouchMove = await page.evaluate(() => ({ act: navigator.userActivation.isActive, has: navigator.userActivation.hasBeenActive, state: ac.state }));
  await touch('touchEnd', []);
  await page.waitForTimeout(100);
  out.afterTouchEnd = await page.evaluate(() => ({ act: navigator.userActivation.isActive, has: navigator.userActivation.hasBeenActive, state: ac.state }));
  const l1 = await take();
  out.touchNoneZoneEvents = l1.filter(e => e.type && e.tag !== 'win').map(e => e.type).reduce((m, t) => (m[t] = (m[t] || 0) + 1, m), {});
  out.touchActivationByEvent = l1.filter(e => ['pointerdown', 'pointerup', 'touchstart', 'touchend'].includes(e.type)).map(e => `${e.tag}:${e.type} act=${e.act}`);

  // 3. same drag in the default touch-action zone (#b): expect pointercancel once the browser claims the pan
  await page.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<div id=tall></div>'); document.documentElement.style.overflow = 'auto'; document.body.style.overflow = 'auto'; document.body.style.height = 'auto'; });
  await touch('touchStart', [[200, 500, 1]]);
  for (let i = 1; i <= 10; i++) { await touch('touchMove', [[200, 500 - i * 12, 1]]); await page.waitForTimeout(16); }
  await touch('touchEnd', []);
  await page.waitForTimeout(100);
  const l2 = await take();
  out.touchAutoZoneEvents = l2.filter(e => e.type && e.tag !== 'win').map(e => e.type).reduce((m, t) => (m[t] = (m[t] || 0) + 1, m), {});

  // 4. two fingers in the none zone: do we get two independent pointer streams with distinct ids?
  await touch('touchStart', [[150, 200, 1]]);
  await page.waitForTimeout(30);
  await touch('touchStart', [[150, 200, 1], [250, 200, 2]]);
  for (let i = 1; i <= 6; i++) { await touch('touchMove', [[150 - i * 5, 200, 1], [250 + i * 5, 200, 2]]); await page.waitForTimeout(16); }
  await touch('touchEnd', [[120, 200, 1]]);
  await page.waitForTimeout(20);
  await touch('touchEnd', []);
  await page.waitForTimeout(50);
  const l3 = await take();
  out.twoFinger = { ids: [...new Set(l3.filter(e => e.type === 'pointerdown').map(e => e.id))], downs: l3.filter(e => e.type === 'pointerdown').length, ups: l3.filter(e => e.type === 'pointerup').length, moves: l3.filter(e => e.type === 'pointermove').length, cancels: l3.filter(e => e.type === 'pointercancel').length };

  // 5. implicit capture on touch: finger starts on #a, drags over #hud -> who gets the moves?
  await page.evaluate(() => { document.documentElement.style.overflow = 'hidden'; document.body.style.overflow = 'hidden'; window.scrollTo(0, 0); });
  await touch('touchStart', [[50, 150, 1]]);
  for (let i = 1; i <= 8; i++) { await touch('touchMove', [[50 + i * 12, 150, 1]]); await page.waitForTimeout(16); }
  await touch('touchEnd', []);
  await page.waitForTimeout(50);
  const l4 = await take();
  out.touchDragOverHud = l4.filter(e => e.type === 'pointermove').map(e => e.tag).reduce((m, t) => (m[t] = (m[t] || 0) + 1, m), {});

  out.vibrate = await page.evaluate(() => ({ exists: typeof navigator.vibrate, ret: (() => { try { return navigator.vibrate(10); } catch (e) { return 'throw ' + e; } })() }));
  out.maxTouchPoints = await page.evaluate(() => navigator.maxTouchPoints);
  out.mq = await page.evaluate(() => ({ coarse: matchMedia('(pointer: coarse)').matches, hoverNone: matchMedia('(hover: none)').matches, anyFine: matchMedia('(any-pointer: fine)').matches }));
  await ctx.close();
}

// ---------- mouse context ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.setContent(html);
  const take = async () => page.evaluate(() => { const l = window.log; window.log = []; return l; });
  out.mouseAudioBefore = await page.evaluate(() => { window.ac = new AC(); return ac.state; });
  // without capture: press on #a, drag over the hud
  await page.mouse.move(50, 150); await page.mouse.down();
  out.mouseAfterDown = await page.evaluate(async () => { const p = ac.resume(); const r = await Promise.race([p.then(() => 'resolved'), new Promise(r => setTimeout(() => r('pending'), 300))]); return { act: navigator.userActivation.isActive, resume: r, state: ac.state }; });
  for (let i = 1; i <= 8; i++) await page.mouse.move(50 + i * 12, 150);
  await page.mouse.up();
  const m1 = await take();
  out.mouseDragOverHud_noCapture = m1.filter(e => e.type === 'pointermove').map(e => e.tag).reduce((m, t) => (m[t] = (m[t] || 0) + 1, m), {});
  // with capture
  await page.evaluate(() => { window.capture = true; });
  await page.mouse.move(50, 150); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(50 + i * 12, 150);
  await page.mouse.up();
  const m2 = await take();
  out.mouseDragOverHud_capture = m2.filter(e => e.type === 'pointermove').map(e => e.tag).reduce((m, t) => (m[t] = (m[t] || 0) + 1, m), {});
  out.mouseMq = await page.evaluate(() => ({ coarse: matchMedia('(pointer: coarse)').matches, hover: matchMedia('(hover: hover)').matches, rm: matchMedia('(prefers-reduced-motion: reduce)').matches }));
  await ctx.close();
}

// ---------- sandboxed iframe: storage / dialogs / fullscreen / pointer lock ----------
{
  const ctx = await browser.newContext({ viewport: { width: 400, height: 700 } });
  const page = await ctx.newPage();
  const inner = `<script>
    const r={};
    try{localStorage.setItem('k','v');r.ls='ok'}catch(e){r.ls='throws '+e.name}
    try{r.alert=String(alert('x'))}catch(e){r.alert='throws '+e.name}
    try{r.confirm=String(confirm('x'))}catch(e){r.confirm='throws '+e.name}
    try{r.prompt=String(prompt('x'))}catch(e){r.prompt='throws '+e.name}
    r.fullscreenEnabled=document.fullscreenEnabled;
    r.vibrate=typeof navigator.vibrate;
    try{r.vib=navigator.vibrate(5)}catch(e){r.vib='throws '+e.name}
    parent.postMessage(r,'*');
  <\/script>`;
  await page.setContent(`<iframe id=f sandbox="allow-scripts" srcdoc="${inner.replace(/"/g, '&quot;')}"></iframe><script>window.res=new Promise(r=>addEventListener('message',e=>r(e.data)))</script>`);
  out.sandboxedIframe = await page.evaluate(() => Promise.race([window.res, new Promise(r => setTimeout(() => r('timeout'), 2000))]));
  await ctx.close();
}

await browser.close();
console.log(JSON.stringify(out, null, 1));
