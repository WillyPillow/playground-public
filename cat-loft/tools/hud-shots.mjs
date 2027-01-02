#!/usr/bin/env node
// Screenshots every HUD lab state at every target size in both modes into shots/hud/, and runs layout
// checks in the page. Exit code 1 when any check fails or the page logs an error.
//   node tools/hud-shots.mjs [--state play,busy] [--size 400x700] [--mode day] [--no-shots] [--no-behaviour]
// It then drives the lab like a player (click, touch, keyboard) and checks the HUD's behaviour.
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { startServer, projectRoot } from './serve.mjs';
import { launchBrowser, newPage, waitReady, sleep } from './lib/browser.mjs';

const argv = process.argv.slice(2);
const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
const STATES = (arg('--state') || 'title,play,newtool,card,journal,settings,toasts,busy').split(',');
const SIZES = (arg('--size') || '360x640,400x700,700x360,1024x700,1280x800,568x320,820x1180').split(',').map((s) => s.split('x').map(Number));
const MODES = (arg('--mode') || 'day,evening').split(',');
const noShots = argv.includes('--no-shots');
const outDir = path.join(projectRoot, 'shots', 'hud');

/** Runs inside the page. Returns a list of human-readable failures. */
function checks() {
  const fails = [];
  const W = window.innerWidth;
  const H = window.innerHeight;
  const root = document.querySelector('.hud');
  const name = (n) => n.id ? `#${n.id}` : `${n.tagName.toLowerCase()}.${String(n.className.baseVal ?? n.className).split(' ').join('.')}`;
  const visible = (n) => {
    if (n.closest('[hidden]') || n.closest('[inert]')) return false;
    const r = n.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const cs = getComputedStyle(n);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const clipOf = (n) => n.closest('.hud-sheet-body');
  const inClip = (n) => {
    const c = clipOf(n);
    if (!c) return true;
    const a = n.getBoundingClientRect();
    const b = c.getBoundingClientRect();
    return a.bottom > b.top + 1 && a.top < b.bottom - 1;
  };

  // 1. No horizontal scroll.
  if (document.documentElement.scrollWidth > W || document.body.scrollWidth > W) fails.push(`horizontal scroll: ${document.documentElement.scrollWidth} > ${W}`);
  if (document.documentElement.scrollHeight > H) fails.push(`vertical scroll: ${document.documentElement.scrollHeight} > ${H}`);

  // 2. Nothing leaves the viewport (content inside a scrolling sheet is checked against the sheet instead).
  for (const n of root.querySelectorAll('*')) {
    if (n.closest('svg') && n.tagName !== 'svg') continue;
    if (n.classList.contains('hud-sr') || !visible(n)) continue;
    const r = n.getBoundingClientRect();
    if (clipOf(n) && n !== clipOf(n)) {
      const c = clipOf(n).getBoundingClientRect();
      if (r.left < c.left - 1 || r.right > c.right + 1) fails.push(`${name(n)} sticks out of its sheet sideways`);
      continue;
    }
    if (r.left < -0.5 || r.top < -0.5 || r.right > W + 0.5 || r.bottom > H + 0.5) {
      fails.push(`${name(n)} leaves the viewport: ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
  }

  // 3. Controls: at least 44 x 44, never overlapping, at least 16 px from the sides.
  const controls = [...root.querySelectorAll('button, input, select, a[href]')].filter((n) => visible(n) && inClip(n));
  for (const n of controls) {
    const r = n.getBoundingClientRect();
    if (r.width < 43.5 || r.height < 43.5) fails.push(`${name(n)} is ${Math.round(r.width)}x${Math.round(r.height)}, under 44 px`);
    if (!n.closest('.hud-sheet') && (r.left < 15.5 || r.right > W - 15.5)) fails.push(`${name(n)} is closer than 16 px to a side`);
  }
  for (let i = 0; i < controls.length; i++) {
    for (let j = i + 1; j < controls.length; j++) {
      const a = controls[i];
      const b = controls[j];
      if (a.contains(b) || b.contains(a)) continue;
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      const ox = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
      const oy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (ox > 0.5 && oy > 0.5) fails.push(`${name(a)} overlaps ${name(b)} by ${Math.round(ox)}x${Math.round(oy)}`);
    }
  }
  // Stickers that are not controls must not sit on top of controls either (strip, hint, toast, card, bubbles).
  const stickers = [...root.querySelectorAll('.hud-ctx, .hud-hint, .hud-keys, .hud-card, .hud-toast, .hud-tagline, .hud-dock, .hud-wordmark')].filter(visible);
  for (const s of stickers) {
    const rs = s.getBoundingClientRect();
    for (const c of [...controls, ...stickers]) {
      if (c === s || s.contains(c) || c.contains(s) || c.closest('.hud-sheet') || c.classList.contains('hud-edge')) continue;
      const rc = c.getBoundingClientRect();
      const ox = Math.min(rs.right, rc.right) - Math.max(rs.left, rc.left);
      const oy = Math.min(rs.bottom, rc.bottom) - Math.max(rs.top, rc.top);
      if (ox > 0.5 && oy > 0.5) fails.push(`${name(s)} overlaps ${name(c)} by ${Math.round(ox)}x${Math.round(oy)}`);
    }
  }

  // 4. Text is not clipped: no overflowing box, and every run of text stays inside its sticker.
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (!t.nodeValue.trim()) continue;
    const n = t.parentElement;
    if (seen.has(n) || !visible(n) || n.closest('.hud-sr') || !inClip(n)) continue;
    seen.add(n);
    if (n.hasAttribute('data-truncate')) continue;
    const cs = getComputedStyle(n);
    if (cs.overflow !== 'visible' && (n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1)) fails.push(`${name(n)} clips its text "${t.nodeValue.trim().slice(0, 30)}"`);
    const range = document.createRange();
    range.selectNodeContents(n);
    const tr = range.getBoundingClientRect();
    const box = n.closest('.hud-badge, .hud-tool-count, .hud-tool-key, .hud-cat-lvl, .hud-sticker, .hud-sheet, .hud-tile, .hud-play, .hud-seg button');
    if (box && tr.width && !clipOf(n)) {
      const br = box.getBoundingClientRect();
      if (tr.left < br.left - 1 || tr.right > br.right + 1 || tr.top < br.top - 1 || tr.bottom > br.bottom + 1) fails.push(`${name(n)} text "${t.nodeValue.trim().slice(0, 30)}" spills out of ${name(box)}`);
    }
    if (tr.width && (tr.left < 0 || tr.right > W) && !clipOf(n)) fails.push(`${name(n)} text runs off the screen`);
  }
  return fails;
}

/** Drives the lab like a player and checks what the HUD does. Returns a list of failures. */
async function behaviour(browser, baseUrl) {
  const fails = [];
  const ok = (cond, what) => { if (!cond) fails.push(`behaviour: ${what}`); };
  const open = async (state, opts = {}) => {
    const made = await newPage(browser, { viewport: opts.viewport ?? { width: 1280, height: 800 }, mobile: !!opts.mobile });
    await made.page.goto(`${baseUrl}/dev/hud-lab.html?state=${state}`, { waitUntil: 'load' });
    await waitReady(made.page, 'window.__ready === true', 20000);
    return made;
  };
  const acts = (page) => page.evaluate(() => window.__actions.map((a) => a.join(':')));
  const pressed = (page, id) => page.evaluate((i) => document.getElementById(i).getAttribute('aria-pressed'), id);
  const frame = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

  // Title: one click anywhere starts, on release and not on press.
  {
    const { page, context, logs } = await open('title');
    ok(await page.evaluate(() => window.__hud.isOpen === true), 'isOpen is true on the title screen');
    ok(await page.evaluate(() => document.getElementById('hud-tool-hand').offsetParent === null), 'the dock is hidden on the title screen');
    await page.keyboard.press('m');
    ok((await acts(page)).includes('setMuted:true'), 'M mutes before entering');
    await page.mouse.move(200, 500);
    await page.mouse.down();
    ok(!(await acts(page)).includes('start'), 'pointer down alone does not start');
    await page.mouse.up();
    await frame(page);
    ok((await acts(page)).includes('start'), 'a click on the title starts');
    ok(await page.evaluate(() => window.__hud.isOpen === false), 'isOpen is false once started');
    ok(await page.evaluate(() => document.getElementById('hud-tool-hand').offsetParent !== null), 'the dock shows after starting');
    const insets = await page.evaluate(() => window.__hud.getInsets());
    ok(insets.top > 40 && insets.top < 110 && insets.bottom > 60 && insets.bottom < 190, `insets look sane: ${JSON.stringify(insets)}`);
    ok(!logs.errors.length, `no page errors on the title (${logs.errors[0]})`);
    await context.close();
  }
  // Title by keyboard and by touch.
  {
    const { page, context } = await open('title');
    await page.keyboard.press('Enter');
    ok((await acts(page)).includes('start'), 'Enter starts');
    await context.close();
    const t = await open('title', { viewport: { width: 400, height: 700 }, mobile: true });
    await t.page.touchscreen.tap(200, 300);
    await frame(t.page);
    ok((await acts(t.page)).includes('start'), 'a tap on the title starts');
    await t.page.touchscreen.tap(...(await t.page.evaluate(() => { const r = document.getElementById('hud-tool-laser').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })));
    await frame(t.page);
    ok((await pressed(t.page, 'hud-tool-laser')) === 'true', 'a tap selects a tool');
    ok(await t.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal scroll after play starts on a phone');
    await t.context.close();
  }
  // Tools, throwables, camera, call, cats.
  {
    const { page, context, logs } = await open('card');
    await page.click('#hud-tool-laser');
    ok((await pressed(page, 'hud-tool-laser')) === 'true', 'click selects the laser at once');
    ok((await acts(page)).includes('selectTool:laser'), 'selectTool(laser) was called');
    await page.keyboard.press('4');
    await frame(page);
    ok((await pressed(page, 'hud-tool-throw')) === 'true' && (await pressed(page, 'hud-tool-laser')) === 'false', 'key 4 selects Throw');
    await page.keyboard.press('4');
    await frame(page);
    ok((await acts(page)).includes('cycleThrowable'), 'key 4 again cycles the toy');
    ok((await page.evaluate(() => document.getElementById('hud-tool-throw').getAttribute('aria-label'))).includes('Yarn'), 'the Throw tool names the loaded toy');
    await page.click('#hud-tool-throw');
    await frame(page);
    ok(await page.evaluate(() => window.__state.throwable === 'mouse'), 'clicking the selected Throw tool cycles to the mouse');
    for (const k of ['q', 'e', 'ArrowLeft', 'ArrowRight', '+', '-', 'h', ' ']) await page.keyboard.press(k);
    const a = await acts(page);
    ok(a.filter((x) => x === 'cameraRotate:-1').length === 2 && a.filter((x) => x === 'cameraRotate:1').length === 2, 'Q, E and the arrows rotate');
    ok(a.includes('cameraZoom:1') && a.includes('cameraZoom:-1') && a.includes('cameraHome') && a.includes('call'), 'plus, minus, H and Space work');
    for (const id of ['hud-cam-left', 'hud-cam-right', 'hud-cam-in', 'hud-cam-out', 'hud-cam-home', 'hud-call-btn']) await page.click('#' + id);
    const b = await acts(page);
    ok(b.filter((x) => x === 'cameraRotate:-1').length === 3 && b.filter((x) => x === 'cameraZoom:1').length === 2 && b.filter((x) => x === 'call').length === 2, 'camera and call buttons call their actions once per click');
    ok(await page.evaluate(() => !document.querySelector('.hud-card').hidden), 'the cat card is open in the card fixture');
    await page.keyboard.press('Escape');
    ok(await page.evaluate(() => document.querySelector('.hud-card').hidden), 'Esc closes the cat card');
    await page.click('#hud-cat-pixel');
    await frame(page);
    ok((await acts(page)).includes('focusCat:pixel') && (await pressed(page, 'hud-cat-pixel')) === 'true', 'a chip focuses its cat');
    ok(await page.evaluate(() => document.querySelector('.hud-card-name').textContent === 'Pixel'), 'and opens its card');
    await page.click('#hud-mode-btn');
    await frame(page);
    ok(await page.evaluate(() => document.getElementById('app').getAttribute('data-mode') === 'evening'), 'the day / evening switch sets data-mode on #app');
    // An unchanged state must not touch the DOM.
    const idle = await page.evaluate(() => {
      window.__freeze(true);
      const root = document.querySelector('.hud');
      window.__hud.update(window.__state);
      let n = 0;
      const mo = new MutationObserver((list) => { n += list.length; });
      mo.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
      const t0 = performance.now();
      for (let i = 0; i < 2000; i++) window.__hud.update(window.__state);
      const ms = (performance.now() - t0) / 2000;
      n += mo.takeRecords().length;
      mo.disconnect();
      window.__freeze(false);
      return { n, ms };
    });
    ok(idle.n === 0, `update() with an unchanged state made ${idle.n} DOM mutations`);
    ok(idle.ms < 0.2, `update() with an unchanged state costs ${idle.ms.toFixed(4)} ms`);
    console.log(`[hud-shots] idle update: ${idle.ms.toFixed(4)} ms, ${idle.n} mutations`);
    ok(!logs.errors.length, `no page errors while playing (${logs.errors[0]})`);
    await context.close();
  }
  // Locked slots, edge chips.
  {
    const { page, context } = await open('play');
    await page.click('#hud-tool-wand');
    ok((await pressed(page, 'hud-tool-wand')) === 'false' && (await acts(page)).includes('lockedTap:wand') && !(await acts(page)).includes('selectTool:wand'), 'a locked slot does not select');
    ok(await page.evaluate(() => document.querySelector('.hud-hint').textContent.includes('Keep playing')), 'a locked slot explains itself');
    await context.close();
    const busy = await open('busy');
    await busy.page.click('[data-edge="bean"]');
    ok((await acts(busy.page)).includes('focusCat:bean'), 'an edge chip focuses the off-screen cat');
    ok(await busy.page.evaluate(() => document.querySelectorAll('.hud-bubble:not([hidden])').length === 2), 'two wants bubbles show');
    await busy.context.close();
  }
  // Journal and settings: open, trap focus, close with Esc, reset in two steps.
  {
    const { page, context, logs } = await open('play');
    await page.focus('#hud-journal-btn');
    await page.keyboard.press('j');
    ok(await page.evaluate(() => window.__hud.isOpen && !document.querySelector('.hud-journal-sheet').hidden), 'J opens the journal');
    await page.keyboard.press('2');
    ok(!(await acts(page)).includes('selectTool:laser'), 'tool keys are ignored while a sheet is open');
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('Tab');
      ok(await page.evaluate(() => document.querySelector('.hud-journal-sheet').contains(document.activeElement)), `Tab ${i + 1} keeps focus inside the journal`);
    }
    await page.keyboard.press('Escape');
    ok(await page.evaluate(() => !window.__hud.isOpen && document.querySelector('.hud-journal-sheet').hidden), 'Esc closes the journal');
    ok(await page.evaluate(() => document.activeElement && document.activeElement.id === 'hud-journal-btn'), 'focus returns to the journal button');
    await page.click('#hud-menu-btn');
    ok((await acts(page)).includes('pause:true') && await page.evaluate(() => window.__hud.isOpen), 'the menu opens settings and pauses');
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      ok(await page.evaluate(() => document.querySelector('.hud-settings-sheet').contains(document.activeElement)), `Tab ${i + 1} keeps focus inside settings`);
    }
    await page.focus('#hud-volume');
    await page.keyboard.press('ArrowLeft');
    const a = await acts(page);
    ok(a.some((x) => x.startsWith('setVolume:')) && !a.some((x) => x.startsWith('cameraRotate')), 'arrows on the volume slider change the volume, not the camera');
    await page.keyboard.press('m');
    ok(!(await acts(page)).includes('setMuted:true'), 'M is ignored while a form control has focus');
    await page.click('label[for="hud-music"]');
    await page.click('#hud-quality-low');
    await page.click('#hud-mode-auto');
    await page.click('.hud-switch:has(#hud-motion)');
    const c = await acts(page);
    ok(c.includes('setMusic:false') && c.includes('setQuality:low') && c.includes('setMode:auto') && c.includes('setReducedMotion:true'), `settings controls call their actions (${c.slice(-5).join(' ')})`);
    await page.click('#hud-reset');
    ok(!(await acts(page)).includes('resetProgress') && await page.evaluate(() => document.getElementById('hud-reset').classList.contains('is-armed')), 'the first press only arms the reset');
    await sleep(4300);
    ok(await page.evaluate(() => !document.getElementById('hud-reset').classList.contains('is-armed')), 'the reset disarms after 4 s');
    await page.click('#hud-reset');
    await page.click('#hud-reset');
    ok((await acts(page)).filter((x) => x === 'resetProgress').length === 1, 'the second press resets, once');
    await page.mouse.click(200, 300);
    ok((await acts(page)).includes('pause:false') && await page.evaluate(() => !window.__hud.isOpen), 'a click on the scrim closes settings and resumes');
    ok(!logs.errors.length, `no page errors in the sheets (${logs.errors[0]})`);
    await context.close();
  }
  // Toasts: one at a time, 2.6 s each, a gap between, more than three collapse.
  {
    const { page, context } = await open('play');
    const shown = () => page.evaluate(() => { const t = document.querySelector('.hud-toast'); return t.hidden ? null : t.querySelector('.hud-toast-title').textContent; });
    await page.evaluate(() => { window.__bus.emit('toast', { text: 'One', kind: 'tip' }); window.__bus.emit('moment', { id: 'first-purr', title: 'Two' }); });
    ok((await shown()) === 'One', 'the first toast shows at once');
    ok(await page.evaluate(() => document.querySelector('[aria-live]').textContent === 'One'), 'and is announced in the live region');
    await sleep(3000);
    ok((await shown()) === null, 'it leaves after 2.6 s and a gap follows');
    await sleep(1200);
    ok((await shown()) === 'Two', 'the second toast follows');
    await page.evaluate(() => { for (let i = 0; i < 5; i++) window.__bus.emit('moment', { id: 'm' + i, title: 'Moment ' + i }); });
    await sleep(4200);
    ok((await shown()) === '+5 moments', `five waiting toasts collapse into one (${await shown()})`);
    await page.click('.hud-toast');
    ok(await page.evaluate(() => !document.querySelector('.hud-journal-sheet').hidden), 'a toast opens the journal');
    await context.close();
  }
  // No bus, no actions: everything is tolerated. dispose() removes the HUD.
  {
    const { page, context, logs } = await open('play');
    const res = await page.evaluate(async () => {
      const { createHud } = await import('../src/ui/hud.js');
      const mount = document.createElement('div');
      mount.style.cssText = 'position:fixed;inset:0';
      document.body.append(mount);
      const hud = createHud({ mount });
      hud.update({ ...window.__state, started: false });
      mount.querySelector('#hud-play').click();
      hud.update(window.__state);
      for (const b of mount.querySelectorAll('.hud-main button:not([hidden])')) b.click();
      hud.update(window.__state);
      const insets = hud.getInsets();
      hud.dispose();
      const gone = !mount.querySelector('.hud');
      mount.remove();
      return { gone, insets };
    });
    ok(res.gone, 'dispose() removes the HUD root');
    ok(!logs.errors.length, `a HUD without bus or actions logs no errors (${logs.errors[0]})`);
    await context.close();
  }
  return fails;
}

const server = await startServer({ root: projectRoot });
const browser = await launchBrowser();
await mkdir(outDir, { recursive: true });
let failures = 0;
let shots = 0;
try {
  for (const [w, h] of SIZES) {
    const touch = w < 800;
    const { page, context, logs } = await newPage(browser, { viewport: { width: w, height: h }, mobile: touch });
    for (const mode of MODES) {
      for (const state of STATES) {
        const tag = `${state}-${w}x${h}-${mode}`;
        logs.errors.length = 0;
        await page.goto(`${server.url}/dev/hud-lab.html?state=${state}&mode=${mode}`, { waitUntil: 'load' });
        await waitReady(page, 'window.__ready === true', 20000);
        await sleep(420);
        const fails = await page.evaluate(checks);
        for (const e of logs.errors) fails.push(`page error: ${e}`);
        if (fails.length) {
          failures += fails.length;
          console.log(`FAIL ${tag}`);
          for (const f of [...new Set(fails)]) console.log(`     ${f}`);
        }
        if (!noShots) {
          await page.screenshot({ path: path.join(outDir, `${tag}.png`) });
          shots++;
        }
      }
    }
    await context.close();
  }
  if (!argv.includes('--no-behaviour')) {
    const fails = await behaviour(browser, server.url);
    failures += fails.length;
    for (const f of fails) console.log(`FAIL ${f}`);
    console.log(`[hud-shots] behaviour: ${fails.length ? fails.length + ' failed' : 'all passed'}`);
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(`[hud-shots] ${shots} screenshots in ${path.relative(process.cwd(), outDir)}, ${failures} failed check(s)`);
process.exit(failures ? 1 : 0);
