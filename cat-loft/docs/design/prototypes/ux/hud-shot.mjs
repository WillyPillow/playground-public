// Screenshot the HUD mock at the target sizes and measure every interactive element.
import { createRequire } from 'node:module';
const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');
const here = new URL('.', import.meta.url).pathname;
const sizes = [[400, 700, true], [360, 640, true], [400, 560, true], [700, 360, true], [1024, 700, false], [1280, 800, false]];
const browser = await chromium.launch();
for (const [w, h, touch] of sizes) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1 });
  const page = await ctx.newPage();
  await page.goto('file://' + here + 'hud-mock.html');
  await page.waitForTimeout(100);
  const m = await page.evaluate(() => {
    const r = el => { const b = el.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height), r: Math.round(b.right), b: Math.round(b.bottom) }; };
    const q = s => [...document.querySelectorAll(s)].map(r);
    const groups = { cats: r(document.querySelector('#cats')), sys: r(document.querySelector('#sys')), toast: r(document.querySelector('#toast')), tools: r(document.querySelector('#tools')), ctx: r(document.querySelector('#ctx')), cam: r(document.querySelector('#cam')), hint: r(document.querySelector('#hint')) };
    const btns = [...document.querySelectorAll('button')].map(b => ({ label: b.getAttribute('aria-label'), ...r(b) }));
    const minBtn = btns.reduce((a, b) => Math.min(a, b.w, b.h), 1e9);
    // overlap check between top-level groups
    const names = Object.keys(groups); const overlaps = [];
    for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) { const a = groups[names[i]], b = groups[names[j]]; if (a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b) overlaps.push(names[i] + ' x ' + names[j]); }
    const off = names.filter(n => groups[n].x < 0 || groups[n].y < 0 || groups[n].r > innerWidth || groups[n].b > innerHeight);
    const freeTop = Math.max(groups.cats.b, groups.sys.b), freeBottom = Math.min(groups.ctx.y, groups.cam.y, groups.tools.y);
    return { groups, minBtn, overlaps, off, playArea: { top: freeTop, bottom: freeBottom, height: freeBottom - freeTop }, tool: r(document.querySelector('.tool')) };
  });
  console.log(`\n${w}x${h}  min button side ${m.minBtn}px  tool ${m.tool.w}px  free play band y=${m.playArea.top}..${m.playArea.bottom} (${m.playArea.height}px)`);
  console.log('  overlaps:', m.overlaps.join(', ') || 'none', '| off-screen:', m.off.join(', ') || 'none');
  for (const [k, g] of Object.entries(m.groups)) console.log('   ', k.padEnd(6), `x ${g.x}..${g.r}  y ${g.y}..${g.b}  (${g.w} x ${g.h})`);
  await page.screenshot({ path: `${here}hud-${w}x${h}.png` });
  if ((w === 400 && h === 700) || w === 1280) { await page.evaluate(() => document.body.classList.add('attract')); await page.screenshot({ path: `${here}attract-${w}x${h}.png` }); }
  await ctx.close();
}
await browser.close();
