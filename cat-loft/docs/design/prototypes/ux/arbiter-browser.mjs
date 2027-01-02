// Drive the gesture arbiter with REAL Chromium pointer events produced from multi-touch input (CDP),
// to confirm the event wiring recipe (capture, touch-action, per-frame evaluation) on an actual browser.
import { createRequire } from 'node:module';
import http from 'node:http';
import { readFileSync } from 'node:fs';
const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');
const here = new URL('.', import.meta.url).pathname;

const page_html = `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;overflow:hidden;overscroll-behavior:none}
#c{position:fixed;inset:0;touch-action:none;background:#fde;-webkit-user-select:none;user-select:none}
#hud{position:fixed;left:0;right:0;bottom:0;height:80px;background:#333}</style>
<div id=c tabindex=0></div><div id=hud></div>
<script type=module>
import { createArbiter } from './gesture-arbiter.mjs';
const el = document.getElementById('c');
window.out = []; window.tool = 'hand'; window.perFrame = []; let movesThisFrame = 0;
const pick = (x, y) => y < 200 ? 'cat' : 'floor';
const claims = (hit) => window.tool === 'laser' ? 'immediate' : window.tool === 'hand' ? (hit === 'floor' ? 'none' : 'press') : 'press';
const arb = createArbiter({ emit: (n, d) => window.out.push({ n, ...d }), pick, claims });
let rect = el.getBoundingClientRect(); addEventListener('resize', () => rect = el.getBoundingClientRect());
const norm = e => ({ id: e.pointerId, x: e.clientX - rect.left, y: e.clientY - rect.top, type: e.pointerType, button: e.button, buttons: e.buttons, t: e.timeStamp });
el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); arb.down(norm(e)); });
el.addEventListener('pointermove', e => { movesThisFrame++; arb.move(norm(e)); });
el.addEventListener('pointerup', e => arb.up(norm(e)));
el.addEventListener('pointercancel', e => arb.cancel(norm(e)));
el.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('blur', () => arb.cancel());
document.addEventListener('visibilitychange', () => { if (document.hidden) arb.cancel(); });
(function loop() { if (movesThisFrame) window.perFrame.push(movesThisFrame); movesThisFrame = 0; arb.frame(); requestAnimationFrame(loop); })();
window.ready = true;
</script>`;

const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url.startsWith('/index')) { res.writeHead(200, { 'content-type': 'text/html' }); res.end(page_html); return; }
  try { const body = readFileSync(here + req.url.replace(/^\/+/, '').replace(/\.\./g, '')); res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(body); } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 400, height: 700 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.goto(url); await page.waitForFunction(() => window.ready);
const cdp = await ctx.newCDPSession(page);
const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, id]) => ({ x, y, id, radiusX: 10, radiusY: 10, force: 1 })) });
const take = () => page.evaluate(() => { const o = window.out; window.out = []; const pf = window.perFrame; window.perFrame = []; return { o, pf }; });
const summary = o => { const m = {}; for (const e of o) m[e.n] = (m[e.n] || 0) + 1; return Object.entries(m).map(([k, v]) => k + (v > 1 ? ' x' + v : '')).join(', ') || '(nothing)'; };
let fails = 0; const ok = (name, cond, detail) => { console.log((cond ? '  ok   ' : '  FAIL ') + name + (detail ? '   [' + detail + ']' : '')); if (!cond) fails++; };

// 1. one finger rubbing a cat
await T('touchStart', [[200, 100, 1]]);
for (let i = 1; i <= 24; i++) { await T('touchMove', [[200 + Math.sin(i / 2.5) * 60, 100 + i, 1]]); await page.waitForTimeout(16); }
await T('touchEnd', []); await page.waitForTimeout(60);
let r = await take();
ok('rub on cat -> dragstart, drags, release; never an orbit', r.o[0].n === 'tool:dragstart' && r.o.at(-1).n === 'tool:release' && !r.o.some(e => e.n.startsWith('cam:')), summary(r.o));

// 2. two fingers dragging in parallel (orbit) - real sequential pointermoves
await T('touchStart', [[150, 400, 1]]); await page.waitForTimeout(30); await T('touchStart', [[150, 400, 1], [250, 400, 2]]);
for (let i = 1; i <= 12; i++) { await T('touchMove', [[150 + i * 9, 400, 1], [250 + i * 9, 400, 2]]); await page.waitForTimeout(16); }
await T('touchEnd', []); await page.waitForTimeout(60);
r = await take();
const zooms = r.o.filter(e => e.n === 'cam:zoom');
ok('parallel two-finger drag -> orbit only, zero zoom events', r.o.some(e => e.n === 'cam:orbit') && zooms.length === 0, summary(r.o));
console.log('       pointermove events per animation frame during the two-finger drag:', r.pf.slice(0, 12).join(' '));

// 3. pinch out
await T('touchStart', [[170, 400, 1]]); await page.waitForTimeout(20); await T('touchStart', [[170, 400, 1], [230, 400, 2]]);
for (let i = 1; i <= 12; i++) { await T('touchMove', [[170 - i * 6, 400, 1], [230 + i * 6, 400, 2]]); await page.waitForTimeout(16); }
await T('touchEnd', [[98, 400, 1]]); await page.waitForTimeout(30);
for (let i = 1; i <= 5; i++) { await T('touchMove', [[98 + i * 15, 400 - i * 15, 1]]); await page.waitForTimeout(16); }   // leftover finger wanders
await T('touchEnd', []); await page.waitForTimeout(60);
r = await take();
const total = r.o.filter(e => e.n === 'cam:zoom').reduce((a, e) => a * e.ratio, 1);
ok('pinch out -> zoom only; cumulative ratio ~ (204-4%)/60', r.o.some(e => e.n === 'cam:zoom') && !r.o.some(e => e.n === 'cam:orbit') && total > 2.5 && total < 3.5, summary(r.o) + ', total ratio ' + total.toFixed(2));
ok('leftover finger after pinch produced nothing', !r.o.some(e => e.n.startsWith('tool:') || e.n === 'world:tap'));

// 4. laser on, second finger arrives mid-gesture
await page.evaluate(() => { window.tool = 'laser'; });
await T('touchStart', [[200, 300, 1]]); await page.waitForTimeout(16);
for (let i = 1; i <= 5; i++) { await T('touchMove', [[200 + i * 10, 300, 1]]); await page.waitForTimeout(16); }
await T('touchStart', [[250, 300, 1], [300, 500, 2]]); await page.waitForTimeout(30);
await T('touchEnd', []); await page.waitForTimeout(60);
r = await take();
ok('laser: down at once, cancelled (not released) by second finger', r.o[0].n === 'tool:down' && r.o.some(e => e.n === 'tool:cancel') && !r.o.some(e => e.n === 'tool:release'), summary(r.o));

// 5. finger starts on the canvas and slides over the HUD bar: gesture must keep flowing (capture)
await page.evaluate(() => { window.tool = 'throw'; });
await T('touchStart', [[200, 560, 1]]);
for (let i = 1; i <= 8; i++) { await T('touchMove', [[200, 560 + i * 15, 1]]); await page.waitForTimeout(16); }
await T('touchEnd', []); await page.waitForTimeout(60);
r = await take();
ok('drag that wanders over the HUD keeps going and ends in a release with velocity', r.o.at(-1).n === 'tool:release' && Math.abs(r.o.at(-1).vy) > 300, summary(r.o) + ', vy ' + Math.round(r.o.at(-1).vy));

await browser.close(); server.close();
console.log(fails ? `\n${fails} FAILED` : '\nall browser checks passed');
process.exit(fails ? 1 : 0);
