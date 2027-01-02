// The six tools against a real simulation and a fake view: what each gesture ends up asking the sim to do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../../src/sim/sim.js';
import { createTools } from '../../src/tools/index.js';
import { createArbiter } from '../../src/input/gestures.js';

const DT = 1 / 60;

/**
 * A flat "screen": 100 px per metre, x right = world +x, y down = world +z, origin at (400, 260).
 * Cats are 30 px discs around their root; `zoneOf` decides which zone a hit reports.
 */
function harness({ tool = 'hand', seed = 5 } = {}) {
  const sim = new Sim({ seed, save: { time: 0 } });
  for (const c of sim.cats) c.brain.enabled = false;
  sim.cats[0].place(0, 0, null, 0);
  sim.cats[1].place(-2, -1.5, null, 0);
  sim.cats[2].place(2, -1.5, null, 0);
  const toScreen = (p) => ({ x: 400 + p.x * 100, y: 260 + p.z * 100 });
  const toWorld = (x, y) => ({ x: (x - 400) / 100, y: 0, z: (y - 260) / 100 });
  const log = { refuse: [], focus: [], pulses: [], glides: [] };
  const state = { zone: 'back', reach: 15, ppm: 400, followed: null };
  const views = sim.cats.map((cat) => ({ cat }));
  const hitOn = (view, x, y) => {
    const s = toScreen(view.cat.pos);
    const d = Math.hypot(s.x - x, s.y - y);
    return d <= state.reach ? { zone: state.zone, point: { x: view.cat.pos.x, y: 0.25, z: view.cat.pos.z }, distance: 5 + d / 100 } : null;
  };
  const ctx = {
    sim,
    rig: {
      state: { yaw: 0, target: { x: 0, y: 0, z: 0 } },
      pixelsPerMetre: () => state.ppm,
      glideTo: (p) => log.glides.push({ x: p.x, z: p.z, following: state.followed }),
      floorPoint: (x, y, out) => Object.assign(out, toWorld(x, y)),
    },
    markers: { aim() {}, pulse: (p, kind) => log.pulses.push(kind) },
    shortSide: () => 520,
    surfaceAt: (x, y) => ({ point: toWorld(x, y), normal: { x: 0, y: 1, z: 0 }, kind: 'floor' }),
    floorAt: (x, y, out) => Object.assign(out, toWorld(x, y), { clamped: false }),
    pickCat(x, y) {
      for (const v of views) {
        const h = hitOn(v, x, y);
        if (h) return { cat: v.cat, view: v, ...h };
      }
      return null;
    },
    pickOn: (view, x, y) => (view ? hitOn(view, x, y) : null),
    pickToy: () => null,
    call(point) {
      if (sim.time - ctx.lastCall < 3) return false;
      ctx.lastCall = sim.time;
      sim.callCats(point);
      return true;
    },
    lastCall: -3,
    followedCat: () => state.followed,
    refuse: (text) => log.refuse.push(text),
    setCursor() {},
    focusCat: (id) => {
      log.focus.push(id);
      state.followed = id;
    },
  };
  const tools = createTools(ctx);
  tools.select(tool);
  tools.setEnabled(true);
  // the arbiter with a manual clock: timers fire from advance()
  let now = 0;
  const timers = [];
  const arb = createArbiter({
    handlers: tools.handlers,
    claim: (x, y, type) => tools.claim(x, y, type),
    setTimer: (fn, ms) => {
      const t = { fn, at: now + ms };
      timers.push(t);
      return t;
    },
    clearTimer: (t) => {
      const i = timers.indexOf(t);
      if (i >= 0) timers.splice(i, 1);
    },
  });
  const events = [];
  sim.bus.on('*', (type, payload) => events.push({ type, payload }));
  /** Lets `ms` pass: timers, tool update and simulation, frame by frame. */
  function advance(ms) {
    const end = now + ms;
    while (now < end - 1e-6) {
      now = Math.min(end, now + 1000 * DT);
      for (const t of timers.slice()) {
        if (t.at <= now) {
          timers.splice(timers.indexOf(t), 1);
          t.fn();
        }
      }
      tools.update(DT);
      sim.update(DT);
    }
  }
  const rec = (x, y, type, buttons) => ({ id: 1, x, y, type, button: 0, buttons, t: now });
  return {
    sim, tools, ctx, log, state, events, advance, toScreen,
    down: (x, y, type = 'mouse') => arb.down(rec(x, y, type, 1)),
    move: (x, y, type = 'mouse') => arb.move(rec(x, y, type, 1)),
    up: (x, y, type = 'mouse') => arb.up(rec(x, y, type, 0)),
    hover: (x, y) => arb.move({ id: 1, x, y, type: 'mouse', button: 0, buttons: 0, t: now }),
    count: (type) => events.filter((e) => e.type === type).length,
  };
}

test('hand: pressing on a cat and holding still pets it (no rub needed to start)', () => {
  for (const type of ['mouse', 'touch']) {
    const h = harness();
    const cat = h.sim.cats[0];
    const s = h.toScreen(cat.pos);
    h.down(s.x, s.y, type);
    h.advance(400);
    assert.equal(h.sim.player.petting, null, `${type}: a short press is still a tap in the making`);
    h.advance(100);
    cat.brain.enabled = true; // from here the cat answers for itself
    h.advance(1000);
    assert.ok(h.sim.player.petting && h.sim.player.petting.cat === cat, `${type}: a held press is a touch`);
    assert.ok(h.count('cat:pet') > 0, `${type}: the cat felt it`);
    // a gentle rub inside the slop keeps going, and leaving the slop carries on as the same stroke
    h.move(s.x + 3, s.y, type);
    h.advance(200);
    assert.ok(h.sim.player.petting, `${type}: still petting inside the slop`);
    h.move(s.x + 13, s.y, type);
    h.advance(100);
    assert.ok(h.sim.player.petting && h.sim.player.petting.cat === cat, `${type}: and past it`);
    h.up(s.x + 13, s.y, type);
    h.advance(50);
    assert.equal(h.sim.player.petting, null, `${type}: lifting ends the stroke`);
  }
});

test('hand on touch: holding a finger still on a cat\'s face is the slow blink, not a pet', () => {
  const h = harness();
  const cat = h.sim.cats[0];
  const s = h.toScreen(cat.pos);
  h.state.zone = 'head';
  let blinked = 0;
  const real = h.sim.slowBlink.bind(h.sim);
  h.sim.slowBlink = (c) => (blinked++, real(c));
  h.down(s.x, s.y, 'touch');
  h.advance(700);
  assert.equal(blinked, 1, 'the long press blinked at the cat');
  assert.equal(h.sim.player.petting, null, 'without touching it');
  h.up(s.x, s.y, 'touch');
  h.advance(50);
  assert.equal(h.count('call'), 0, 'and the release is not a call');
});

test('a slow click (held past the long-press time) still does the tool\'s tap', () => {
  const t = harness({ tool: 'throw' });
  t.down(500, 300);
  t.advance(700);
  t.up(500, 300);
  assert.equal(t.count('toy:throw'), 1, 'throw: a slow click lobs');
  const c = harness({ tool: 'catnip' });
  c.down(500, 300);
  c.advance(800);
  c.up(500, 300);
  assert.equal(c.count('catnip:drop'), 1, 'catnip: a slow click sprinkles');
  const h = harness({ tool: 'hand' });
  h.down(600, 420);
  h.advance(700);
  h.up(600, 420);
  assert.equal(h.count('call'), 1, 'hand: a slow tap on the floor still calls');
});

test('hand: a stroke ends when the pointer has left the cat, and follows the cat while on it', () => {
  const h = harness();
  const cat = h.sim.cats[0];
  const s = h.toScreen(cat.pos);
  h.down(s.x, s.y);
  h.move(s.x + 6, s.y);
  h.advance(300);
  assert.ok(h.sim.player.petting, 'petting');
  // sliding slightly off the fur for a moment is still the same stroke
  h.move(s.x + 24, s.y);
  h.advance(100);
  h.move(s.x + 4, s.y);
  h.advance(100);
  assert.ok(h.sim.player.petting, 'a brief slip off the fur keeps the stroke');
  // the cat shifts under a hand that is still on it: the touch point goes with the cat
  cat.place(0.05, 0, null, 0);
  h.advance(100);
  assert.ok(Math.abs(h.sim.player.petting.point.x - 0.05) < 1e-6, 'the stroke point follows the cat');
  // wiggling across the room is not petting
  const before = h.count('cat:pet');
  const pts = cat.friendship.points;
  for (let i = 0; i < 40; i++) {
    h.move(60 + (i % 2) * 30, 440);
    h.advance(50);
  }
  assert.equal(h.sim.player.petting, null, 'the stroke was let go');
  assert.ok(h.count('cat:pet') - before <= 3, `cat:pet kept arriving (${h.count('cat:pet') - before})`);
  assert.ok(cat.friendship.points - pts < 1, 'and paid no friendship');
});

test('hand: the hover slow blink needs a still hand over the face', () => {
  const h = harness();
  const cat = h.sim.cats[0];
  const s = h.toScreen(cat.pos);
  h.state.zone = 'head';
  let blinked = 0;
  h.sim.slowBlink = () => (blinked++, false);
  // circling over the face: never still
  for (let i = 0; i < 60; i++) {
    const a = i * 1.3;
    h.hover(s.x + Math.cos(a) * 7, s.y + Math.sin(a) * 7);
    h.advance(40);
  }
  assert.equal(blinked, 0, 'a moving cursor is not a slow blink');
  h.hover(s.x, s.y);
  h.advance(1400);
  assert.equal(blinked, 1, 'resting it is');
});

test('hand: tapping a small, far cat while the camera follows another lets go of that one first', () => {
  const h = harness();
  const [a, b] = h.sim.cats;
  h.state.ppm = 100; // zoomed out: cats are small, so a tap glides closer
  h.state.followed = b.id;
  const s = h.toScreen(a.pos);
  h.down(s.x, s.y);
  h.advance(80);
  h.up(s.x, s.y);
  h.advance(50);
  assert.equal(h.log.glides.length, 1, 'the tap glides to the cat');
  assert.equal(h.log.glides[0].following, null, 'and the camera is no longer tied to the other cat when it does');
  assert.ok(Math.abs(h.log.glides[0].x - a.pos.x) < 1e-6);
});
