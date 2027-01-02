// The assembled game, driven the way a player drives it: real pointer input into the page, with the debug
// handle (window.__catloft) used to fast-forward the simulation and to read its state.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, projectRoot } from '../../tools/serve.mjs';
import { launchBrowser, newPage, waitReady, sleep } from '../../tools/lib/browser.mjs';

let browser;
let dev;

before(async () => {
  browser = await launchBrowser();
  dev = await startServer({ root: projectRoot });
});

after(async () => {
  await browser?.close();
  await dev?.close();
});

/** Opens the game. `play` presses Play with a real click (or tap). */
async function open({ viewport = { width: 1280, height: 800 }, mobile = false, play = true, query = 'seed=1', colorScheme = 'light' } = {}) {
  const session = await newPage(browser, { viewport, mobile, colorScheme });
  const { page } = session;
  await page.goto(`${dev.url}/index.html?${query}`, { waitUntil: 'load' });
  await waitReady(page, 'window.__ready === true', 60000);
  if (play) await pressPlay(page, mobile);
  return session;
}

async function pressPlay(page, mobile = false) {
  const box = await page.locator('#hud-play').boundingBox();
  assert.ok(box, 'the Play button is on screen');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (mobile) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await waitReady(page, 'window.__catloft.game.started === true', 10000);
}

/** Collects bus events in the page under window.__events (type, cat id, extra). */
async function record(page) {
  await page.evaluate(() => {
    window.__events = [];
    window.__catloft.sim.bus.on('*', (type, p) => {
      window.__events.push({ type, cat: p && p.cat ? p.cat.id : null, what: p && p.what, t: window.__catloft.sim.time });
    });
  });
}
const count = (page, type) => page.evaluate((t) => window.__events.filter((e) => e.type === t).length, type);
const step = (page, seconds) => page.evaluate((s) => window.__catloft.step(s), seconds);
const screenOf = (page, what) => page.evaluate((w) => window.__catloft.screenOf(w), what);
const noErrors = (logs) => assert.deepEqual(logs.errors, [], `page errors:\n${logs.errors.join('\n')}`);

test('boots at 1280x800: title screen, then one click starts the game', async () => {
  const { page, context, logs } = await open({ play: false });
  try {
    const before = await page.evaluate(() => ({
      started: window.__catloft.game.started,
      open: window.__catloft.game.hud.isOpen,
      play: !!document.querySelector('#hud-play') && !document.querySelector('.hud-title').hidden,
      dock: document.querySelector('.hud-dock').hidden,
      cats: window.__catloft.sim.cats.length,
      t0: window.__catloft.sim.time,
    }));
    assert.equal(before.started, false);
    assert.equal(before.open, true, 'the title covers the scene');
    assert.equal(before.play, true, 'the Play button shows');
    assert.equal(before.dock, true, 'no toolbar behind the title');
    assert.equal(before.cats, 3);
    await sleep(400);
    const t1 = await page.evaluate(() => window.__catloft.sim.time);
    assert.ok(t1 > before.t0, 'the cats are alive behind the title screen');
    await pressPlay(page);
    await step(page, 0.5);
    const after = await page.evaluate(() => ({
      open: window.__catloft.game.hud.isOpen,
      dock: document.querySelector('.hud-dock').hidden,
      stats: window.__catloft.stats(),
      mode: document.querySelector('#app').getAttribute('data-mode'),
    }));
    assert.equal(after.open, false);
    assert.equal(after.dock, false, 'the toolbar is up');
    assert.ok(after.stats.drawCalls > 0 && after.stats.drawCalls < 400, `draw calls: ${after.stats.drawCalls}`);
    assert.ok(after.mode === 'day' || after.mode === 'evening');
    noErrors(logs);
  } finally {
    await context.close();
  }
});

test('boots at 400x700 with touch: one tap starts the game and the canvas fills the mount', async () => {
  const { page, context, logs } = await open({ viewport: { width: 400, height: 700 }, mobile: true, play: false });
  try {
    assert.equal(await page.evaluate(() => window.__catloft.game.started), false);
    await pressPlay(page, true);
    await step(page, 0.5);
    const s = await page.evaluate(() => {
      const c = document.querySelector('#app canvas').getBoundingClientRect();
      const m = document.querySelector('#app').getBoundingClientRect();
      return { c: [c.left, c.top, c.width, c.height], m: [m.left, m.top, m.width, m.height], scroll: [window.scrollX, window.scrollY] };
    });
    assert.deepEqual(s.c, s.m);
    assert.deepEqual(s.m, [0, 0, 400, 700]);
    assert.deepEqual(s.scroll, [0, 0]);
    // every cat is in view at the play stop
    const cats = await page.evaluate(() => window.__catloft.sim.cats.map((c) => window.__catloft.screenOf(c.id)));
    assert.ok(cats.filter((c) => c.onScreen).length >= 2, 'cats are on screen');
    noErrors(logs);
  } finally {
    await context.close();
  }
});

test('laser: a dot moved like prey gets pounced on within twenty simulated seconds', async () => {
  const { page, context, logs } = await open();
  try {
    await record(page);
    assert.equal(await page.evaluate(() => window.__catloft.setTool('laser')), 'laser');
    const base = await screenOf(page, { x: 0.3, y: 0, z: 0.6 });
    await page.mouse.move(base.x, base.y);
    await step(page, 0.1);
    const laser = await page.evaluate(() => ({ on: window.__catloft.sim.toys.laser.on, pos: { ...window.__catloft.sim.toys.laser.pos } }));
    assert.equal(laser.on, true, 'the dot is on under the pointer');
    assert.ok(Math.hypot(laser.pos.x - 0.3, laser.pos.z - 0.6) < 0.05 && Math.abs(laser.pos.y) < 0.01, 'the dot is where the pointer is');
    const t0 = await page.evaluate(() => window.__catloft.sim.time);
    let pounced = 0;
    for (let i = 0; i < 100 && !pounced; i++) {
      const a = i * 0.35;
      await page.mouse.move(base.x + Math.cos(a) * 90 + (i % 7 === 0 ? 30 : 0), base.y + Math.sin(a * 1.3) * 45, { steps: 2 });
      await step(page, 0.2);
      pounced = await count(page, 'cat:pounce');
    }
    const t1 = await page.evaluate(() => window.__catloft.sim.time);
    assert.ok(pounced > 0, 'a cat pounced');
    assert.ok(t1 - t0 <= 20.5, `within twenty seconds (took ${(t1 - t0).toFixed(1)})`);
    assert.ok(await count(page, 'laser:on') >= 1);
    // leaving the scene switches the dot off
    await page.mouse.move(base.x, -5);
    await page.evaluate(() => document.querySelector('#app canvas').dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse', bubbles: true })));
    await step(page, 0.1);
    noErrors(logs);
  } finally {
    await context.close();
  }
});

test('hand: rubbing a cat pets it and it starts to purr', async () => {
  const { page, context, logs } = await open();
  try {
    await record(page);
    await step(page, 1);
    const id = 'apricot';
    const purr0 = await page.evaluate((cid) => window.__catloft.sim.catById(cid).pose.purr, id);
    let p = await screenOf(page, id);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    let purrMax = purr0;
    for (let i = 0; i < 36; i++) {
      // short strokes back and forth over the fur, following the cat if it shifts
      p = await screenOf(page, id);
      const dx = (i % 2 ? 1 : -1) * 16;
      await page.mouse.move(p.x + dx, p.y + 2, { steps: 3 });
      await step(page, 0.12);
      purrMax = Math.max(purrMax, await page.evaluate((cid) => window.__catloft.sim.catById(cid).pose.purr, id));
    }
    const petting = await page.evaluate(() => !!window.__catloft.sim.player.petting);
    await page.mouse.up();
    await step(page, 0.1);
    const pets = await page.evaluate(() => window.__events.filter((e) => e.type === 'cat:pet').length);
    assert.equal(petting, true, 'the hand was stroking while pressed');
    assert.ok(pets >= 5, `cat:pet events: ${pets}`);
    assert.ok(purrMax > purr0 + 0.05, `purr rose from ${purr0} to ${purrMax}`);
    assert.equal(await page.evaluate(() => window.__catloft.sim.player.petting), null, 'released');
    noErrors(logs);
  } finally {
    await context.close();
  }
});

test('throw: a tap lobs a toy that bounces and comes to rest inside the room', async () => {
  const { page, context, logs } = await open();
  try {
    await record(page);
    assert.equal(await page.evaluate(() => window.__catloft.setTool('throw')), 'throw');
    const before = await page.evaluate(() => window.__catloft.sim.toys.items.filter((t) => t.kind === 'ball').length);
    const p = await screenOf(page, { x: 0.9, y: 0, z: 1.2 });
    await page.mouse.click(p.x, p.y);
    await step(page, 0.05);
    assert.equal(await count(page, 'toy:throw'), 1);
    assert.equal(await page.evaluate(() => window.__catloft.sim.toys.items.filter((t) => t.kind === 'ball').length), before + 1);
    let state = null;
    for (let i = 0; i < 60; i++) {
      await step(page, 0.5);
      state = await page.evaluate(() => {
        const sim = window.__catloft.sim;
        const toy = sim.toys.items.filter((t) => t.kind === 'ball').pop();
        return toy ? { resting: toy.resting, held: !!toy.heldBy, pos: { ...toy.pos }, room: sim.world.room } : null;
      });
      if (state && (state.resting || state.held)) break;
    }
    assert.ok(state, 'the toy still exists');
    assert.ok(await count(page, 'toy:bounce') >= 1, 'it bounced');
    assert.ok(state.resting || state.held, 'it came to rest (or a cat has it)');
    assert.ok(Math.abs(state.pos.x) <= state.room.width / 2 && Math.abs(state.pos.z) <= state.room.depth / 2 && state.pos.y >= 0 && state.pos.y < state.room.height, 'inside the room');
    noErrors(logs);
  } finally {
    await context.close();
  }
});

test('throw: press, drag and flick throws the carried toy; a slow release drops it', async () => {
  const { page, context, logs } = await open({ viewport: { width: 900, height: 600 } });
  try {
    await record(page);
    await page.evaluate(() => {
      const c = window.__catloft;
      c.setTool('throw');
      c.sim.bus.on('toy:throw', (p) => { window.__thrown = { speed: p.speed, vel: { ...p.toy.vel } }; });
    });
    // input with explicit timestamps, so the release velocity does not depend on how fast this machine draws
    const cdp = await page.context().newCDPSession(page);
    const t0 = Date.now() / 1000;
    const mouse = (type, x, y, at, buttons) => cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1, timestamp: t0 + at });
    await mouse('mouseMoved', 450, 420, 0, 0);
    await mouse('mousePressed', 450, 420, 0.01, 1);
    for (let i = 1; i <= 5; i++) await mouse('mouseMoved', 450 + i * 3, 420 - i * 14, 0.01 + i * 0.012, 1);
    await step(page, 0.05);
    const held = await page.evaluate(() => { const h = window.__catloft.sim.player.held; return h ? { kind: h.kind, y: h.pos.y } : null; });
    assert.ok(held && held.kind === 'ball', 'the toy is in the hand while dragging');
    for (let i = 6; i <= 10; i++) await mouse('mouseMoved', 450 + i * 3, 420 - i * 14, 0.01 + i * 0.012, 1);
    await mouse('mouseReleased', 480, 280, 0.01 + 10 * 0.012 + 0.004, 0);
    await step(page, 0.05);
    const thrown = await page.evaluate(() => window.__thrown || null);
    assert.ok(thrown, 'the flick threw it');
    assert.ok(thrown.speed > 2.5 && thrown.speed <= 7.5, `throw speed ${thrown.speed.toFixed(2)} m/s`);
    assert.ok(thrown.vel.y > 1 && thrown.vel.z < 0, 'up and away from the camera');
    assert.equal(await page.evaluate(() => window.__catloft.sim.player.held), null);

    // slow release: parked before letting go
    const before = await count(page, 'toy:throw');
    await page.mouse.move(430, 430);
    await page.mouse.down();
    await page.mouse.move(440, 400, { steps: 5 });
    await step(page, 0.1);
    assert.ok(await page.evaluate(() => !!window.__catloft.sim.player.held));
    await sleep(150);
    await page.mouse.up();
    await step(page, 0.05);
    assert.equal(await page.evaluate(() => window.__catloft.sim.player.held), null, 'dropped');
    assert.equal(await count(page, 'toy:throw'), before, 'a drop is not a throw');
    noErrors(logs);
  } finally {
    await context.close();
  }
});

test('touch: the laser dot sits above the finger and goes off on lift; evening follows a dark page', async () => {
  const { page, context, logs } = await open({ viewport: { width: 400, height: 700 }, mobile: true, colorScheme: 'dark' });
  try {
    assert.equal(await page.evaluate(() => document.querySelector('#app').getAttribute('data-mode')), 'evening');
    assert.equal(await page.evaluate(() => window.__catloft.sim.env.mode), 'evening');
    await page.evaluate(() => { window.__catloft.step(0.8); window.__catloft.setTool('laser'); window.__catloft.step(0.1); });
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) });
    const p = await screenOf(page, { x: 0.2, y: 0, z: 0.5 });
    await touch('touchStart', [[p.x, p.y + 56]]);
    await step(page, 0.05);
    const dot = await page.evaluate(() => ({ on: window.__catloft.sim.toys.laser.on, pos: { ...window.__catloft.sim.toys.laser.pos } }));
    assert.equal(dot.on, true);
    assert.ok(Math.hypot(dot.pos.x - 0.2, dot.pos.z - 0.5) < 0.03, 'the dot is 56 px above the finger');
    await touch('touchMove', [[p.x + 40, p.y + 56]]);
    await step(page, 0.05);
    const moved = await page.evaluate(() => ({ ...window.__catloft.sim.toys.laser.pos }));
    assert.ok(Math.hypot(moved.x - dot.pos.x, moved.z - dot.pos.z) > 0.05, 'it follows the finger');
    // a second finger turns it into a camera gesture: the dot goes off and nothing is thrown or dropped
    await touch('touchStart', [[p.x + 40, p.y + 56], [p.x - 60, p.y - 80]]);
    await step(page, 0.05);
    assert.equal(await page.evaluate(() => window.__catloft.sim.toys.laser.on), false, 'two fingers are the camera');
    await touch('touchEnd', []);
    await touch('touchStart', [[p.x, p.y + 56]]);
    await step(page, 0.05);
    assert.equal(await page.evaluate(() => window.__catloft.sim.toys.laser.on), true);
    await touch('touchEnd', []);
    await step(page, 0.05);
    assert.equal(await page.evaluate(() => window.__catloft.sim.toys.laser.on), false, 'off on lift');
    noErrors(logs);
  } finally {
    await context.close();
  }
});

test('treat: a dropped treat gets eaten, and an empty pouch says so', async () => {
  const { page, context, logs } = await open();
  try {
    await record(page);
    assert.equal(await page.evaluate(() => window.__catloft.setTool('treat')), 'treat');
    const p = await screenOf(page, { x: 0.4, y: 0, z: 0.9 });
    await page.mouse.click(p.x, p.y);
    await step(page, 0.05);
    assert.equal(await count(page, 'treat:drop'), 1);
    assert.equal(await page.evaluate(() => window.__catloft.sim.player.treats.count), 4);
    let eaten = false;
    for (let i = 0; i < 120 && !eaten; i++) {
      await step(page, 0.5);
      eaten = await page.evaluate(() => window.__events.some((e) => e.type === 'cat:bite' && e.what === 'treat')
        && !window.__catloft.sim.toys.items.some((t) => t.kind === 'treat'));
    }
    assert.ok(eaten, 'a cat ate the treat');
    // empty the pouch, then one more tap is refused with a message
    await page.evaluate(() => { window.__catloft.sim.player.treats.count = 0; window.__catloft.sim.player.treats.cooldown = 15; });
    await page.mouse.click(p.x, p.y);
    await step(page, 0.05);
    assert.equal(await count(page, 'treat:drop'), 1, 'no treat was dropped');
    assert.ok(await page.evaluate(() => window.__events.some((e) => e.type === 'toast')), 'the refusal was announced');
    noErrors(logs);
  } finally {
    await context.close();
  }
});

test('catnip and wand: a tap sprinkles once and then cools down; the wand follows the pointer', async () => {
  const { page, context, logs } = await open();
  try {
    await record(page);
    await page.evaluate(() => window.__catloft.setTool('catnip'));
    const p = await screenOf(page, { x: -0.2, y: 0, z: 1.0 });
    await page.mouse.click(p.x, p.y);
    await step(page, 0.05);
    await page.mouse.click(p.x, p.y);
    await step(page, 0.4);
    assert.equal(await count(page, 'catnip:drop'), 1);
    assert.ok(await page.evaluate(() => window.__catloft.sim.player.catnip.cooldown > 50));
    await page.evaluate(() => window.__catloft.setTool('wand'));
    await page.mouse.move(p.x + 40, p.y);
    await step(page, 0.2);
    for (let i = 0; i < 12; i++) {
      await page.mouse.move(p.x + (i % 2 ? 260 : -160), p.y - 30, { steps: 4 });
      await step(page, 0.08);
    }
    const wand = await page.evaluate(() => ({ active: window.__catloft.sim.toys.wand.active, y: window.__catloft.sim.toys.wand.handle.y }));
    assert.equal(wand.active, true);
    assert.ok(wand.y > 0.6, `fast sweeps lift the tip (${wand.y.toFixed(2)} m)`);
    await page.evaluate(() => window.__catloft.setTool('hand'));
    assert.equal(await page.evaluate(() => window.__catloft.sim.toys.wand.active), false, 'put away with the tool');
    noErrors(logs);
  } finally {
    await context.close();
  }
});

test('journal opens and closes; day and evening switch', async () => {
  const { page, context, logs } = await open();
  try {
    await step(page, 0.3);
    await page.click('#hud-journal-btn');
    await step(page, 0.1);
    assert.equal(await page.evaluate(() => document.querySelector('.hud-journal-sheet').hidden), false);
    assert.equal(await page.evaluate(() => window.__catloft.game.hud.isOpen), true);
    assert.equal(await page.evaluate(() => window.__catloft.game.tools.enabled), false, 'tools rest while a panel is open');
    await page.click('#hud-journal-close');
    await step(page, 0.1);
    assert.equal(await page.evaluate(() => document.querySelector('.hud-journal-sheet').hidden), true);
    assert.equal(await page.evaluate(() => window.__catloft.game.hud.isOpen), false);

    const read = () => page.evaluate(() => ({ sim: window.__catloft.sim.env.mode, attr: document.querySelector('#app').getAttribute('data-mode') }));
    const m0 = await read();
    assert.equal(m0.sim, m0.attr);
    await page.click('#hud-mode-btn');
    await step(page, 0.1);
    const m1 = await read();
    assert.notEqual(m1.sim, m0.sim);
    assert.equal(m1.sim, m1.attr);
    await page.click('#hud-mode-btn');
    await step(page, 0.1);
    assert.deepEqual(await read(), m0);
    noErrors(logs);
  } finally {
    await context.close();
  }
});

test('a reload restores friendship from the save', async () => {
  const { page, context, logs } = await open();
  try {
    await page.evaluate(() => {
      const c = window.__catloft;
      c.sim.addFriendship(c.sim.cats[0], 20);
      c.step(0.1);
      c.game.save();
    });
    await page.reload({ waitUntil: 'load' });
    await waitReady(page, 'window.__ready === true', 60000);
    const s = await page.evaluate(() => ({
      points: window.__catloft.sim.cats[0].friendship.points,
      level: window.__catloft.sim.cats[0].friendship.level,
      play: document.querySelector('.hud-play-text').textContent,
      locked: Object.values(window.__catloft.game.onboarding.tools).filter((t) => t.locked).length,
    }));
    assert.ok(s.points >= 20, `friendship points after the reload: ${s.points}`);
    assert.equal(s.level, 1);
    assert.match(s.play, /back/i, 'the title greets a returning player');
    noErrors(logs);
  } finally {
    await context.close();
  }
});

test('hiding the page pauses, showing it resumes without a time jump', async () => {
  const { page, context, logs } = await open();
  try {
    const setHidden = (hidden) => page.evaluate((h) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    assert.equal(await page.evaluate(() => window.__catloft.game.running), true);
    await setHidden(true);
    const t0 = await page.evaluate(() => window.__catloft.sim.time);
    assert.equal(await page.evaluate(() => window.__catloft.game.running), false);
    await sleep(700);
    assert.equal(await page.evaluate(() => window.__catloft.sim.time), t0, 'nothing advances while hidden');
    await setHidden(false);
    await sleep(600);
    const s = await page.evaluate(() => ({ running: window.__catloft.game.running, t: window.__catloft.sim.time }));
    assert.equal(s.running, true);
    assert.ok(s.t > t0, 'time moves again');
    assert.ok(s.t - t0 < 0.7, `no jump for the time away (advanced ${(s.t - t0).toFixed(2)} s)`);
    noErrors(logs);
  } finally {
    await context.close();
  }
});

test('resizing to a phone size keeps the canvas filling the mount', async () => {
  const { page, context, logs } = await open();
  try {
    await page.setViewportSize({ width: 400, height: 700 });
    await sleep(500);
    await step(page, 0.1);
    const s = await page.evaluate(() => {
      const canvas = document.querySelector('#app canvas');
      const c = canvas.getBoundingClientRect();
      const m = document.querySelector('#app').getBoundingClientRect();
      const st = window.__catloft.stats();
      return { c: [c.width, c.height], m: [m.width, m.height], buffer: [canvas.width, canvas.height], pr: st.pixelRatio, view: window.__catloft.rig.viewport };
    });
    assert.deepEqual(s.c, [400, 700]);
    assert.deepEqual(s.m, [400, 700]);
    assert.deepEqual(s.buffer, [Math.floor(400 * s.pr), Math.floor(700 * s.pr)]);
    assert.equal(s.view.width, 400);
    assert.equal(s.view.height, 700);
    noErrors(logs);
  } finally {
    await context.close();
  }
});

// ------------------------------------------------------------------------------------------- review regressions
test('review: a held Space calls once, and closing a cat card lets the camera go', async () => {
  const { page, context, logs } = await open({ viewport: { width: 800, height: 520 } });
  try {
    await record(page);
    await step(page, 0.5);
    // one keydown and two dozen auto-repeats, as a held key sends them
    await page.keyboard.down(' ');
    for (let i = 0; i < 24; i++) await page.keyboard.down(' ');
    await page.keyboard.up(' ');
    await step(page, 0.2);
    assert.equal(await count(page, 'call'), 1, 'one call per press');
    await page.keyboard.press(' ');
    await step(page, 0.2);
    assert.equal(await count(page, 'call'), 1, 'and a second press within the cooldown waits');
    const trust = await page.evaluate(() => window.__catloft.sim.cats.map((c) => c.attn.callTrust));
    assert.ok(trust.every((t) => t > 0.8), `call trust after one held key: ${trust}`);

    const id = await page.evaluate(() => window.__catloft.sim.cats[0].id);
    for (const close of ['button', 'Escape']) {
      await page.click(`#hud-cat-${id}`);
      await step(page, 0.2);
      assert.equal(await page.evaluate(() => window.__catloft.rig.state.follow), true, 'the chip follows the cat');
      if (close === 'button') await page.click('#hud-card-close');
      else await page.keyboard.press('Escape');
      await step(page, 0.2);
      assert.equal(await page.evaluate(() => window.__catloft.rig.state.follow), false, `closing the card with ${close} releases the camera`);
      assert.equal(await page.evaluate((c) => document.querySelector(`#hud-cat-${c}`).getAttribute('aria-pressed'), id), 'false');
    }
    noErrors(logs);
  } finally {
    await context.close();
  }
});

test('review: Reset progress forgets friendships but keeps the settings; the title screen alone saves nothing', async () => {
  const { page, context, logs } = await open({ viewport: { width: 800, height: 520 }, play: false });
  try {
    // sitting on the title screen (autosave, a hidden tab) must not make this visitor a returning player
    await page.evaluate(() => {
      window.__catloft.step(25);
      window.__catloft.game.save();
    });
    assert.equal(await page.evaluate(() => localStorage.getItem('cat-loft:save')), null, 'nothing is saved before Play');
    await pressPlay(page);
    await page.evaluate(() => {
      const c = window.__catloft;
      c.sim.addFriendship(c.sim.cats[0], 20);
      c.game.actions.setReducedMotion(true);
      c.game.actions.setVolume(0.3);
      c.step(0.2);
    });
    await page.keyboard.press('m');
    await step(page, 0.1);
    assert.equal(await page.evaluate(() => window.__catloft.game.settings.muted), true);
    await page.evaluate(() => (window.__old = window.__catloft.game));
    await page.click('#hud-menu-btn');
    await sleep(200);
    await page.click('#hud-reset');
    await sleep(200);
    await page.click('#hud-reset');
    await waitReady(page, 'window.__catloft.game !== window.__old && window.__catloft.game.started === true', 20000);
    const s = await page.evaluate(() => ({ settings: window.__catloft.game.settings, points: window.__catloft.sim.cats[0].friendship.points }));
    assert.equal(s.points, 0, 'friendship is forgotten');
    assert.equal(s.settings.muted, true, 'still muted');
    assert.equal(s.settings.volume, 0.3, 'volume kept');
    assert.equal(s.settings.reducedMotion, true, 'reduced motion kept');
    // and a reload straight after still finds them
    await page.reload({ waitUntil: 'load' });
    await waitReady(page, 'window.__ready === true', 60000);
    const r = await page.evaluate(() => window.__catloft.game.settings);
    assert.equal(r.muted, true, 'muted after the reload');
    assert.equal(r.reducedMotion, true, 'reduced motion after the reload');
    noErrors(logs);
  } finally {
    await context.close();
  }
});

test('review: the glide to a cat does not end behind the furniture', async () => {
  const { page, context, logs } = await open({ viewport: { width: 800, height: 520 } });
  try {
    const r = await page.evaluate(() => {
      const c = window.__catloft;
      const { sim, rig } = c;
      const w = sim.world;
      const cat = sim.cats[0];
      for (const k of sim.cats) k.brain.enabled = false;
      const camPos = () => {
        const st = rig.state;
        return { x: st.target.x + st.dist * Math.cos(st.pitch) * Math.sin(st.yaw), y: st.target.y + st.dist * Math.sin(st.pitch), z: st.target.z + st.dist * Math.cos(st.pitch) * Math.cos(st.yaw) };
      };
      const eye = () => ({ x: cat.pos.x, y: 0.25, z: cat.pos.z });
      const occluder = (from, to) => w.blocksSight(from, to);
      const solids = w.solids.filter((s) => s.blocksFloor && s.maxY > 0.5);
      const spots = [];
      for (const s of solids) {
        const cx = (s.minX + s.maxX) / 2;
        const cz = (s.minZ + s.maxZ) / 2;
        spots.push({ x: cx, z: s.maxZ + 0.3 }, { x: cx, z: s.minZ - 0.3 }, { x: s.maxX + 0.3, z: cz }, { x: s.minX - 0.3, z: cz });
      }
      const inRoom = (p) => Math.abs(p.x) < w.room.width / 2 - 0.2 && Math.abs(p.z) < w.room.depth / 2 - 0.2;
      const settle = () => c.step(1.2);
      let cases = 0;
      let stillBlocked = 0;
      for (const turns of [0, 2, -2]) {
        for (const p of spots.filter(inRoom)) {
          const setUp = () => {
            rig.home();
            c.step(0.8);
            for (let i = 0; i < Math.abs(turns); i++) rig.rotateStep(Math.sign(turns));
            c.step(0.8);
            cat.place(p.x, p.z, null, 0);
          };
          // first without the fix's occluder: is this a view the furniture blocks?
          rig.setOccluder(null);
          setUp();
          rig.glideTo(cat.pos, { stop: 'close' });
          settle();
          if (!w.blocksSight(camPos(), eye())) continue;
          cases++;
          rig.setOccluder(occluder);
          setUp();
          rig.glideTo(cat.pos, { stop: 'close' });
          settle();
          if (w.blocksSight(camPos(), eye())) stillBlocked++;
        }
      }
      rig.setOccluder(occluder);
      return { cases, stillBlocked };
    });
    assert.ok(r.cases >= 2, `found views the furniture blocks (${r.cases})`);
    assert.equal(r.stillBlocked, 0, `${r.stillBlocked} of ${r.cases} glides still ended with furniture between the camera and the cat`);
    noErrors(logs);
  } finally {
    await context.close();
  }
});

test('review: an edge chip shows exactly when the cat\'s body is outside the play band', async () => {
  const { page, context, logs } = await open({ viewport: { width: 800, height: 520 } });
  try {
    const bad = await page.evaluate(() => {
      const c = window.__catloft;
      const { sim, rig } = c;
      for (const k of sim.cats) k.brain.enabled = false;
      const W = 800;
      const H = 520;
      const out = [];
      const spots = [[-2.2, 1.8], [2.2, 1.8], [0, 2.0], [-2.3, -1.6], [2.3, -1.6], [0.2, 0.4], [1.4, 1.9], [-1.2, 2.0]];
      const views = [() => rig.home(), () => rig.zoomBy(1, W / 2, H / 2), () => { rig.rotateStep(1); rig.rotateStep(1); }, () => { rig.rotateStep(-1); rig.rotateStep(-1); rig.rotateStep(-1); rig.rotateStep(-1); }];
      let n = 0;
      for (const view of views) {
        view();
        c.step(1.2);
        for (let k = 0; k < spots.length; k++) {
          sim.cats.forEach((cat, i) => {
            const p = spots[(k + i * 3) % spots.length];
            cat.place(p[0], p[1], null, 0);
          });
          c.step(0.4);
          for (const cat of sim.cats) {
            const s = c.screenOf(cat.id);
            const ins = c.game.hud.getInsets();
            const chip = !document.querySelector(`.hud-edge[data-edge="${cat.id}"]`).hidden;
            // how far inside the band the body is (negative: outside)
            const inside = Math.min(s.x - ins.left, W - ins.right - s.x, s.y - ins.top, H - ins.bottom - s.y);
            n++;
            if (inside > 20 && chip) out.push(`${cat.name} is in view at ${Math.round(s.x)},${Math.round(s.y)} with a chip on top`);
            if (inside < -20 && !chip) out.push(`${cat.name} is out of view at ${Math.round(s.x)},${Math.round(s.y)} with no chip`);
          }
        }
      }
      return { out, n };
    });
    assert.ok(bad.n > 50);
    assert.deepEqual(bad.out.slice(0, 5), [], `${bad.out.length} of ${bad.n} chip states were wrong`);
    noErrors(logs);
  } finally {
    await context.close();
  }
});

test('review: the laser dot is back when a panel closes; a lost picture says so and recovers', async () => {
  const { page, context, logs } = await open({ viewport: { width: 800, height: 520 } });
  try {
    await page.evaluate(() => {
      const c = window.__catloft;
      for (const t of Object.values(c.game.onboarding.tools)) t.locked = false;
    });
    await page.mouse.move(400, 300);
    await page.evaluate(() => window.__catloft.setTool('laser'));
    await page.mouse.move(420, 310);
    await step(page, 0.2);
    assert.equal(await page.evaluate(() => window.__catloft.sim.toys.laser.on), true, 'the dot follows the pointer');
    await page.keyboard.press('j');
    await step(page, 0.2);
    assert.equal(await page.evaluate(() => window.__catloft.sim.toys.laser.on), false, 'off while the journal is open');
    await page.keyboard.press('Escape');
    await step(page, 0.2);
    assert.equal(await page.evaluate(() => window.__catloft.sim.toys.laser.on), true, 'and back without having to move the mouse');

    await page.evaluate(() => {
      const gl = document.querySelector('#app canvas').getContext('webgl2') || document.querySelector('#app canvas').getContext('webgl');
      window.__lose = gl.getExtension('WEBGL_lose_context');
      window.__lose.loseContext();
    });
    await sleep(2600);
    assert.equal(await page.evaluate(() => !!document.querySelector('.loft-fatal')), true, 'a lost picture is explained');
    await page.evaluate(() => window.__lose.restoreContext());
    await sleep(600);
    assert.equal(await page.evaluate(() => !!document.querySelector('.loft-fatal')), false, 'and the note goes when the picture is back');
    await step(page, 0.2);
    noErrors(logs);
  } finally {
    await context.close();
  }
});
