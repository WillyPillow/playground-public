// Which pointer events grant user activation (needed for AudioContext.resume / navigator.vibrate)?
// Everything is recorded in-page at event time; no page.evaluate() runs before the gestures,
// because CDP evaluate may itself carry a user gesture.
import { createRequire } from 'node:module';
const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');

const html = `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;overflow:hidden}#a{position:absolute;inset:0;background:#fde;touch-action:none}</style>
<div id=a></div>
<script>
const AC = window.AudioContext||window.webkitAudioContext;
const ac = new AC();
window.log=[{t:'load', state:ac.state, act:navigator.userActivation.isActive, has:navigator.userActivation.hasBeenActive}];
const el=document.getElementById('a');
for(const t of ['pointerdown','pointermove','pointerup','touchstart','touchmove','touchend','mousedown','mouseup','click','keydown','keyup']){
  (t.startsWith('key')?window:el).addEventListener(t,e=>{
    const entry={t, pt:e.pointerType||'', act:navigator.userActivation.isActive, has:navigator.userActivation.hasBeenActive, stateBefore:ac.state};
    let vib; try{vib=navigator.vibrate?navigator.vibrate(1):'n/a'}catch(err){vib='throw'}
    entry.vib=vib;
    if(!window.noResume){ ac.resume(); }
    window.log.push(entry);
    setTimeout(()=>{entry.stateAfter=ac.state},60);
  });
}
</script>`;

import { writeFileSync } from 'node:fs';
writeFileSync(new URL('./activation.html', import.meta.url), html);
async function run(label, opts, gesture) {
  const browser = await chromium.launch({ args: ['--autoplay-policy=document-user-activation-required'] });
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  await page.goto('file://' + new URL('./activation.html', import.meta.url).pathname);
  await page.waitForTimeout(200);
  const cdp = await ctx.newCDPSession(page);
  await gesture(page, cdp);
  await page.waitForTimeout(300);
  const log = await page.evaluate(() => window.log);
  await browser.close();
  // collapse repeated moves
  const rows = []; let last = '';
  for (const e of log) { const k = JSON.stringify(e); const key = e.t + e.act + e.stateBefore + e.stateAfter; if (key === last && e.t.endsWith('move')) continue; if (e.t==='touchmove'||e.t==='touchstart'||e.t==='touchend'||e.t==='mouseup'||e.t==='keyup') continue; last = key; rows.push(e); }
  console.log('\n== ' + label);
  for (const e of rows) console.log(' ', (e.t + ' ' + (e.pt || '')).padEnd(22), 'active=' + e.act, 'sticky=' + e.has, 'audio ' + (e.stateBefore || e.state) + (e.stateAfter ? ' -> ' + e.stateAfter : ''), e.vib !== undefined ? 'vibrate()=' + e.vib : '');
}

var touchPts = pts => pts.map(([x, y, id]) => ({ x, y, id, radiusX: 12, radiusY: 12, force: 1 }));

await run('TOUCH: finger down, rub 100px for 400ms, then lift', { viewport: { width: 400, height: 700 }, hasTouch: true, isMobile: true }, async (page, cdp) => {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: touchPts([[200, 300, 1]]) });
  for (let i = 1; i <= 20; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: touchPts([[200 + Math.sin(i / 3) * 50, 300, 1]]) }); await page.waitForTimeout(20); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
});

await run('TOUCH: quick tap', { viewport: { width: 400, height: 700 }, hasTouch: true, isMobile: true }, async (page, cdp) => {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: touchPts([[200, 300, 1]]) });
  await page.waitForTimeout(60);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
});

await run('MOUSE: press, drag, release', { viewport: { width: 1280, height: 800 } }, async (page) => {
  await page.mouse.move(300, 300);
  await page.waitForTimeout(50);
  await page.mouse.down();
  await page.waitForTimeout(50);
  await page.mouse.move(400, 300, { steps: 5 });
  await page.mouse.up();
});

await run('MOUSE: hover only (no press)', { viewport: { width: 1280, height: 800 } }, async (page) => {
  await page.mouse.move(300, 300);
  await page.mouse.move(500, 400, { steps: 5 });
});

await run('KEYBOARD: press "1"', { viewport: { width: 1280, height: 800 } }, async (page) => {
  await page.keyboard.press('1');
});
