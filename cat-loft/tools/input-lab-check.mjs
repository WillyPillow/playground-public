#!/usr/bin/env node
// End-to-end check of the gesture arbiter and camera rig in a real browser, through dev/input-lab.html.
//   node tools/input-lab-check.mjs [--out shots/input-lab]
// Drives real mouse, wheel and (through the debugger protocol) multi-touch input, asserts on what the lab
// logged, and writes screenshots of the three zoom stops at phone and desktop sizes.
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { startServer, projectRoot } from './serve.mjs';
import { launchBrowser, newPage, waitReady, sleep } from './lib/browser.mjs';

const argv = process.argv.slice(2);
const outDir = path.resolve(projectRoot, argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : 'shots/input-lab');
await mkdir(outDir, { recursive: true });

let fails = 0;
const ok = (name, cond, detail = '') => { console.log((cond ? '  ok   ' : '  FAIL ') + name + (detail ? '   [' + detail + ']' : '')); if (!cond) fails++; };
const summary = (ev) => { const m = {}; for (const e of ev) m[e.n] = (m[e.n] || 0) + 1; return Object.entries(m).map(([k, v]) => k + (v > 1 ? ' x' + v : '')).join(', ') || '(nothing)'; };

const server = await startServer({ root: projectRoot });
const browser = await launchBrowser();
const allErrors = [];

async function open(viewport, mobile, query = '') {
  const { page, context, logs } = await newPage(browser, { viewport, mobile, dpr: mobile ? 2 : 1 });
  await page.goto(`${server.url}/dev/input-lab.html${query}`);
  await waitReady(page);
  await page.evaluate(() => window.__lab.rig.setIdleSway(false));
  const take = () => page.evaluate(() => { const o = window.__lab.events.map((e) => ({ ...e })); window.__lab.clear(); return o; });
  const state = () => page.evaluate(() => window.__lab.state());
  // Software WebGL is slow and the lab clamps dt, so wait for the rig to come to rest instead of for wall time.
  const settle = async () => {
    const deadline = Date.now() + 8000;
    await sleep(60);
    while (Date.now() < deadline && (await page.evaluate(() => window.__lab.rig.isMoving))) await sleep(40);
    await sleep(40);
  };
  return { page, context, logs, take, state, settle, viewport };
}

// Framing of one stop, measured in the page: projected bounds of the promised content against the HUD-safe rect.
const framing = (page, stop) => page.evaluate((stop) => {
  const lab = window.__lab; lab.stop(stop);
  const pts = [];
  if (stop === 'room') {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) pts.push({ x: sx * 2.6, y: 0, z: sz * 2.2 }, { x: sx * 2.08, y: 1.9, z: sz * 1.76 });
    pts.push({ x: -2.6, y: 2.6, z: -2.2 }, { x: 2.6, y: 2.6, z: -2.2 }, { x: -2.6, y: 2.6, z: 2.2 });
  } else if (stop === 'play') {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0, 1]) pts.push({ x: 0.15 + sx * 1.4, y, z: 0.35 + sz });
  } else {
    const yaw = lab.rig.state.yaw, f = lab.rig.state.focus;
    pts.push({ x: f.x - 0.3 * Math.cos(yaw), y: 0.13, z: f.z + 0.3 * Math.sin(yaw) }, { x: f.x + 0.3 * Math.cos(yaw), y: 0.13, z: f.z - 0.3 * Math.sin(yaw) });
  }
  let l = 1e9, r = -1e9, t = 1e9, b = -1e9;
  for (const p of pts) { const s = lab.project(p); l = Math.min(l, s.x); r = Math.max(r, s.x); t = Math.min(t, s.y); b = Math.max(b, s.y); }
  const ins = lab.insets;
  const safe = { l: 8, r: innerWidth - 8, t: ins.top + 8, b: innerHeight - ins.bottom - 8 };
  const cat = lab.rig.pixelsPerMetre(lab.rig.state.focus) * 0.6;
  return { l, r, t, b, safe, inside: l >= safe.l - 0.5 && r <= safe.r + 0.5 && t >= safe.t - 0.5 && b <= safe.b + 0.5, cat, span: r - l, dist: lab.rig.state.dist, pitch: lab.rig.state.pitch * 180 / Math.PI, z: lab.rig.state.z };
}, stop);

async function stops(s, label) {
  for (const stop of ['room', 'play', 'close']) {
    const f = await framing(s.page, stop);
    await sleep(120);
    await s.page.screenshot({ path: path.join(outDir, `${label}-${stop}.png`) });
    const short = Math.min(s.viewport.width, s.viewport.height);
    if (stop === 'close') {
      const want = Math.max(130, 0.38 * short);
      ok(`${label} CLOSE: a cat spans about 38 % of the short side`, Math.abs(f.span / want - 1) < 0.1 && f.inside, `${f.span.toFixed(0)} px, want ${want.toFixed(0)}; dist ${f.dist.toFixed(2)} m, pitch ${f.pitch.toFixed(0)}`);
    } else {
      ok(`${label} ${stop.toUpperCase()}: content inside the HUD-safe rect`, f.inside, `x ${f.l.toFixed(0)}..${f.r.toFixed(0)} y ${f.t.toFixed(0)}..${f.b.toFixed(0)} in x ${f.safe.l}..${f.safe.r} y ${f.safe.t}..${f.safe.b}; dist ${f.dist.toFixed(1)} m, cat ${f.cat.toFixed(0)} px`);
    }
  }
  await s.page.evaluate(() => window.__lab.stop('play'));
}

// =============================================================================================== the three stops
console.log('The three zoom stops (full-quality render, HUD mock on)');
for (const [w, h, mobile] of [[400, 700, true], [360, 640, true], [700, 360, true], [1280, 800, false], [1920, 1080, false]]) {
  const s = await open({ width: w, height: h }, mobile);
  const label = `${mobile ? 'phone' : 'desktop'}-${w}x${h}`;
  await stops(s, label);
  if (w === 1280 || w === 400) {
    // the cut-away at the yaw limits and in between
    await s.page.evaluate(() => { window.__lab.pause(); window.__lab.stop('room'); });
    for (const yaw of [-75, -20, 70, 125]) {
      const fade = await s.page.evaluate((yaw) => { const lab = window.__lab, r = lab.rig; r.orbitBy(-(yaw * Math.PI / 180 - r.target.yaw) / (0.22 * Math.PI / 180), 0, 'mouse'); r.orbitEnd(0, 0); lab.step(240); return r.wallFade; }, yaw);
      await sleep(150);
      await s.page.screenshot({ path: path.join(outDir, `${label}-room-yaw${yaw}.png`) });
      const hidden = Object.entries(fade).filter(([, v]) => v < 0.5).map(([k]) => k).join('+');
      ok(`${label} yaw ${yaw}: walls towards the camera are cut away`, hidden.length > 0 && Object.values(fade).some((v) => v === 1), 'hidden: ' + hidden);
    }
  }
  ok(`no page errors (${label})`, s.logs.errors.length === 0, s.logs.errors.join(' | '));
  allErrors.push(...s.logs.errors);
  await s.context.close();
}

// =============================================================================================== desktop
console.log('\nDesktop 1280x800: mouse and wheel');
{
  const s = await open({ width: 1280, height: 800 }, false, '?lite=1');
  const { page } = s;
  await page.evaluate(() => window.__lab.setRendering(false));
  await page.evaluate(() => { window.__prevented = {}; for (const t of ['wheel', 'contextmenu']) window.addEventListener(t, (e) => { window.__prevented[t] = e.defaultPrevented; }); });
  await s.take();

  // hover
  await page.mouse.move(640, 500); await page.mouse.move(660, 510);
  let ev = await s.take();
  ok('mouse move with no button -> hover only', ev.length > 0 && ev.every((e) => e.n === 'hover'), summary(ev));

  // right-drag orbits
  let before = await s.state();
  await page.mouse.move(640, 450); await page.mouse.down({ button: 'right' });
  for (let i = 1; i <= 10; i++) { await page.mouse.move(640 + i * 12, 450); await sleep(16); }
  await sleep(80); await page.mouse.up({ button: 'right' }); await s.settle();
  ev = await s.take(); let after = await s.state();
  const dyaw = (after.yaw - before.yaw) * 180 / Math.PI;
  ok('right-drag -> orbit, no tool events, no context menu', ev.some((e) => e.n === 'camOrbit') && ev.some((e) => e.n === 'camOrbitEnd') && !ev.some((e) => e.n.startsWith('tool') || e.n === 'tap'), summary(ev));
  ok('120 px of mouse drag turns the camera by about 0.22 deg/px', Math.abs(dyaw + (120 - 12) * 0.22) < 3, dyaw.toFixed(1) + ' deg');
  const cm = await page.evaluate(() => { const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); document.getElementById('c').dispatchEvent(e); return e.defaultPrevented; });
  ok('context menu suppressed on the canvas', cm === true);
  await page.evaluate(() => window.__lab.rig.home()); await s.settle();

  // wheel zoom keeps the pointed floor spot under the cursor
  const px = 420, py = 520;
  await page.mouse.move(px, py);
  const P = await page.evaluate(([x, y]) => window.__lab.floorPoint(x, y), [px, py]);
  before = await s.state();
  for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, -100); await sleep(120); }
  await s.settle();
  after = await s.state();
  const at = await page.evaluate((P) => window.__lab.project(P), P);
  ev = await s.take();
  ok('wheel up zooms in by 0.12 per notch', Math.abs(after.z - before.z - 0.36) < 0.01, `z ${before.z.toFixed(3)} -> ${after.z.toFixed(3)}`);
  ok('the pointed floor spot stays under the cursor', Math.hypot(at.x - px, at.y - py) < 1.5, `now at ${at.x.toFixed(1)},${at.y.toFixed(1)} vs ${px},${py}`);
  ok('wheel is default-prevented and the page did not scroll', (await page.evaluate(() => window.__prevented.wheel === true && scrollY === 0 && scrollX === 0)));
  for (let i = 0; i < 14; i++) { await page.mouse.wheel(0, 100); await sleep(40); }
  await s.settle();
  after = await s.state();
  ok('wheel out stops at ROOM (rubber band springs back)', Math.abs(after.z) < 1e-3, 'z ' + after.z.toFixed(4));
  await page.evaluate(() => window.__lab.rig.home()); await s.settle(); await s.take();

  // hand tool: drag on a capsule is the tool, drag on the floor orbits, click on the floor is an unclaimed tap
  const cat = await page.evaluate(() => window.__lab.project({ x: 0.15, y: 0.13, z: 0.35 }));
  await page.mouse.move(cat.x, cat.y); await page.mouse.down();
  for (let i = 1; i <= 8; i++) { await page.mouse.move(cat.x + i * 20, cat.y - i * 6); await sleep(12); }
  await page.mouse.up(); await sleep(80);
  ev = (await s.take()).filter((e) => e.n !== 'hover');
  ok('left-drag starting on a capsule -> toolDown, toolMove, toolUp; never an orbit', ev[0]?.n === 'toolDown' && ev.at(-1)?.n === 'toolUp' && !ev.some((e) => e.n.startsWith('cam')), summary(ev));
  ok('toolDown knows what was pressed and carries the full event shape', ev[0]?.hit === 'cat0' && ['x', 'y', 'dx', 'dy', 'vx', 'vy', 'time', 'buttons'].every((k) => typeof ev[0][k] === 'number') && ev[0].pointerType === 'mouse' && ev[0].shift === false, JSON.stringify(ev[0]));
  ok('a fast mouse release reports a flick velocity along the drag direction', ev.at(-1).vx > 300 && ev.at(-1).vy < -90 && Math.abs(ev.at(-1).vy / ev.at(-1).vx + 0.3) < 0.08, `v ${Math.round(ev.at(-1).vx)},${Math.round(ev.at(-1).vy)}`);

  const fx = 300, fy = 640;
  before = await s.state();
  await page.mouse.move(fx, fy); await page.mouse.down();
  for (let i = 1; i <= 8; i++) { await page.mouse.move(fx + i * 15, fy); await sleep(16); }
  await sleep(100); await page.mouse.up(); await s.settle();
  ev = (await s.take()).filter((e) => e.n !== 'hover'); after = await s.state();
  ok('left-drag on the floor (hand, unclaimed) orbits', ev.some((e) => e.n === 'camOrbit') && !ev.some((e) => e.n.startsWith('tool')) && Math.abs(after.yaw - before.yaw) > 0.2, summary(ev));

  await page.mouse.click(fx, fy); await sleep(400);
  ev = (await s.take()).filter((e) => e.n !== 'hover');
  ok('click on the floor -> one tap, claim none', ev.length === 1 && ev[0].n === 'tap' && ev[0].claim === 'none' && ev[0].hit === null, summary(ev));
  await page.mouse.dblclick(fx, fy); await s.settle();
  ev = (await s.take()).filter((e) => e.n !== 'hover'); after = await s.state();
  ok('double-click on the floor -> tap, tap, doubleTap, camHome; the camera is home again', ev.map((e) => e.n).join() === 'tap,tap,doubleTap,camHome' && Math.abs(after.yaw - 25 * Math.PI / 180) < 1e-3 && Math.abs(after.z - after.stops.zPlay) < 1e-3, summary(ev));

  // alt + left-drag orbits even on a claimed target; a drag that leaves the window keeps flowing (pointer capture)
  await page.evaluate(() => window.__lab.setClaim('press'));
  await page.keyboard.down('Alt'); await page.mouse.move(600, 400); await page.mouse.down();
  for (let i = 1; i <= 6; i++) { await page.mouse.move(600 + i * 15, 400); await sleep(16); }
  await page.mouse.up(); await page.keyboard.up('Alt'); await s.settle();
  ev = (await s.take()).filter((e) => e.n !== 'hover');
  ok('alt + left-drag orbits in any tool', ev.some((e) => e.n === 'camOrbit') && !ev.some((e) => e.n.startsWith('tool')), summary(ev));
  await page.mouse.move(600, 300); await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(600, 300 - i * 40); await sleep(16); }
  await page.mouse.up(); await sleep(50);
  ev = (await s.take()).filter((e) => e.n !== 'hover');
  ok('a drag over the HUD and out of the viewport keeps flowing and ends in toolUp', ev[0]?.n === 'toolDown' && ev.at(-1)?.n === 'toolUp' && ev.filter((e) => e.n === 'toolMove').length >= 8 && ev.at(-1).y < 0, summary(ev) + ', last y ' + ev.at(-1)?.y);

  // blur mid-drag is a cancel
  await page.mouse.move(600, 400); await page.mouse.down(); await page.mouse.move(650, 420); await page.mouse.move(700, 440);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.mouse.up(); await sleep(50);
  ev = (await s.take()).filter((e) => e.n !== 'hover');
  ok('window blur mid-drag -> toolCancel, and the later mouseup is not a release', ev.at(-1)?.n === 'toolCancel' && ev.at(-1).reason === 'blur' && !ev.some((e) => e.n === 'toolUp'), summary(ev));

  // HUD buttons
  await page.evaluate(() => window.__lab.setClaim('hand'));
  before = await s.state();
  await page.click('button[title="Rotate right"]'); await s.settle();
  after = await s.state();
  ok('rotate button turns 30 degrees', Math.abs((after.yaw - before.yaw) * 180 / Math.PI - 30) < 0.01, ((after.yaw - before.yaw) * 180 / Math.PI).toFixed(2));
  ok('HUD clicks never reach the arbiter', (await s.take()).filter((e) => e.n !== 'hover').length === 0);
  ok('no page errors (desktop)', s.logs.errors.length === 0, s.logs.errors.join(' | '));
  allErrors.push(...s.logs.errors);
  await s.context.close();
}

// =============================================================================================== phone
console.log('\nPhone 400x700: touch');
{
  const s = await open({ width: 400, height: 700 }, true, '?lite=1');
  const { page } = s;
  const cdp = await s.context.newCDPSession(page);
  const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, id]) => ({ x, y, id, radiusX: 10, radiusY: 10, force: 1 })) });
  // Software WebGL acknowledges input far too slowly for flick timing to mean anything, so the draw is skipped
  // while gestures are driven (the arbiter and the rig keep running on requestAnimationFrame).
  await page.evaluate(() => window.__lab.setRendering(false));
  // Emulated touch is acknowledged at about 20 Hz here, so awaiting every move spaces them 50 ms apart and every
  // lift looks parked. A swipe is therefore sent on the wall clock (16 ms apart, input timestamps are taken when
  // the browser receives the command) and only awaited at the end.
  const swipe = async (x0, y0, x1, y1, steps = 10) => {
    const sent = [T('touchStart', [[x0, y0, 1]])];
    for (let i = 1; i <= steps; i++) { await sleep(16); sent.push(T('touchMove', [[x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, 1]])); }
    await sleep(8); sent.push(T('touchEnd', []));
    await Promise.all(sent);
  };
  await s.take();
  let ev, before, after;

  // one finger on the floor: orbit, with inertia after a flick
  before = await s.state();
  await swipe(120, 520, 260, 520); await s.settle();
  ev = await s.take(); after = await s.state();
  const turned = (after.yaw - before.yaw) * 180 / Math.PI;
  ok('one-finger drag on the floor (hand) orbits; no pointercancel thanks to touch-action none', ev.some((e) => e.n === 'camOrbit') && ev.at(-1).n === 'camOrbitEnd' && !ev.some((e) => e.n.startsWith('tool')), summary(ev));
  ok('a flicked orbit coasts (more than the 36 degrees dragged, at most 40 more)', ev.at(-1).vx > 300 && turned < -39 && turned > -78, turned.toFixed(1) + ' deg, release v ' + Math.round(ev.at(-1).vx));
  await page.evaluate(() => window.__lab.rig.home()); await s.settle(); await s.take();

  // tap, double tap
  await T('touchStart', [[200, 560, 1]]); await sleep(50); await T('touchEnd', []); await sleep(400);
  ev = await s.take();
  ok('tap on the floor -> tap (claim none)', ev.length === 1 && ev[0].n === 'tap' && ev[0].claim === 'none' && ev[0].pointerType === 'touch', summary(ev));

  // rub a capsule: tool gesture, never the camera
  const cat = await page.evaluate(() => window.__lab.project({ x: 0.15, y: 0.13, z: 0.35 }));
  before = await s.state();
  await T('touchStart', [[cat.x, cat.y, 1]]);
  for (let i = 1; i <= 24; i++) { await T('touchMove', [[cat.x + Math.sin(i / 2.5) * 40, cat.y + i, 1]]); await sleep(16); }
  await T('touchEnd', []); await sleep(80);
  ev = await s.take(); after = await s.state();
  ok('rubbing a capsule -> toolDown, toolMove..., toolUp; the camera does not move', ev[0]?.n === 'toolDown' && ev[0].hit === 'cat0' && ev.at(-1).n === 'toolUp' && !ev.some((e) => e.n.startsWith('cam')) && after.yaw === before.yaw, summary(ev));

  // long press on a capsule
  await T('touchStart', [[cat.x, cat.y, 1]]); await sleep(600); await T('touchEnd', []); await sleep(60);
  ev = await s.take();
  ok('holding still for 450 ms -> longPress, then longPressEnd on lift (no tap)', ev.map((e) => e.n).join() === 'longPress,longPressEnd', summary(ev));

  // two fingers in parallel: orbit only
  before = await s.state();
  await T('touchStart', [[150, 400, 1]]); await sleep(30); await T('touchStart', [[150, 400, 1], [250, 400, 2]]);
  for (let i = 1; i <= 12; i++) { await T('touchMove', [[150 + i * 9, 400, 1], [250 + i * 9, 400, 2]]); await sleep(16); }
  await sleep(80); await T('touchEnd', []); await s.settle();
  ev = await s.take(); after = await s.state();
  ok('parallel two-finger drag -> orbit only, zero zoom events', ev.some((e) => e.n === 'camOrbit') && !ev.some((e) => e.n === 'camZoom') && !ev.some((e) => e.n.startsWith('tool') || e.n === 'tap'), summary(ev));
  ok('and the zoom did not move at all', after.z === before.z && Math.abs(after.yaw - before.yaw) > 0.3, `z ${before.z} -> ${after.z}`);
  await page.evaluate(() => window.__lab.rig.home()); await s.settle(); await s.take();

  // pinch out: zoom only, about the centroid; the leftover finger is dead
  const c = { x: 200, y: 430 };
  const P = await page.evaluate(([x, y]) => window.__lab.floorPoint(x, y), [c.x, c.y]);
  before = await s.state();
  await T('touchStart', [[170, 430, 1]]); await sleep(20); await T('touchStart', [[170, 430, 1], [230, 430, 2]]);
  for (let i = 1; i <= 12; i++) { await T('touchMove', [[170 - i * 4, 430, 1], [230 + i * 4, 430, 2]]); await sleep(16); }
  await sleep(250);
  const held = await page.evaluate((P) => window.__lab.project(P), P);
  await T('touchEnd', [[122, 430, 1]]); await sleep(30);
  for (let i = 1; i <= 5; i++) { await T('touchMove', [[122 + i * 15, 430 - i * 15, 1]]); await sleep(16); }
  await T('touchEnd', []); await s.settle();
  ev = await s.take(); after = await s.state();
  const total = ev.filter((e) => e.n === 'camZoom').reduce((a, e) => a * e.ratio, 1);
  ok('pinch out -> zoom only, cumulative ratio about 156/62', ev.some((e) => e.n === 'camZoom') && !ev.some((e) => e.n === 'camOrbit') && total > 2.2 && total < 2.7, summary(ev) + ', total ratio ' + total.toFixed(2));
  ok('zoom follows ln(ratio) / ln(dRoom / dClose)', Math.abs(after.z - before.z - Math.log(total) / Math.log(after.stops.room.dist / after.stops.close.dist)) < 0.01 || after.z === 1, `z ${before.z.toFixed(3)} -> ${after.z.toFixed(3)}`);
  ok('the floor spot under the pinch centroid stayed put', Math.hypot(held.x - c.x, held.y - c.y) < 3, `at ${held.x.toFixed(1)},${held.y.toFixed(1)} vs ${c.x},${c.y}`);
  ok('the leftover finger after a pinch produced nothing', !ev.some((e) => e.n.startsWith('tool') || e.n === 'tap' || e.n === 'camOrbit'));
  await page.evaluate(() => window.__lab.setRendering(true)); await sleep(200);
  await page.screenshot({ path: path.join(outDir, 'phone-400x700-after-pinch.png') });
  await page.evaluate(() => window.__lab.setRendering(false));
  await page.evaluate(() => window.__lab.rig.home()); await s.settle(); await s.take();

  // laser (immediate): on at pointerdown; a second finger cancels it, never releases it
  await page.evaluate(() => window.__lab.setClaim('immediate'));
  await T('touchStart', [[200, 300, 1]]); await sleep(16);
  for (let i = 1; i <= 5; i++) { await T('touchMove', [[200 + i * 10, 300, 1]]); await sleep(16); }
  await T('touchStart', [[250, 300, 1], [300, 500, 2]]); await sleep(30);
  await T('touchEnd', []); await sleep(80);
  ev = await s.take();
  ok('laser: toolDown at once; second finger -> toolCancel, never toolUp', ev[0]?.n === 'toolDown' && ev.some((e) => e.n === 'toolCancel' && e.reason === 'second-finger') && !ev.some((e) => e.n === 'toolUp'), summary(ev));

  // throw (press): drag that wanders over the HUD keeps flowing and ends in a flick
  await page.evaluate(() => window.__lab.setClaim('press'));
  await swipe(200, 420, 200, 640); await sleep(120);
  ev = await s.take();
  ok('throw: a drag that wanders over the HUD strip ends in toolUp with a flick velocity', ev.at(-1)?.n === 'toolUp' && ev.at(-1).vy > 300 && Math.abs(ev.at(-1).vx) < 100, summary(ev) + ', v ' + Math.round(ev.at(-1)?.vx) + ',' + Math.round(ev.at(-1)?.vy) + ', last y ' + Math.round(ev.at(-1)?.y));
  await T('touchStart', [[200, 420, 1]]);
  for (let i = 1; i <= 10; i++) { await T('touchMove', [[200, 420 - i * 12, 1]]); await sleep(16); }
  await sleep(150); await T('touchEnd', []); await sleep(80);
  ev = await s.take();
  ok('throw: parked before lifting -> toolUp with zero velocity (a drop)', ev.at(-1)?.n === 'toolUp' && ev.at(-1).vx === 0 && ev.at(-1).vy === 0, 'v ' + ev.at(-1)?.vx + ',' + ev.at(-1)?.vy);
  await T('touchStart', [[200, 420, 1]]);
  for (let i = 1; i <= 6; i++) { await T('touchMove', [[200 + i * 20, 420, 1]]); await sleep(16); }
  await T('touchCancel', []); await sleep(80);
  ev = await s.take();
  ok('throw: pointercancel mid-drag -> toolCancel, never toolUp', ev.at(-1)?.n === 'toolCancel' && !ev.some((e) => e.n === 'toolUp'), summary(ev));
  await T('touchStart', [[200, 420, 1]]);
  for (let i = 1; i <= 6; i++) { await T('touchMove', [[200 + i * 20, 420, 1]]); await sleep(16); }
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden; });
  await T('touchEnd', []); await sleep(80);
  ev = await s.take();
  ok('throw: tab hidden mid-drag -> toolCancel, and the lift afterwards throws nothing', ev.some((e) => e.n === 'toolCancel' && e.reason === 'hidden') && !ev.some((e) => e.n === 'toolUp'), summary(ev));

  // treats (taps): hold goes to the tool, a drag orbits
  await page.evaluate(() => window.__lab.setClaim('taps'));
  await T('touchStart', [[200, 420, 1]]);
  for (let i = 1; i <= 8; i++) { await T('touchMove', [[200 + i * 12, 420, 1]]); await sleep(16); }
  await T('touchEnd', []); await s.settle();
  ev = await s.take();
  ok('treats: a one-finger drag orbits', ev.some((e) => e.n === 'camOrbit') && !ev.some((e) => e.n.startsWith('tool')), summary(ev));
  ok('the page never scrolled or zoomed', await page.evaluate(() => scrollX === 0 && scrollY === 0 && (window.visualViewport ? visualViewport.scale === 1 : true)));
  ok('no page errors (phone)', s.logs.errors.length === 0, s.logs.errors.join(' | '));
  allErrors.push(...s.logs.errors);
  await s.context.close();
}

// =============================================================================================== other sizes
{
  const s = await open({ width: 400, height: 700 }, true, '?reduced=1');
  const z0 = (await s.state()).z;
  await s.page.evaluate(() => window.__lab.rig.goToStop('close'));
  const z1 = (await s.state()).z;
  ok('reduced motion: goToStop is a cut', z0 !== 1 && z1 === 1);
  await s.context.close();
}

await browser.close();
await server.close();
console.log(`\nscreenshots in ${outDir}`);
console.log(fails ? `${fails} FAILED` : 'all browser checks passed');
process.exit(fails || allErrors.length ? 1 : 0);
