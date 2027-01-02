import { createArbiter, releaseVelocity, K } from './gesture-arbiter.mjs';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + ' ' + extra); } };

function rig({ tool = 'hand' } = {}) {
  const ev = []; let now = 0; const timers = [];
  const pick = (x, y) => (y < 100 ? 'cat' : y < 200 ? 'toy' : 'floor');           // fake scene: cats at the top, toys in the middle
  const claims = (hit, type) => {
    if (tool === 'hand') return hit === 'floor' ? 'none' : 'press';
    if (tool === 'laser' || tool === 'wand') return 'immediate';
    if (tool === 'treats') return 'taps';
    return 'press';                                                               // throw / treats / catnip claim everything
  };
  const a = createArbiter({ emit: (n, d) => ev.push({ n, ...d }), pick, claims, setTimer: (fn, ms) => { const t = { fn, at: now + ms, dead: false }; timers.push(t); return t; }, clearTimer: t => { if (t) t.dead = true; } });
  const adv = ms => { now += ms; for (const t of timers) if (!t.dead && t.at <= now) { t.dead = true; t.fn(); } };
  const d = (id, x, y, type = 'touch', button = 0) => a.down({ id, x, y, type, button, t: now });
  const m = (id, x, y, type = 'touch', buttons = 1) => a.move({ id, x, y, type, buttons, t: now });
  const u = (id, x, y, type = 'touch', button = 0) => a.up({ id, x, y, type, button, t: now });
  const names = () => ev.map(e => e.n);
  return { a, ev, adv, d, m, u, names, get now() { return now; } };
}
const has = (r, n) => r.names().includes(n);
const count = (r, n) => r.names().filter(x => x === n).length;

console.log('Hand tool, touch');
{ const r = rig(); r.d(1, 50, 50); r.adv(90); r.u(1, 52, 51); ok('tap on cat -> tool:tap', r.names().join() === 'tool:tap', r.names().join()); }
{ const r = rig(); r.d(1, 50, 50); r.adv(16); r.m(1, 55, 50); r.adv(16); r.m(1, 58, 50); ok('inside 10px slop: nothing yet', r.ev.length === 0);
  r.adv(16); r.m(1, 62, 50); ok('past slop -> tool:dragstart', r.names().join() === 'tool:dragstart');
  for (let i = 0; i < 10; i++) { r.adv(16); r.m(1, 62 + (i + 1) * 20, 50); } r.adv(8); r.u(1, 262, 50);
  const rel = r.ev.at(-1); ok('rub/drag then release has velocity ~1250px/s', rel.n === 'tool:release' && Math.abs(rel.vx - 1250) < 200 && Math.abs(rel.vy) < 40, JSON.stringify(rel)); ok('drag events delivered', count(r, 'tool:drag') === 10); }
{ const r = rig(); r.d(1, 50, 50); r.adv(460); ok('hold still 450ms -> tool:longpress', r.names().join() === 'tool:longpress');
  r.adv(100); r.u(1, 50, 50); ok('release after long-press is not a tap', r.names().join() === 'tool:longpress,tool:release' && r.ev[1].afterLongPress === true, r.names().join()); }
{ const r = rig(); r.d(1, 50, 50); r.adv(460); r.adv(16); r.m(1, 80, 50); ok('long-press then move -> dragstart flagged afterLongPress (carry)', r.ev.at(-1).n === 'tool:dragstart' && r.ev.at(-1).afterLongPress === true); }
{ const r = rig(); r.d(1, 50, 400); r.adv(16); r.m(1, 50, 405); r.adv(16); r.m(1, 50, 412); r.adv(16); r.m(1, 60, 412); r.adv(16); r.m(1, 80, 412);
  const orbits = r.ev.filter(e => e.n === 'cam:orbit'); ok('drag on empty floor -> cam:orbit', orbits.length === 2, r.names().join());
  ok('re-anchored: first orbit delta excludes the slop travel', orbits[0].dx === 10 && orbits[0].dy === 0, JSON.stringify(orbits[0])); r.adv(16); r.u(1, 80, 412); ok('ends with cam:release', r.ev.at(-1).n === 'cam:release'); ok('no tool events at all', !r.names().some(n => n.startsWith('tool:'))); }
{ const r = rig(); r.d(1, 50, 400); r.adv(120); r.u(1, 51, 401); ok('tap on empty floor -> world:tap (call the cats)', r.names().join() === 'world:tap'); }
{ const r = rig(); r.d(1, 50, 50); r.adv(60); r.u(1, 50, 50); r.adv(140); r.d(1, 55, 52); r.adv(60); r.u(1, 55, 52); ok('double tap = tap, tap, doubletap (never delays the first tap)', r.names().join() === 'tool:tap,tool:tap,doubletap', r.names().join()); }
{ const r = rig(); r.d(1, 50, 50); r.adv(60); r.u(1, 50, 50); r.adv(400); r.d(1, 55, 52); r.adv(60); r.u(1, 55, 52); ok('two slow taps are not a double tap', r.names().join() === 'tool:tap,tool:tap'); }

console.log('Two fingers');
{ const r = rig(); r.d(1, 150, 50); r.adv(80); r.d(2, 250, 50); ok('second finger while pending: no tool event leaked', r.ev.length === 0);
  for (let i = 1; i <= 6; i++) { r.adv(16); r.m(1, 150 - i * 6, 50); r.m(2, 250 + i * 6, 50); r.a.frame(); }
  ok('pinch -> cam:zoom with ratio > 1', has(r, 'cam:zoom') && r.ev.filter(e => e.n === 'cam:zoom').every(e => e.ratio > 1)); ok('pure pinch produces no orbit (centroid still)', !has(r, 'cam:orbit'), r.names().join());
  r.u(2, 286, 50); r.adv(16); r.m(1, 60, 60); r.adv(16); r.m(1, 20, 90); r.u(1, 20, 90);
  ok('remaining finger is dead: no tap, no drag, no orbit after pinch', !has(r, 'tool:tap') && !has(r, 'tool:drag') && !has(r, 'world:tap') && !has(r, 'tool:dragstart') && r.a.state === 'idle', r.names().join()); }
{ const r = rig(); r.d(1, 150, 300); r.adv(30); r.d(2, 250, 300); for (let i = 1; i <= 6; i++) { r.adv(16); r.m(1, 150 + i * 8, 300); r.m(2, 250 + i * 8, 300); r.a.frame(); }
  ok('two-finger drag -> cam:orbit, no zoom (distance constant)', has(r, 'cam:orbit') && !has(r, 'cam:zoom'), r.names().join()); }
{ const r = rig(); r.d(1, 150, 50); r.adv(16); r.m(1, 170, 50); r.adv(16); r.m(1, 190, 50); ok('petting in progress', has(r, 'tool:dragstart'));
  r.adv(16); r.d(2, 300, 300); ok('second finger mid-pet -> tool:cancel (not release)', r.ev.at(-1).n === 'tool:cancel' && !has(r, 'tool:release')); r.u(1, 190, 50); r.u(2, 300, 300); ok('back to idle', r.a.state === 'idle'); }
{ const r = rig(); r.d(1, 100, 300); r.d(2, 200, 300); r.d(3, 300, 300); r.adv(16); r.m(3, 320, 340); r.u(3, 320, 340); ok('third finger ignored, still a camera gesture', r.a.state === 'cam2'); r.u(1, 100, 300); r.u(2, 200, 300); ok('idle after all lift', r.a.state === 'idle'); }

{ // the trap R7 avoids: evaluate after EACH finger's event instead of once per frame
  const r = rig(); r.d(1, 150, 300); r.adv(30); r.d(2, 250, 300); for (let i = 1; i <= 6; i++) { r.adv(16); r.m(1, 150 + i * 8, 300); r.a.frame(); r.m(2, 250 + i * 8, 300); r.a.frame(); }
  const z = r.ev.filter(e => e.n === 'cam:zoom'); console.log('  note per-event evaluation of the same parallel drag emits', z.length, 'spurious zoom events, ratios', z.slice(0, 4).map(e => e.ratio.toFixed(3)).join(' '), '...'); }
console.log('Laser (immediate) tool');
{ const r = rig({ tool: 'laser' }); r.d(1, 200, 300); ok('laser on at pointerdown, no slop wait', r.names().join() === 'tool:down'); r.adv(16); r.m(1, 203, 300); ok('sub-slop motion still moves the dot', r.ev.at(-1).n === 'tool:drag'); r.adv(16); r.u(1, 203, 300); ok('lift -> tool:release (dot off)', r.ev.at(-1).n === 'tool:release'); ok('no tap', !has(r, 'tool:tap')); }
{ const r = rig({ tool: 'laser' }); r.d(1, 200, 300); r.adv(40); r.d(2, 260, 300); ok('second finger -> laser cancelled, camera takes over', r.names().join() === 'tool:down,tool:cancel' && r.a.state === 'cam2'); }

console.log('Treats (taps-only) tool');
{ const r = rig({ tool: 'treats' }); r.d(1, 200, 300); r.adv(80); r.u(1, 201, 300); ok('tap -> tool:tap (drop a treat)', r.names().join() === 'tool:tap'); }
{ const r = rig({ tool: 'treats' }); r.d(1, 200, 300); r.adv(16); r.m(1, 215, 300); r.adv(16); r.m(1, 240, 300); r.adv(16); r.u(1, 240, 300); ok('one-finger drag falls through to the camera, no treat dropped', has(r, 'cam:orbit') && !r.names().some(n => n.startsWith('tool:')), r.names().join()); }
{ const r = rig({ tool: 'treats' }); r.d(1, 200, 300); r.adv(460); ok('hold -> tool:longpress (shake the bag)', r.names().join() === 'tool:longpress'); r.adv(600); r.u(1, 200, 300); ok('lift ends the shake', r.ev.at(-1).n === 'tool:release'); }
console.log('Mouse');
{ const r = rig(); r.a.move({ id: 9, x: 10, y: 10, type: 'mouse', buttons: 0, t: 0 }); ok('hover -> tool:hover', r.names().join() === 'tool:hover'); }
{ const r = rig(); r.d(9, 300, 50, 'mouse', 2); r.adv(16); r.m(9, 302, 50, 'mouse', 2); ok('right button inside 4px slop: nothing', r.ev.length === 0); r.adv(16); r.m(9, 310, 50, 'mouse', 2); r.adv(16); r.m(9, 330, 50, 'mouse', 2); ok('right-drag over a cat still orbits', r.ev.at(-1).n === 'cam:orbit' && r.ev.at(-1).dx === 20); r.u(9, 330, 50, 'mouse', 2); ok('no tool events', !r.names().some(n => n.startsWith('tool:'))); }
{ const r = rig(); r.d(9, 300, 50, 'mouse', 2); r.adv(100); r.u(9, 300, 50, 'mouse', 2); ok('right-click without drag does nothing', r.ev.length === 0, r.names().join()); }
{ const r = rig(); r.d(9, 300, 150, 'mouse', 0); r.adv(16); r.m(9, 320, 150, 'mouse', 1); ok('mouse drag starts after 4px', has(r, 'tool:dragstart')); r.adv(16); r.m(9, 340, 150, 'mouse', 0); ok('buttons==0 while dragging -> cancel (button was released outside the frame)', r.ev.at(-1).n === 'tool:cancel' && r.a.state === 'idle'); }

console.log('Cancel paths');
{ const r = rig({ tool: 'throw' }); r.d(1, 200, 300); r.adv(16); r.m(1, 230, 300); r.adv(16); r.m(1, 290, 300); r.a.cancel({ id: 1 }); ok('pointercancel mid-flick -> tool:cancel, never tool:release', r.ev.at(-1).n === 'tool:cancel' && !has(r, 'tool:release')); }
{ const r = rig({ tool: 'throw' }); r.d(1, 200, 300); r.adv(16); r.m(1, 230, 300); r.a.cancel(); ok('blur / visibilitychange -> everything cancelled', r.ev.at(-1).n === 'tool:cancel' && r.a.state === 'idle'); }

console.log('Flick velocity');
{ const s = []; let t = 0, x = 0; for (let i = 0; i < 12; i++) { s.push({ t, x, y: 0 }); t += 16; x += 24; } const v = releaseVelocity(s, t - 16 + 4); ok('steady 1500 px/s flick reads 1500 +-10%', Math.abs(v.vx - 1500) < 150 && Math.abs(v.vy) < 5, JSON.stringify(v)); }
{ const s = []; let t = 0, x = 0; for (let i = 0; i < 12; i++) { s.push({ t, x, y: 0 }); t += 16; x += 24; } const v = releaseVelocity(s, t - 16 + 70); ok('parked 70 ms before release -> zero (drop, not throw)', v.vx === 0 && v.vy === 0); }
{ const s = []; let t = 0, x = 0; for (let i = 0; i < 10; i++) { s.push({ t, x, y: 0 }); t += 16; x += 24; } s.push({ t, x: x - 24 + 9, y: 12 }); const v = releaseVelocity(s, t + 2); const ang = Math.atan2(v.vy, v.vx) * 180 / Math.PI; ok('lift hook on the last sample bends direction < 8 deg', Math.abs(ang) < 8, 'angle ' + ang.toFixed(1)); }

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
