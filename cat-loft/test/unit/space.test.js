// Cats sharing space: with each other (bodies touch but never sink into each other) and with walls and furniture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../../src/sim/sim.js';
import { catCapsule, makeCapsule, segSegDistSq } from '../../src/sim/cats/shape.js';
import { pickNapSpot } from '../../src/sim/cats/behaviours/life/sleep.js';

const DT = 1 / 60;
const A = makeCapsule();
const B = makeCapsule();

function quiet(seed = 1) {
  const sim = new Sim({ seed, save: {} });
  sim.director.opening.active = false;
  for (const c of sim.cats) {
    c.brain.enabled = false;
    c.needs.energy = 0.9;
    c.needs.food = 0.9;
  }
  return sim;
}

function run(sim, seconds, each = null) {
  const n = Math.ceil(seconds / DT);
  for (let i = 0; i < n; i++) {
    if (each && each(i * DT) === true) return true;
    sim.update(DT);
  }
  return false;
}

/** Gap between two cats' bodies, m (negative = overlapping). */
function gap(a, b) {
  catCapsule(a, A);
  catCapsule(b, B);
  return Math.sqrt(segSegDistSq(A.ax, A.az, A.bx, A.bz, B.ax, B.az, B.bx, B.bz)) - A.r - B.r;
}

test('two cats sent to the same point end up touching but not overlapping', () => {
  const sim = quiet();
  const [a, b, c] = sim.cats;
  c.place(-2, -1.4, null, 0);
  a.place(-1.2, 0.6, null, 0);
  b.place(1.2, 0.6, null, Math.PI);
  const p = { x: 0, z: 0.4 };
  assert.ok(a.goTo(p));
  assert.ok(b.goTo(p));
  let worst = Infinity;
  run(sim, 8, () => {
    worst = Math.min(worst, gap(a, b));
    return !a.moving && !b.moving;
  });
  run(sim, 1);
  assert.ok(!a.moving && !b.moving, 'both got there');
  assert.ok(worst > -0.04, `never more than 4 cm into each other (worst ${worst.toFixed(3)})`);
  const g = gap(a, b);
  assert.ok(g > -0.03 && g < 0.25, `close together, touching or nearly (${g.toFixed(3)})`);
  assert.ok(Math.min(a.distTo(p), b.distTo(p)) < 0.3, 'one of them is at the point');
});

test('a cat walking toward a sitting cat goes around it without reversing', () => {
  const sim = quiet(2);
  const [a, b, c] = sim.cats;
  c.place(-2, -1.4, null, 0);
  b.place(0, 0.4, null, Math.PI / 2);
  b.setPosture('sit');
  a.place(-1.1, 0.4, null, Math.PI / 2);
  const goal = { x: 1.1, z: 0.42 };
  assert.ok(a.goTo(goal));
  let prev = null;
  let reversals = 0;
  let worst = Infinity;
  let px = a.pos.x;
  let pz = a.pos.z;
  run(sim, 10, () => {
    const dx = a.pos.x - px;
    const dz = a.pos.z - pz;
    const m = Math.hypot(dx, dz);
    if (prev && m > 0.0015 && prev.m > 0.0015 && dx * prev.dx + dz * prev.dz < -0.5 * m * prev.m) reversals++;
    prev = { dx, dz, m };
    px = a.pos.x;
    pz = a.pos.z;
    worst = Math.min(worst, gap(a, b));
    return !a.moving;
  });
  assert.ok(a.arrived, 'got past');
  assert.ok(a.distTo(goal) < 0.2);
  assert.equal(reversals, 0, 'no back-and-forth');
  assert.ok(worst > -0.04, `went round, not through (worst ${worst.toFixed(3)})`);
  assert.ok(Math.hypot(b.pos.x, b.pos.z - 0.4) < 0.03, 'the sitting cat was barely moved');
});

test('a cat will not jump onto a small perch someone already sits on', () => {
  const sim = quiet(3);
  const [a, b, c] = sim.cats;
  c.place(-2, 1.4, null, 0);
  const top = sim.world.surfaceById('catTree.p1');
  const centre = { x: (top.minX + top.maxX) / 2, z: (top.minZ + top.maxZ) / 2 };
  b.place(centre.x, centre.z, top.id, 0);
  b.setPosture('sit');
  a.place(1.2, -0.6, null, 0);
  let landed = false;
  sim.bus.on('cat:land', (e) => {
    if (e.cat === a && a.motor.surface === top) landed = true;
  });
  const ok = a.goTo(centre, { surface: top.id });
  if (ok) run(sim, 10, () => !a.moving);
  assert.ok(!landed, 'never landed on the occupied perch');
  assert.ok(!ok || a.stuck, 'the goTo fails cleanly (no route, or gave up at the take-off point)');
  assert.ok(!a.moving);
  // and with the brain on, it goes and does something else
  a.brain.enabled = true;
  run(sim, 20);
  assert.ok(!landed);
  assert.ok(gap(a, b) > -0.04 || Math.abs(a.pos.y - b.pos.y) > 0.25);
});

test('a sleeping cat in the cubby uses a compact posture inside its walls', () => {
  const sim = quiet(4);
  const [a, b, c] = sim.cats;
  b.place(-2, 1.4, null, 0);
  c.place(-2, -1.4, null, 0);
  const cubby = sim.world.surfaceById('catTree.cubby');
  a.place((cubby.minX + cubby.maxX) / 2, (cubby.minZ + cubby.maxZ) / 2, cubby.id, 0.7);
  run(sim, 0.2);
  a.setPosture('side');
  a.asleep = true;
  run(sim, 3);
  assert.ok(['curl', 'loaf', 'sit'].includes(a.posture), `compact posture (${a.posture})`);
  const walls = sim.world.solids.filter((s) => s.blocksFloor && s.furniture === 'catTree' && s.maxY > a.pos.y + 0.03 && s.minY < a.pos.y + 0.3);
  catCapsule(a, A);
  let worst = 0;
  for (const s of walls) {
    for (let k = 0; k <= 4; k++) {
      const x = A.ax + ((A.bx - A.ax) * k) / 4;
      const z = A.az + ((A.bz - A.az) * k) / 4;
      const ex = Math.max(s.minX - x, 0, x - s.maxX);
      const ez = Math.max(s.minZ - z, 0, z - s.maxZ);
      const p = ex === 0 && ez === 0 ? A.r : A.r - Math.hypot(ex, ez);
      worst = Math.max(worst, p);
    }
  }
  assert.ok(worst <= 0.04, `inside the walls (${worst.toFixed(3)} m into ${walls.length} walls)`);
});

test('a nap beside a friend leaves them touching, not inside each other', () => {
  const sim = quiet(5);
  const [a, b, c] = sim.cats;
  c.place(-2, -1.4, null, 0);
  b.place(0.2, 0.6, null, 0.4);
  b.setPosture('curl');
  b.asleep = true;
  a.place(-1, -0.4, null, 0);
  // a friend's side is the only good place: the spot comes from the real chooser
  let spot = null;
  for (let i = 0; i < 40 && !(spot && spot.friend === b); i++) spot = pickNapSpot(a, sim);
  assert.ok(spot && spot.friend === b, 'a spot beside the friend');
  assert.ok(a.goTo(spot, { surface: spot.surface, fit: 'curl' }));
  run(sim, 10, () => !a.moving);
  a.setPosture('curl');
  a.asleep = true;
  run(sim, 4);
  const g = gap(a, b);
  assert.ok(g > -0.04 && g < 0.2, `touching or close (${g.toFixed(3)})`);
  assert.ok(Math.hypot(b.pos.x - 0.2, b.pos.z - 0.6) < 0.05, 'the sleeper was not shoved');
});

test('a cat does not jump down onto a spot another cat is standing on (the pocket by the sofa arm)', () => {
  // Nimbus stands where the sofa's jump-down lands, in the narrow pocket between the arm and the lamp; Inkwell
  // follows from the seat. Inkwell used to land 3 cm from Nimbus, 20 cm inside it: the landing check answered
  // "clear" because the search for a spot beside the occupant overwrote its answer.
  const sim = quiet(1);
  const [a, b, c] = sim.cats;
  c.place(2, -1.4, null, 0);
  b.place(-2.2, 1.44, null, -0.09);
  b.setPosture('stand');
  a.place(-2.03, 0.77, 'sofa.seat', -0.7);
  a.setPosture('stand');
  assert.ok(a.goTo({ x: -2.08, z: 1.47, surface: null }, { gait: 'walk' }), 'Inkwell has a way down');
  let worst = 0;
  run(sim, 6, () => {
    if (!a.jumping && Math.abs(a.pos.y - b.pos.y) < 0.25) worst = Math.min(worst, gap(a, b));
  });
  assert.ok(worst > -0.06, `bodies ${(-worst * 100).toFixed(1)} cm inside each other`);
});

test('in the box a cat settling for a nap lines up along it instead of circling through the walls', () => {
  const sim = quiet(3);
  const [a, b, c] = sim.cats;
  b.place(-2, 1.4, null, 0);
  c.place(-2, -1.4, null, 0);
  const box = sim.world.surfaceById('box.floor');
  a.place((box.minX + box.maxX) / 2, (box.minZ + box.maxZ) / 2, box.id, 0.6);
  a.needs.energy = 0.2;
  a.brain.enabled = true;
  a.brain.force('sleep');
  const m = a.memory.sleep;
  a.stop();
  m.phase = 'sniff';
  m.t = 0;
  m.spent = false;
  m.knead = 3;
  m.turns = 2;
  const walls = sim.world.solids.filter((s) => s.furniture === 'box' && s.blocksFloor && s.maxY > 0.1);
  let circled = false;
  let worst = 0;
  run(sim, 9, (t) => {
    if (m.phase === 'circle') circled = true;
    if (t < 1.5 || a.jumping) return; // lining up takes a moment
    catCapsule(a, A);
    for (let k = 0; k <= 4; k++) {
      const x = A.ax + ((A.bx - A.ax) * k) / 4;
      const z = A.az + ((A.bz - A.az) * k) / 4;
      for (const s of walls) {
        const ex = Math.max(s.minX - x, 0, x - s.maxX);
        const ez = Math.max(s.minZ - z, 0, z - s.maxZ);
        worst = Math.max(worst, ex === 0 && ez === 0 ? A.r : A.r - Math.hypot(ex, ez));
      }
    }
  });
  assert.ok(!circled, 'no turning round on the spot in the box');
  assert.ok(a.asleep && a.posture === 'loaf', `asleep in a loaf (${a.posture}, asleep ${a.asleep})`);
  assert.ok(Math.abs(Math.cos(a.yaw)) < 0.1, `along the box's long side (yaw ${a.yaw.toFixed(2)})`);
  // a standing cat is a little longer than the box: head and tail over the rim are fine, the body is not
  assert.ok(worst < 0.09, `body ${(worst * 100).toFixed(1)} cm into the box walls`);
});
