import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from '../../src/core/rng.js';
import { Emitter } from '../../src/core/events.js';
import { loadSave, writeSave, clearSave } from '../../src/core/save.js';
import { wrapAngle, angleDelta, turnToward, damp, springStep, yawTo, clamp01, smoothstep } from '../../src/core/math.js';

test('rng is reproducible and uniform enough', () => {
  const a = new Rng(42);
  const b = new Rng(42);
  for (let i = 0; i < 100; i++) assert.equal(a.next(), b.next());
  const r = new Rng('seed');
  let sum = 0;
  const buckets = new Array(10).fill(0);
  for (let i = 0; i < 50000; i++) {
    const x = r.next();
    assert.ok(x >= 0 && x < 1);
    sum += x;
    buckets[Math.floor(x * 10)]++;
  }
  assert.ok(Math.abs(sum / 50000 - 0.5) < 0.01);
  for (const n of buckets) assert.ok(n > 4500 && n < 5500);
});

test('rng helpers stay in range and forks are independent but stable', () => {
  const r = new Rng(7);
  for (let i = 0; i < 1000; i++) {
    const n = r.int(2, 5);
    assert.ok(n >= 2 && n <= 5 && Number.isInteger(n));
    const f = r.range(-1, 1);
    assert.ok(f >= -1 && f < 1);
  }
  assert.equal(r.weightedIndex([0, 0, 0]), -1);
  assert.equal(r.weightedIndex([0, 3, 0]), 1);
  const base1 = new Rng(99);
  const base2 = new Rng(99);
  assert.equal(base1.fork('cat').next(), base2.fork('cat').next());
  assert.notEqual(new Rng(99).fork('a').next(), new Rng(99).fork('b').next());
});

test('emitter delivers, unsubscribes, supports wildcard and survives a throwing listener', () => {
  const bus = new Emitter();
  const seen = [];
  const off = bus.on('x', (p) => seen.push(['x', p]));
  bus.on('*', (type, p) => seen.push(['*', type, p]));
  const originalError = console.error;
  console.error = () => {};
  bus.on('x', () => {
    throw new Error('boom');
  });
  bus.emit('x', 1);
  console.error = originalError;
  off();
  bus.emit('x', 2);
  assert.deepEqual(seen, [['x', 1], ['*', 'x', 1], ['*', 'x', 2]]);
  let once = 0;
  bus.once('y', () => once++);
  bus.emit('y');
  bus.emit('y');
  assert.equal(once, 1);
});

test('save helpers never throw without storage and round-trip with it', () => {
  delete globalThis.localStorage;
  assert.equal(loadSave(), null);
  assert.equal(writeSave({ a: 1 }), false);
  clearSave();
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  assert.equal(writeSave({ friends: { mochi: 3 } }), true);
  assert.deepEqual(loadSave().friends, { mochi: 3 });
  store.set('cat-loft:save', '{not json');
  assert.equal(loadSave(), null);
  globalThis.localStorage = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('blocked');
    },
    removeItem() {
      throw new Error('blocked');
    },
  };
  assert.equal(loadSave(), null);
  assert.equal(writeSave({}), false);
  clearSave();
  delete globalThis.localStorage;
});

test('angle and smoothing helpers behave', () => {
  assert.ok(Math.abs(wrapAngle(3 * Math.PI) - Math.PI) < 1e-9 || Math.abs(wrapAngle(3 * Math.PI) + Math.PI) < 1e-9);
  assert.ok(Math.abs(angleDelta(3.1, -3.1) - (2 * Math.PI - 6.2)) < 1e-9);
  assert.equal(turnToward(0, 1, 0.25), 0.25);
  assert.equal(turnToward(0, 0.1, 0.25), 0.1);
  assert.ok(Math.abs(yawTo(0, 0, 0, 1)) < 1e-9);
  assert.ok(Math.abs(yawTo(0, 0, 1, 0) - Math.PI / 2) < 1e-9);
  assert.equal(clamp01(2), 1);
  assert.equal(smoothstep(0, 1, 0.5), 0.5);
  let x = 0;
  for (let i = 0; i < 600; i++) x = damp(x, 1, 5, 1 / 60);
  assert.ok(Math.abs(x - 1) < 1e-6);
  const s = { x: 0, v: 0 };
  let overshoot = 0;
  for (let i = 0; i < 300; i++) {
    springStep(s, 1, 0.1, 1 / 60);
    overshoot = Math.max(overshoot, s.x - 1);
  }
  assert.ok(Math.abs(s.x - 1) < 1e-4);
  assert.ok(overshoot < 1e-6, 'critically damped: no overshoot');
});

test('auto quality: a 30 Hz frame cap is not mistaken for a slow GPU; a real slow GPU still steps down', async () => {
  const { createAutoQuality } = await import('../../src/core/auto-quality.js');
  const host = (frameMsAt) => {
    const h = { level: 0, max: 4, ms: () => frameMsAt(h.level) };
    h.aq = createAutoQuality({
      step: (dir) => {
        const next = Math.max(0, Math.min(h.max, h.level + dir));
        if (next === h.level) return false;
        h.level = next;
        return true;
      },
      level: () => h.level,
      restore: (l) => (h.level = l),
    });
    h.run = (seconds) => {
      for (let t = 0; t < seconds; ) {
        const dt = h.ms() / 1000;
        h.aq.sample(dt, true);
        t += dt;
      }
    };
    return h;
  };
  // capped at 30 frames a second whatever is drawn: quality must end where it began
  const capped = host(() => 33.3);
  capped.run(60);
  assert.equal(capped.level, 0, 'a frame cap dragged the picture down the ladder');
  assert.equal(capped.aq.locked, true);
  // a GPU that really is too slow for the top rungs: steps down until it runs well, and stays there
  const slow = host((level) => [40, 30, 16.7, 16.7, 16.7][level]);
  slow.run(60);
  assert.equal(slow.level, 2, 'steps down to the rung that holds 60 frames a second');
  // 60 Hz and fast: nothing moves
  const fine = host(() => 16.7);
  fine.run(30);
  assert.equal(fine.level, 0);
});
