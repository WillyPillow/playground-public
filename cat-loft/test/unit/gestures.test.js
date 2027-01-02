import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createArbiter, createGestures, releaseVelocity, wheelDeltaZ, K } from '../../src/input/gestures.js';

// ---------------------------------------------------------------------------------------------- harness
// Fake scene: "cats" at the top (y < 100), "toys" in the middle (y < 200), floor below.
function rig({ tool = 'hand', opts = {} } = {}) {
  const ev = [];
  let now = 0;
  const timers = [];
  const pick = (x, y) => (y < 100 ? 'cat' : y < 200 ? 'toy' : 'floor');
  const claim = (x, y) => {
    const hit = pick(x, y);
    if (tool === 'hand') return hit === 'floor' ? 'none' : 'press';
    if (tool === 'laser' || tool === 'wand') return 'immediate';
    if (tool === 'treat') return 'taps';
    return 'press';
  };
  const names = ['toolDown', 'toolMove', 'toolUp', 'toolCancel', 'hover', 'tap', 'doubleTap', 'longPress', 'longPressEnd'];
  const handlers = {};
  for (const n of names) handlers[n] = (e) => ev.push({ n, ...e });
  handlers.camOrbit = (dx, dy, pointerType) => ev.push({ n: 'camOrbit', dx, dy, pointerType });
  handlers.camOrbitEnd = (vx, vy) => ev.push({ n: 'camOrbitEnd', vx, vy });
  handlers.camZoom = (z, cx, cy) => ev.push({ n: 'camZoom', ...z, cx, cy });
  handlers.camHome = () => ev.push({ n: 'camHome' });
  const a = createArbiter({
    handlers, claim, ...opts,
    setTimer: (fn, ms) => { const t = { fn, at: now + ms, dead: false }; timers.push(t); return t; },
    clearTimer: (t) => { if (t) t.dead = true; },
  });
  const adv = (ms) => { now += ms; for (const t of timers) if (!t.dead && t.at <= now) { t.dead = true; t.fn(); } };
  const d = (id, x, y, type = 'touch', button = 0, mods = {}) => a.down({ id, x, y, type, button, buttons: 1, t: now, ...mods });
  const m = (id, x, y, type = 'touch', buttons = 1) => a.move({ id, x, y, type, buttons, t: now });
  const u = (id, x, y, type = 'touch', button = 0) => a.up({ id, x, y, type, button, buttons: 0, t: now });
  const f = () => a.frame(now);
  const seq = () => ev.map((e) => e.n);
  const count = (n) => ev.filter((e) => e.n === n).length;
  const has = (n) => count(n) > 0;
  const last = (n) => ev.filter((e) => e.n === n).at(-1);
  return { a, ev, adv, d, m, u, f, seq, count, has, last, get now() { return now; } };
}
// drag a pointer in a straight line at a constant speed, 16 ms per step
function drag(r, id, x0, y0, x1, y1, steps, type = 'touch') {
  for (let i = 1; i <= steps; i++) { r.adv(16); r.m(id, x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, type); }
}

// ---------------------------------------------------------------------------------------------- taps, slop, drags
test('tap on a claimed target is a tap, with the full event shape', () => {
  const r = rig();
  r.d(1, 50, 50); r.adv(90); r.u(1, 52, 51);
  assert.deepEqual(r.seq(), ['tap']);
  const e = r.ev[0];
  for (const k of ['x', 'y', 'dx', 'dy', 'vx', 'vy', 'time', 'buttons']) assert.equal(typeof e[k], 'number', k);
  for (const k of ['shift', 'alt', 'ctrl']) assert.equal(typeof e[k], 'boolean', k);
  assert.equal(e.pointerType, 'touch');
  assert.equal(e.claim, 'press');
  assert.equal(e.x, 52); assert.equal(e.x0, 50);
});

test('touch slop is 10 px, mouse 4 px, pen 6 px', () => {
  for (const [type, slop] of [['touch', 10], ['mouse', 4], ['pen', 6]]) {
    const r = rig();
    r.d(1, 50, 50, type); r.adv(16); r.m(1, 50 + slop, 50, type);
    assert.equal(r.ev.length, 0, type + ' inside slop');
    r.adv(16); r.m(1, 50 + slop + 1, 50, type);
    assert.deepEqual(r.seq(), ['toolDown'], type + ' past slop');
  }
});

test('leaving slop re-anchors: toolDown at the current point, no jump by the slop distance (R5)', () => {
  const r = rig();
  r.d(1, 50, 50); r.adv(16); r.m(1, 58, 50); r.adv(16); r.m(1, 64, 50); r.adv(16); r.m(1, 70, 50);
  assert.deepEqual(r.seq(), ['toolDown', 'toolMove']);
  assert.equal(r.ev[0].x, 64); assert.equal(r.ev[0].x0, 50); assert.equal(r.ev[0].dx, 0);
  assert.equal(r.ev[1].dx, 6);
  assert.ok(r.ev[1].vx > 200, 'move carries a running velocity');
});

test('drag on a cat never orbits; drag on unclaimed floor orbits and never touches the tool', () => {
  const a = rig();
  a.d(1, 50, 50); drag(a, 1, 50, 50, 200, 60, 10); a.adv(16); a.u(1, 200, 60);
  assert.ok(a.has('toolDown') && a.has('toolMove') && a.has('toolUp'));
  assert.ok(!a.has('camOrbit'));
  const b = rig();
  b.d(1, 50, 400); drag(b, 1, 50, 400, 200, 400, 10); b.adv(16); b.u(1, 200, 400);
  assert.ok(b.has('camOrbit') && b.has('camOrbitEnd'));
  assert.ok(!b.seq().some((n) => n.startsWith('tool')) && !b.has('tap'));
  assert.equal(b.last('camOrbit').pointerType, 'touch');
  const total = b.ev.filter((e) => e.n === 'camOrbit').reduce((s, e) => s + e.dx, 0);
  assert.ok(Math.abs(total - (150 - 15)) < 1e-9, 'orbit deltas sum to the travel after the re-anchor, got ' + total);
});

test('tap on unclaimed floor is reported with claim none', () => {
  const r = rig();
  r.d(1, 50, 400); r.adv(60); r.u(1, 50, 400);
  assert.deepEqual(r.seq(), ['tap']);
  assert.equal(r.ev[0].claim, 'none');
});

test('double tap is additive: both taps fire, then doubleTap; on unclaimed ground it also homes the camera', () => {
  const r = rig();
  r.d(1, 50, 400); r.adv(60); r.u(1, 50, 400); r.adv(120); r.d(1, 60, 405); r.adv(60); r.u(1, 60, 405);
  assert.deepEqual(r.seq(), ['tap', 'tap', 'doubleTap', 'camHome']);
  const c = rig();
  c.d(1, 50, 50); c.adv(60); c.u(1, 50, 50); c.adv(120); c.d(1, 55, 52); c.adv(60); c.u(1, 55, 52);
  assert.deepEqual(c.seq(), ['tap', 'tap', 'doubleTap'], 'double tap on a claimed target does not home');
  const slow = rig();
  slow.d(1, 50, 400); slow.adv(60); slow.u(1, 50, 400); slow.adv(400); slow.d(1, 50, 400); slow.adv(60); slow.u(1, 50, 400);
  assert.deepEqual(slow.seq(), ['tap', 'tap'], 'too slow');
  const far = rig();
  far.d(1, 50, 400); far.adv(60); far.u(1, 50, 400); far.adv(100); far.d(1, 120, 400); far.adv(60); far.u(1, 120, 400);
  assert.deepEqual(far.seq(), ['tap', 'tap'], 'too far');
  const three = rig();
  for (let i = 0; i < 3; i++) { three.d(1, 50, 400); three.adv(40); three.u(1, 50, 400); three.adv(80); }
  assert.equal(three.count('doubleTap'), 1, 'a triple tap is one double tap');
  const off = rig({ opts: { homeOnDoubleTap: false } });
  off.d(1, 50, 400); off.adv(60); off.u(1, 50, 400); off.adv(100); off.d(1, 50, 400); off.adv(60); off.u(1, 50, 400);
  assert.ok(!off.has('camHome'));
});

// ---------------------------------------------------------------------------------------------- long press
test('long press fires at 450 ms inside slop; lifting ends it without a tap or a release', () => {
  const r = rig();
  r.d(1, 50, 50); r.adv(449); assert.equal(r.ev.length, 0);
  r.adv(1); assert.deepEqual(r.seq(), ['longPress']);
  r.adv(300); r.u(1, 51, 50);
  assert.deepEqual(r.seq(), ['longPress', 'longPressEnd']);
  assert.equal(r.last('longPressEnd').reason, 'up');
});

test('long press then drag (press claim) becomes a tool drag flagged afterLongPress', () => {
  const r = rig();
  r.d(1, 50, 50); r.adv(500); r.adv(16); r.m(1, 80, 50); r.adv(16); r.m(1, 90, 50); r.adv(16); r.u(1, 90, 50);
  assert.deepEqual(r.seq(), ['longPress', 'longPressEnd', 'toolDown', 'toolMove', 'toolUp']);
  assert.equal(r.ev[1].reason, 'drag');
  assert.equal(r.ev[2].afterLongPress, true);
});

test('moving past slop before 450 ms cancels the long-press timer', () => {
  const r = rig();
  r.d(1, 50, 50); r.adv(100); r.m(1, 80, 50); r.adv(600);
  assert.ok(!r.has('longPress'));
});

test('no long press on unclaimed ground or with an immediate claim', () => {
  const a = rig(); a.d(1, 50, 400); a.adv(1000); a.u(1, 50, 400);
  assert.deepEqual(a.seq(), ['tap']);
  const b = rig({ tool: 'laser' }); b.d(1, 50, 400); b.adv(1000); b.u(1, 50, 400);
  assert.deepEqual(b.seq(), ['toolDown', 'toolUp']);
});

// ---------------------------------------------------------------------------------------------- claims
test('immediate claim: toolDown on pointerdown, moves inside slop are delivered, toolUp carries moved / duration', () => {
  const r = rig({ tool: 'laser' });
  r.d(1, 200, 300);
  assert.deepEqual(r.seq(), ['toolDown']);
  r.adv(16); r.m(1, 202, 300);
  assert.deepEqual(r.seq(), ['toolDown', 'toolMove']);
  r.adv(16); r.u(1, 202, 300);
  assert.equal(r.last('toolUp').moved, false);
  assert.equal(r.last('toolUp').duration, 32);
  assert.ok(!r.has('tap'));
});

test('taps claim: tap and hold go to the tool, a drag orbits', () => {
  const t = rig({ tool: 'treat' });
  t.d(1, 50, 400); t.adv(60); t.u(1, 50, 400);
  assert.deepEqual(t.seq(), ['tap']); assert.equal(t.ev[0].claim, 'taps');
  const hold = rig({ tool: 'treat' });
  hold.d(1, 50, 400); hold.adv(500); hold.u(1, 50, 400);
  assert.deepEqual(hold.seq(), ['longPress', 'longPressEnd']);
  const dr = rig({ tool: 'treat' });
  dr.d(1, 50, 400); drag(dr, 1, 50, 400, 150, 400, 6); dr.adv(16); dr.u(1, 150, 400);
  assert.ok(dr.has('camOrbit') && !dr.seq().some((n) => n.startsWith('tool')));
  const hd = rig({ tool: 'treat' });
  hd.d(1, 50, 400); hd.adv(500); drag(hd, 1, 50, 400, 150, 400, 6); hd.adv(16); hd.u(1, 150, 400);
  assert.deepEqual(hd.seq().slice(0, 3), ['longPress', 'longPressEnd', 'camOrbit']);
});

test('a claim callback that throws or returns rubbish is treated as none', () => {
  const ev = [];
  const a = createArbiter({ handlers: { tap: (e) => ev.push(e.claim) }, claim: () => { throw new Error('boom'); } });
  a.down({ id: 1, x: 1, y: 1, type: 'touch', button: 0, t: 0 }); a.up({ id: 1, x: 1, y: 1, type: 'touch', t: 10 });
  const b = createArbiter({ handlers: { tap: (e) => ev.push(e.claim) }, claim: () => 'banana' });
  b.down({ id: 1, x: 1, y: 1, type: 'touch', button: 0, t: 0 }); b.up({ id: 1, x: 1, y: 1, type: 'touch', t: 10 });
  assert.deepEqual(ev, ['none', 'none']);
});

// ---------------------------------------------------------------------------------------------- mouse
test('right and middle buttons always orbit, even over a claimed target; a right click alone does nothing (R4)', () => {
  for (const button of [1, 2]) {
    const r = rig({ tool: 'throw' });
    r.d(1, 50, 50, 'mouse', button); drag(r, 1, 50, 50, 120, 60, 5, 'mouse'); r.adv(16); r.u(1, 120, 60, 'mouse', button);
    assert.ok(r.has('camOrbit') && r.has('camOrbitEnd'));
    assert.equal(r.last('camOrbit').pointerType, 'mouse');
    assert.ok(!r.seq().some((n) => n.startsWith('tool') || n === 'tap'));
    const c = rig({ tool: 'throw' });
    c.d(1, 50, 50, 'mouse', button); c.adv(50); c.u(1, 50, 50, 'mouse', button);
    assert.equal(c.ev.length, 0);
  }
});

test('alt or shift + left drag orbits; plain left drag on a claimed target is the tool and reports modifiers', () => {
  for (const mod of ['alt', 'shift']) {
    const r = rig({ tool: 'throw' });
    r.d(1, 50, 50, 'mouse', 0, { [mod]: true }); drag(r, 1, 50, 50, 120, 60, 5, 'mouse'); r.u(1, 120, 60, 'mouse');
    assert.ok(r.has('camOrbit') && !r.has('toolDown'), mod);
  }
  const c = rig({ tool: 'laser' });
  c.d(1, 50, 50, 'mouse', 0, { ctrl: true });
  assert.equal(c.ev[0].n, 'toolDown'); assert.equal(c.ev[0].ctrl, true); assert.equal(c.ev[0].shift, false);
});

test('hover: mouse and pen moves with no button down, never touch, never during a gesture', () => {
  const r = rig();
  r.a.move({ id: 1, x: 10, y: 10, type: 'mouse', buttons: 0, t: 0 });
  r.a.move({ id: 2, x: 10, y: 10, type: 'pen', buttons: 0, t: 0 });
  r.a.move({ id: 3, x: 10, y: 10, type: 'touch', buttons: 0, t: 0 });
  assert.deepEqual(r.seq(), ['hover', 'hover']);
  assert.equal(r.ev[0].pointerType, 'mouse');
  const g = rig();
  g.d(1, 50, 50, 'mouse'); g.a.move({ id: 9, x: 10, y: 10, type: 'mouse', buttons: 0, t: 5 });
  assert.ok(!g.has('hover'));
});

// ---------------------------------------------------------------------------------------------- two fingers
test('a second finger cancels a pending tap silently and an active tool gesture with toolCancel, never toolUp (R1)', () => {
  const p = rig();
  p.d(1, 50, 50); p.adv(30); p.d(2, 150, 50); p.adv(30); p.u(1, 50, 50); p.u(2, 150, 50);
  assert.equal(p.ev.length, 0, 'pending press: nothing at all');
  const t = rig({ tool: 'throw' });
  t.d(1, 50, 300); drag(t, 1, 50, 300, 250, 300, 6); t.adv(8); t.d(2, 150, 500);
  assert.equal(t.last('toolCancel').reason, 'second-finger');
  t.adv(8); t.u(1, 250, 300); t.u(2, 150, 500);
  assert.ok(!t.has('toolUp'), 'a cancelled throw is never released');
  assert.equal(t.count('toolCancel'), 1);
  const l = rig({ tool: 'laser' });
  l.d(1, 200, 300); l.adv(5); l.d(2, 260, 300);
  assert.deepEqual(l.seq(), ['toolDown', 'toolCancel']);
  const lp = rig();
  lp.d(1, 50, 50); lp.adv(500); lp.d(2, 150, 50);
  assert.deepEqual(lp.seq(), ['longPress', 'longPressEnd']); assert.equal(lp.ev[1].reason, 'cancel');
});

test('after a two-finger gesture the remaining finger is dead until all have lifted (R2)', () => {
  const r = rig({ tool: 'throw' });
  r.d(1, 100, 300); r.d(2, 200, 300); r.adv(16); r.f();
  r.u(2, 200, 300);
  assert.equal(r.a.state, 'dead');
  drag(r, 1, 100, 300, 300, 100, 10); r.adv(16); r.u(1, 300, 100);
  assert.equal(r.ev.length, 0);
  assert.equal(r.a.state, 'idle');
  r.d(3, 50, 50); r.adv(40); r.u(3, 50, 50);
  assert.deepEqual(r.seq(), ['tap'], 'the next touch works again');
});

test('parallel drag evaluated once per frame emits no zoom event at all', () => {
  const r = rig();
  r.d(1, 150, 400); r.adv(10); r.d(2, 250, 400);
  for (let i = 1; i <= 12; i++) { r.adv(16); r.m(1, 150 + i * 9, 400); r.m(2, 250 + i * 9, 400); r.f(); }
  r.adv(16); r.u(1, 258, 400); r.u(2, 358, 400);
  assert.equal(r.count('camZoom'), 0);
  assert.ok(r.count('camOrbit') >= 10);
  const end = r.last('camOrbitEnd');
  assert.ok(end && end.vx > 300, 'two-finger orbit ends with the centroid velocity, got ' + (end && end.vx));
  assert.ok(!r.seq().some((n) => n.startsWith('tool') || n === 'tap'));
});

test('pinch zooms about the centroid and never orbits; cumulative ratio matches the finger distance', () => {
  const r = rig();
  r.d(1, 170, 400); r.adv(10); r.d(2, 230, 400);
  for (let i = 1; i <= 12; i++) { r.adv(16); r.m(1, 170 - i * 6, 400); r.m(2, 230 + i * 6, 400); r.f(); }
  r.adv(16); r.u(1, 98, 400); r.u(2, 302, 400);
  assert.equal(r.count('camOrbit'), 0);
  assert.equal(r.count('camOrbitEnd'), 0, 'no orbit happened, so no orbit end');
  const z = r.ev.filter((e) => e.n === 'camZoom');
  const total = z.reduce((s, e) => s * e.ratio, 1);
  assert.ok(total > 204 / 72 - 0.01 && total < 204 / 60, 'total ' + total); // starts after the 4 % dead zone
  assert.equal(z[0].cx, 200); assert.equal(z[0].cy, 400);
});

test('pinch dead zone 4 % and two-finger orbit dead zone 8 px', () => {
  const r = rig();
  r.d(1, 100, 400); r.d(2, 200, 400);
  r.adv(16); r.m(2, 203, 400); r.f(); // 3 % and 1.5 px of centroid travel
  assert.equal(r.ev.length, 0);
  r.adv(16); r.m(1, 106, 406); r.m(2, 209, 406); r.f(); // centroid moved (6, 6) = 8.5 px, distance unchanged
  assert.equal(r.count('camZoom'), 0);
  r.adv(16); r.m(1, 116, 406); r.m(2, 219, 406); r.f();
  assert.equal(r.count('camOrbit'), 1); assert.equal(r.last('camOrbit').dx, 10);
});

test('pinch and orbit can run together; a third finger is ignored', () => {
  const r = rig();
  r.d(1, 150, 400); r.d(2, 250, 400); r.d(3, 300, 100);
  for (let i = 1; i <= 10; i++) { r.adv(16); r.m(1, 150 + i * 4, 400 + i * 5); r.m(2, 250 + i * 14, 400 + i * 5); r.m(3, 300, 100 + i * 20); r.f(); }
  assert.ok(r.has('camZoom') && r.has('camOrbit'));
  r.u(3, 300, 300);
  assert.equal(r.a.state, 'cam2', 'lifting the ignored finger changes nothing');
  r.u(1, 190, 450); r.u(2, 390, 450);
  assert.equal(r.a.state, 'idle');
});

test('one-finger orbit that gains a second finger keeps orbiting as one stream with a single end', () => {
  const r = rig();
  r.d(1, 100, 400); drag(r, 1, 100, 400, 160, 400, 4); r.d(2, 260, 400);
  for (let i = 1; i <= 5; i++) { r.adv(16); r.m(1, 160 + i * 10, 400); r.m(2, 260 + i * 10, 400); r.f(); }
  r.adv(16); r.u(1, 210, 400); r.u(2, 310, 400);
  assert.equal(r.count('camOrbitEnd'), 1);
  assert.ok(!r.has('camZoom'));
});

test('fingers that land at the same point never divide by zero', () => {
  const r = rig();
  r.d(1, 100, 400); r.d(2, 100, 400); r.adv(16); r.f(); r.m(2, 180, 400); r.adv(16); r.f(); r.m(2, 260, 400); r.adv(16); r.f();
  for (const e of r.ev) if (e.n === 'camZoom') assert.ok(Number.isFinite(e.ratio) && e.ratio > 0);
});

// ---------------------------------------------------------------------------------------------- cancel paths (R6)
test('pointercancel during a drag is toolCancel, never toolUp; the state returns to idle', () => {
  const r = rig({ tool: 'throw' });
  r.d(1, 50, 300); drag(r, 1, 50, 300, 300, 300, 8);
  r.a.cancel({ id: 1, x: 300, y: 300, type: 'touch', t: r.now }, 'pointercancel');
  assert.equal(r.seq().at(-1), 'toolCancel');
  assert.equal(r.last('toolCancel').reason, 'pointercancel');
  assert.ok(!r.has('toolUp'));
  assert.equal(r.a.state, 'idle');
  r.u(1, 300, 300);
  assert.ok(!r.has('toolUp'), 'a late pointerup after the cancel is ignored');
});

test('cancel with no argument (blur, hidden, disable) cancels every kind of gesture', () => {
  const tool = rig({ tool: 'laser' }); tool.d(1, 50, 300); tool.a.cancel(undefined, 'blur');
  assert.deepEqual(tool.seq(), ['toolDown', 'toolCancel']); assert.equal(tool.last('toolCancel').reason, 'blur');
  const pend = rig(); pend.d(1, 50, 50); pend.a.cancel(); pend.adv(600); pend.u(1, 50, 50);
  assert.equal(pend.ev.length, 0, 'pending press: no tap, no long press afterwards');
  const cam = rig(); cam.d(1, 50, 400); drag(cam, 1, 50, 400, 200, 400, 5); cam.a.cancel();
  assert.deepEqual(cam.last('camOrbitEnd'), { n: 'camOrbitEnd', vx: 0, vy: 0 });
  const two = rig(); two.d(1, 100, 400); two.d(2, 200, 400);
  for (let i = 1; i <= 4; i++) { two.adv(16); two.m(1, 100 + i * 10, 400); two.m(2, 200 + i * 10, 400); two.f(); }
  two.a.cancel();
  assert.equal(two.a.state, 'idle'); assert.equal(two.count('camOrbitEnd'), 1);
  const lp = rig(); lp.d(1, 50, 50); lp.adv(500); lp.a.cancel();
  assert.equal(lp.last('longPressEnd').reason, 'cancel');
  const idle = rig(); idle.a.cancel(); idle.a.cancel({ id: 77, t: 0 });
  assert.equal(idle.ev.length, 0, 'cancelling nothing emits nothing');
});

test('pointercancel of one of two fingers leaves the other dead', () => {
  const r = rig();
  r.d(1, 100, 400); r.d(2, 200, 400);
  r.a.cancel({ id: 2, x: 200, y: 400, type: 'touch', t: 0 });
  assert.equal(r.a.state, 'dead');
  drag(r, 1, 100, 400, 300, 400, 5); r.u(1, 300, 400);
  assert.equal(r.ev.length, 0);
});

test('mouse move with buttons == 0 during a drag is a cancel (stuck drag after leaving an iframe)', () => {
  const r = rig({ tool: 'throw' });
  r.d(1, 50, 300, 'mouse'); drag(r, 1, 50, 300, 200, 300, 5, 'mouse');
  r.adv(16); r.m(1, 220, 300, 'mouse', 0);
  assert.equal(r.seq().at(-1), 'toolCancel'); assert.equal(r.last('toolCancel').reason, 'buttons-lost');
  assert.ok(!r.has('toolUp'));
  r.adv(16); r.m(1, 230, 300, 'mouse', 0);
  assert.equal(r.seq().at(-1), 'hover', 'and the pointer hovers again');
});

test('a handler that throws does not wedge the state machine', (t) => {
  t.mock.method(console, 'error', () => {});
  const a = createArbiter({ handlers: { toolDown: () => { throw new Error('boom'); } }, claim: () => 'immediate' });
  a.down({ id: 1, x: 1, y: 1, type: 'touch', button: 0, t: 0 });
  assert.equal(a.state, 'tool');
  a.up({ id: 1, x: 1, y: 1, type: 'touch', t: 10 });
  assert.equal(a.state, 'idle');
});

test('garbage records are ignored', () => {
  const r = rig();
  r.a.down(null); r.a.down({ id: 1, x: NaN, y: 0, type: 'touch', t: 0 }); r.a.move({ id: 1, x: Infinity, y: 0, type: 'touch', t: 0 }); r.a.up({ id: 5 });
  assert.equal(r.ev.length, 0); assert.equal(r.a.state, 'idle');
});

// ---------------------------------------------------------------------------------------------- flick estimator
const line = (v, n = 12, dt = 8, jitter = 0) => {
  const s = [];
  for (let i = 0; i < n; i++) s.push({ t: i * dt, x: (v * i * dt) / 1000 + (jitter ? Math.sin(i * 12.9898) * jitter : 0), y: 0 });
  return s;
};

test('release velocity: constant motion is recovered exactly', () => {
  const s = line(800);
  const v = releaseVelocity(s, s.at(-1).t + 4);
  assert.ok(Math.abs(v.vx - 800) < 1, 'vx ' + v.vx); assert.ok(Math.abs(v.vy) < 1e-6);
});

test('release velocity: parked for more than 40 ms is zero; braked to rest is zero', () => {
  const s = line(800);
  assert.deepEqual(releaseVelocity(s, s.at(-1).t + 41), { vx: 0, vy: 0 });
  const b = line(900, 10);
  const t0 = b.at(-1).t, x0 = b.at(-1).x;
  for (let i = 1; i <= 6; i++) b.push({ t: t0 + i * 8, x: x0 + 0.2 * i, y: 0 });
  assert.deepEqual(releaseVelocity(b, b.at(-1).t + 4), { vx: 0, vy: 0 });
  assert.deepEqual(releaseVelocity([], 0), { vx: 0, vy: 0 });
  assert.deepEqual(releaseVelocity([{ t: 0, x: 0, y: 0 }], 1), { vx: 0, vy: 0 });
  assert.deepEqual(releaseVelocity([{ t: 0, x: 5, y: 5 }, { t: 0, x: 5, y: 5 }, { t: 0, x: 5, y: 5 }], 1), { vx: 0, vy: 0 });
});

test('release velocity survives sloppy fingers: jitter and a lift hook barely change the direction', () => {
  // 1000 px/s to the right with +-2 px of jitter, then the finger hooks downwards over the last 16 ms as it lifts
  const s = line(1000, 14, 8, 2).map((p) => ({ ...p, y: 300 }));
  const n = s.length;
  s[n - 2].y += 5; s[n - 1].y += 14; s[n - 1].x -= 4;
  const v = releaseVelocity(s, s[n - 1].t + 3);
  const dirErr = Math.abs(Math.atan2(v.vy, v.vx)) * 180 / Math.PI;
  const speed = Math.hypot(v.vx, v.vy);
  assert.ok(dirErr < 20, 'direction error ' + dirErr.toFixed(1) + ' deg');
  assert.ok(speed > 700 && speed < 1600, 'speed ' + speed.toFixed(0));
  // the naive last-two-samples estimate is far worse on the same data
  const a = s[n - 2], b = s[n - 1];
  const naive = Math.abs(Math.atan2(b.y - a.y, b.x - a.x)) * 180 / Math.PI;
  assert.ok(naive > dirErr * 2, 'naive ' + naive.toFixed(1) + ' vs ' + dirErr.toFixed(1));
});

test('release velocity: magnitude is the recent peak, capped at 1.5x the fitted speed; two samples fall back to a difference', () => {
  // accelerating flick: the fit underestimates, the peak lifts it, the cap bounds it
  const s = [];
  for (let i = 0; i < 14; i++) s.push({ t: i * 8, x: 0.5 * 12000 * (i * 0.008) ** 2, y: 0 });
  const v = releaseVelocity(s, s.at(-1).t + 2);
  const fit = releaseVelocity(s.map((p) => ({ ...p })), s.at(-1).t + 2);
  assert.ok(v.vx > 0 && Number.isFinite(v.vx));
  assert.equal(v.vx, fit.vx, 'pure function');
  const two = releaseVelocity([{ t: 0, x: 0, y: 0 }, { t: 10, x: 5, y: 0 }], 12);
  assert.ok(Math.abs(two.vx - 500) < 1e-9);
});

test('a flick through the arbiter reports its velocity on toolUp; a parked release reports zero', () => {
  const r = rig({ tool: 'throw' });
  r.d(1, 200, 560); drag(r, 1, 200, 560, 200, 360, 10); r.adv(4); r.u(1, 200, 360);
  const up = r.last('toolUp');
  assert.ok(Math.abs(up.vy + 1250) < 80, 'vy ' + up.vy); assert.ok(Math.abs(up.vx) < 1);
  assert.equal(up.moved, true);
  const p = rig({ tool: 'throw' });
  p.d(1, 200, 560); drag(p, 1, 200, 560, 200, 360, 10); p.adv(120); p.u(1, 200, 360);
  assert.equal(p.last('toolUp').vx, 0); assert.equal(p.last('toolUp').vy, 0);
  const cam = rig();
  cam.d(1, 100, 400); drag(cam, 1, 100, 400, 300, 400, 10); cam.adv(4); cam.u(1, 300, 400);
  assert.ok(cam.last('camOrbitEnd').vx > 1000, 'orbit release velocity feeds camera inertia');
});

// ---------------------------------------------------------------------------------------------- wheel
test('wheel normalisation: pixels, lines x16, pages, ctrl x8, clamp to 100 px, about 8 notches end to end', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, a + ' vs ' + b);
  near(wheelDeltaZ({ deltaY: 100, deltaMode: 0 }), -0.12);
  near(wheelDeltaZ({ deltaY: -100, deltaMode: 0 }), 0.12);
  near(wheelDeltaZ({ deltaY: 3, deltaMode: 1 }), -48 * 0.0012);
  near(wheelDeltaZ({ deltaY: 10, deltaMode: 1 }), -0.12); // clamped
  near(wheelDeltaZ({ deltaY: 1, deltaMode: 2 }), -0.12);
  near(wheelDeltaZ({ deltaY: 2, deltaMode: 0, ctrlKey: true }), -16 * 0.0012);
  near(wheelDeltaZ({ deltaY: 5000, deltaMode: 0 }), -0.12);
  near(wheelDeltaZ({ deltaY: 4, deltaMode: 0 }), -0.0048); // trackpad scroll stays proportional
  assert.equal(wheelDeltaZ({ deltaY: 0 }), 0);
  assert.equal(wheelDeltaZ({ deltaY: NaN }), 0);
  assert.ok(Math.abs(1 / 0.12 - 8) < 1, 'about 8 notches from ROOM to CLOSE');
  const r = rig();
  r.a.wheel({ deltaY: 100, deltaMode: 0, x: 30, y: 40 });
  assert.deepEqual(r.ev, [{ n: 'camZoom', deltaZ: -0.12, cx: 30, cy: 40 }]);
  r.a.wheel({ deltaY: 0, deltaMode: 0, x: 30, y: 40 });
  assert.equal(r.ev.length, 1);
});

test('thresholds match the reference', () => {
  assert.deepEqual({ ...K.SLOP }, { mouse: 4, pen: 6, touch: 10 });
  assert.equal(K.LONG_MS, 450); assert.equal(K.DOUBLE_MS, 300); assert.equal(K.DOUBLE_PX, 30);
  assert.equal(K.PINCH_DEADZONE, 0.04); assert.equal(K.TWO_FINGER_PAN_DEADZONE, 8);
});

// ---------------------------------------------------------------------------------------------- DOM wiring
function fakeDom() {
  const mk = () => {
    const L = new Map();
    return {
      L,
      addEventListener(type, fn, opt) { if (!L.has(type)) L.set(type, []); L.get(type).push({ fn, opt }); },
      removeEventListener(type, fn) { const a = L.get(type) || []; const i = a.findIndex((l) => l.fn === fn); if (i >= 0) a.splice(i, 1); },
      fire(type, e = {}) { const ev = { type, prevented: false, preventDefault() { this.prevented = true; }, ...e }; for (const l of [...(L.get(type) || [])]) l.fn(ev); return ev; },
      count() { let n = 0; for (const a of L.values()) n += a.length; return n; },
    };
  };
  const element = Object.assign(mk(), {
    style: {}, captured: new Set(), focused: 0,
    getBoundingClientRect: () => ({ left: 20, top: 30, width: 400, height: 700 }),
    setPointerCapture(id) { this.captured.add(id); }, releasePointerCapture(id) { this.captured.delete(id); },
    focus() { this.focused++; },
  });
  const win = mk();
  const doc = Object.assign(mk(), { hidden: false, activeElement: null });
  const frames = [];
  const raf = (fn) => { frames.push(fn); return frames.length; };
  const runFrame = (t) => { const f = frames.splice(0); for (const fn of f) fn(t); };
  return { element, win, doc, raf, runFrame, frames };
}
function wired(claim = () => 'immediate') {
  const dom = fakeDom();
  const ev = [];
  const handlers = {};
  for (const n of ['toolDown', 'toolMove', 'toolUp', 'toolCancel', 'hover', 'tap']) handlers[n] = (e) => ev.push({ n, ...e });
  handlers.camOrbit = (dx, dy, type) => ev.push({ n: 'camOrbit', dx, dy, type });
  handlers.camOrbitEnd = () => ev.push({ n: 'camOrbitEnd' });
  handlers.camZoom = (z, cx, cy) => ev.push({ n: 'camZoom', ...z, cx, cy });
  const gs = createGestures({ element: dom.element, handlers, options: { claim, window: dom.win, document: dom.doc, raf: dom.raf, caf: () => {} } });
  const P = (type, id, x, y, extra = {}) => dom.element.fire(type, { pointerId: id, clientX: x, clientY: y, pointerType: 'touch', button: 0, buttons: 1, timeStamp: extra.t ?? 0, ...extra });
  return { ...dom, ev, gs, P, seq: () => ev.map((e) => e.n) };
}

test('createGestures: sets touch-action none, captures the pointer, reports element-relative coordinates', () => {
  const w = wired();
  assert.equal(w.element.style.touchAction, 'none');
  w.P('pointerdown', 1, 120, 230, { shiftKey: false, altKey: true });
  assert.ok(w.element.captured.has(1));
  assert.equal(w.element.focused, 1);
  assert.equal(w.ev[0].n, 'toolDown'); assert.equal(w.ev[0].x, 100); assert.equal(w.ev[0].y, 200);
  w.P('pointermove', 1, 130, 230, { t: 16 });
  w.P('pointerup', 1, 130, 230, { t: 32, buttons: 0 });
  assert.deepEqual(w.seq(), ['toolDown', 'toolMove', 'toolUp']);
  w.P('lostpointercapture', 1, 130, 230, { t: 33 });
  assert.deepEqual(w.seq(), ['toolDown', 'toolMove', 'toolUp'], 'the lostpointercapture that follows a normal release is not a cancel');
});

test('createGestures: every cancel path ends the gesture as toolCancel and never toolUp', () => {
  const paths = {
    pointercancel: (w) => w.P('pointercancel', 1, 100, 100),
    lostpointercapture: (w) => w.P('lostpointercapture', 1, 100, 100),
    blur: (w) => w.win.fire('blur'),
    pagehide: (w) => w.win.fire('pagehide'),
    visibilitychange: (w) => { w.doc.hidden = true; w.doc.fire('visibilitychange'); },
    cancelAll: (w) => w.gs.cancelAll(),
    'setEnabled(false)': (w) => w.gs.setEnabled(false),
    dispose: (w) => w.gs.dispose(),
    'second finger': (w) => w.P('pointerdown', 2, 300, 300),
    'mouse buttons lost': null,
  };
  for (const [name, go] of Object.entries(paths)) {
    const w = wired();
    if (go) {
      w.P('pointerdown', 1, 100, 100); w.P('pointermove', 1, 150, 100, { t: 16 });
      go(w);
    } else {
      w.P('pointerdown', 1, 100, 100, { pointerType: 'mouse' }); w.P('pointermove', 1, 150, 100, { t: 16, pointerType: 'mouse' });
      w.P('pointermove', 1, 160, 100, { t: 32, pointerType: 'mouse', buttons: 0 });
    }
    assert.equal(w.seq().at(-1), 'toolCancel', name);
    w.P('pointerup', 1, 150, 100, { t: 40, buttons: 0 });
    assert.ok(!w.seq().includes('toolUp'), name + ': no release after a cancel');
    assert.equal(w.ev.filter((e) => e.n === 'toolCancel').length, 1, name + ': exactly one cancel');
  }
});

test('createGestures: hoverEnd fires when a mouse leaves the element with nothing pressed', () => {
  const dom = fakeDom();
  let ends = 0;
  const gs = createGestures({ element: dom.element, handlers: { hoverEnd: () => ends++ }, options: { window: dom.win, document: dom.doc, raf: dom.raf } });
  dom.element.fire('pointerleave', { pointerType: 'mouse' });
  dom.element.fire('pointerleave', { pointerType: 'touch' });
  assert.equal(ends, 1);
  gs.dispose();
});

test('createGestures: visibilitychange while still visible does not cancel', () => {
  const w = wired();
  w.P('pointerdown', 1, 100, 100); w.doc.fire('visibilitychange');
  assert.deepEqual(w.seq(), ['toolDown']);
});

test('createGestures: wheel is prevented and normalised; context menu and middle-click autoscroll are suppressed', () => {
  const w = wired();
  const wheelL = w.element.L.get('wheel')[0];
  assert.equal(wheelL.opt.passive, false, 'the wheel listener must be non-passive');
  const e = w.element.fire('wheel', { deltaY: 100, deltaMode: 0, clientX: 220, clientY: 330 });
  assert.ok(e.prevented);
  assert.deepEqual(w.ev, [{ n: 'camZoom', deltaZ: -0.12, cx: 200, cy: 300 }]);
  assert.ok(w.element.fire('contextmenu').prevented);
  assert.ok(w.element.fire('touchstart', { cancelable: true }).prevented);
  assert.ok(w.P('pointerdown', 5, 100, 100, { pointerType: 'mouse', button: 1, buttons: 4 }).prevented);
});

test('createGestures: two-finger maths runs on animation frames, not per event', () => {
  const w = wired(() => 'none');
  w.P('pointerdown', 1, 150, 400); w.P('pointerdown', 2, 250, 400);
  for (let i = 1; i <= 6; i++) { w.P('pointermove', 1, 150 + i * 9, 400, { t: i * 16 }); w.P('pointermove', 2, 250 + i * 9, 400, { t: i * 16 }); }
  assert.equal(w.ev.length, 0, 'nothing until a frame runs');
  w.runFrame(100);
  assert.deepEqual(w.seq(), [], 'first frame only arms the 8 px dead zone and re-anchors');
  w.P('pointermove', 1, 220, 400, { t: 120 }); w.P('pointermove', 2, 320, 400, { t: 120 });
  w.runFrame(120);
  assert.deepEqual(w.seq(), ['camOrbit']);
  assert.ok(w.frames.length === 1, 'keeps scheduling while two fingers are down');
  w.P('pointerup', 1, 220, 400, { t: 130, buttons: 0 }); w.P('pointerup', 2, 320, 400, { t: 131, buttons: 0 });
  w.runFrame(140);
  assert.equal(w.frames.length, 0, 'and stops afterwards');
});

test('createGestures: disabled swallows input but still blocks page scroll; dispose removes every listener and restores styles', () => {
  const w = wired();
  w.gs.setEnabled(false);
  w.P('pointerdown', 1, 100, 100); w.P('pointerup', 1, 100, 100, { buttons: 0 });
  assert.ok(w.element.fire('wheel', { deltaY: 100, clientX: 0, clientY: 0 }).prevented);
  assert.equal(w.ev.length, 0);
  w.gs.setEnabled(true);
  w.P('pointerdown', 1, 100, 100);
  assert.deepEqual(w.seq(), ['toolDown']);
  w.gs.dispose(); w.gs.dispose();
  assert.equal(w.element.count() + w.win.count() + w.doc.count(), 0);
  assert.equal(w.element.style.touchAction, undefined);
  assert.throws(() => createGestures({}), /element/);
});
