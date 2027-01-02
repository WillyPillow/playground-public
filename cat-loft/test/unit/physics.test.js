import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLayout } from '../../src/sim/world/layout.js';
import { World } from '../../src/sim/world/world.js';
import { ToyBox, MAX_THROWABLES, MAX_TREATS } from '../../src/sim/toys/toys.js';
import { Emitter } from '../../src/core/events.js';
import { Rng } from '../../src/core/rng.js';

function makeStub() {
  const world = new World(createLayout());
  const sim = { world, bus: new Emitter(), time: 0 };
  sim.toys = new ToyBox(sim);
  sim.step = (dt) => {
    sim.time += dt;
    sim.toys.update(dt);
  };
  return sim;
}

function assertInside(sim, toy, label) {
  const { width, depth, height } = sim.world.room;
  const p = toy.pos;
  assert.ok(Number.isFinite(p.x + p.y + p.z), `${label}: NaN`);
  const e = 1e-6;
  assert.ok(Math.abs(p.x) <= width / 2 - toy.radius + e && Math.abs(p.z) <= depth / 2 - toy.radius + e, `${label}: left the room at ${p.x}, ${p.z}`);
  assert.ok(p.y >= toy.radius - e && p.y <= height - toy.radius + e, `${label}: y ${p.y}`);
}

function assertNotInSolid(sim, toy, label) {
  const p = toy.pos;
  const m = toy.radius * 0.5;
  for (const s of sim.world.solids) {
    const inside = p.x > s.minX + m && p.x < s.maxX - m && p.y > s.minY + m && p.y < s.maxY - m && p.z > s.minZ + m && p.z < s.maxZ - m;
    assert.ok(!inside, `${label}: sunk into ${s.id}`);
    const centreIn = p.x > s.minX && p.x < s.maxX && p.y > s.minY && p.y < s.maxY && p.z > s.minZ && p.z < s.maxZ;
    assert.ok(!centreIn, `${label}: centre inside ${s.id}`);
  }
}

test('toys thrown hard in many directions stay in the room, never sink into a solid, and come to rest', () => {
  const rng = new Rng(11);
  for (const kind of ['ball', 'yarn', 'mouse']) {
    for (let n = 0; n < 40; n++) {
      const sim = makeStub();
      const a = rng.range(0, Math.PI * 2);
      const el = rng.range(-0.3, 1.2);
      const sp = rng.range(4, 14);
      const from = { x: rng.range(-0.5, 1), y: rng.range(0.3, 1.6), z: rng.range(0, 1.2) };
      const toy = sim.toys.spawn(kind, from, { x: Math.sin(a) * Math.cos(el) * sp, y: Math.sin(el) * sp, z: Math.cos(a) * Math.cos(el) * sp });
      const dt = n % 2 ? 1 / 60 : 1 / 30;
      for (let i = 0; i < 40 / dt && !toy.resting; i++) {
        sim.step(dt);
        assertInside(sim, toy, `${kind} #${n}`);
        assertNotInSolid(sim, toy, `${kind} #${n}`);
      }
      assert.ok(toy.resting, `${kind} #${n} never came to rest (speed ${Math.hypot(toy.vel.x, toy.vel.y, toy.vel.z)})`);
      assert.ok(Math.abs(Math.hypot(toy.rot.x, toy.rot.y, toy.rot.z, toy.rot.w) - 1) < 1e-6);
    }
  }
});

test('a ball bounces (toy:bounce, toy:jingle) and rolls further than yarn', () => {
  const sim = makeStub();
  const seen = {};
  sim.bus.on('*', (type) => (seen[type] = (seen[type] || 0) + 1));
  const ball = sim.toys.spawn('ball', { x: -0.8, y: 1, z: 0.4 }, { x: 1.2, y: 0, z: 0 });
  const yarn = sim.toys.spawn('yarn', { x: -0.8, y: 1, z: 0.8 }, { x: 1.2, y: 0, z: 0 });
  for (let i = 0; i < 60 * 20; i++) sim.step(1 / 60);
  assert.ok(seen['toy:bounce'] >= 2 && seen['toy:jingle'] >= 1);
  assert.ok(ball.resting && yarn.resting);
  assert.ok(ball.pos.x - -0.8 > (yarn.pos.x - -0.8) * 1.5, `ball ${ball.pos.x} yarn ${yarn.pos.x}`);
});

test('a prop pushed off a table falls to the floor and emits prop:fall then prop:land', () => {
  const sim = makeStub();
  const events = [];
  sim.bus.on('*', (type, p) => type.startsWith('prop:') && events.push([type, p]));
  const mug = sim.toys.items.find((t) => t.id === 'mug1');
  assert.ok(mug && mug.resting && mug.surface === 'sideTable.top');
  for (let i = 0; i < 60; i++) sim.step(1 / 60);
  assert.ok(Math.abs(mug.pos.y - (0.5 + mug.radius)) < 1e-6, 'props stay put until pushed');
  sim.toys.kick(mug, 0.9, 0, 0);
  for (let i = 0; i < 60 * 6; i++) sim.step(1 / 60);
  assert.deepEqual(events.map((e) => e[0]), ['prop:fall', 'prop:land']);
  assert.equal(events[1][1].prop, mug);
  assert.ok(mug.resting && Math.abs(mug.pos.y - mug.radius) < 1e-3 && mug.surface === null);
});

test('limits: six throwables, eight treats', () => {
  const sim = makeStub();
  for (let i = 0; i < 9; i++) sim.toys.spawn('ball', { x: i * 0.1, y: 0.5, z: 0.5 });
  for (let i = 0; i < 12; i++) sim.toys.spawn('treat', { x: i * 0.1, y: 0.5, z: 0.8 });
  assert.equal(sim.toys.items.filter((t) => t.kind === 'ball').length, MAX_THROWABLES);
  assert.equal(sim.toys.items.filter((t) => t.kind === 'treat').length, MAX_TREATS);
});

test('lures: thrill rises with movement and fades when still; the laser is never catchable; held toys are not lures', () => {
  const sim = makeStub();
  sim.toys.setLaser({ x: 0, y: 0, z: 0 });
  for (let i = 0; i < 120; i++) {
    sim.toys.setLaser({ x: Math.sin(i * 0.2) * 0.8, y: 0, z: Math.cos(i * 0.13) * 0.6 });
    sim.step(1 / 60);
  }
  let laser = sim.toys.lures().find((l) => l.kind === 'laser');
  assert.ok(laser && !laser.catchable && laser.thrill > 0.5 && laser.speed > 0.5, `thrill ${laser.thrill}`);
  for (let i = 0; i < 60 * 5; i++) sim.step(1 / 60);
  laser = sim.toys.lures().find((l) => l.kind === 'laser');
  assert.ok(laser.thrill < 0.05 && laser.speed < 0.01, `still thrill ${laser.thrill}`);
  sim.toys.setLaser(null);
  assert.ok(!sim.toys.lures().some((l) => l.kind === 'laser'));

  const mouse = sim.toys.spawn('mouse', { x: 0, y: 0.5, z: 0 }, { x: 2, y: 1, z: 0 });
  sim.step(1 / 60);
  assert.ok(sim.toys.lures().some((l) => l.toy === mouse && l.thrill > 0));
  mouse.heldBy = 'hand';
  assert.ok(!sim.toys.lures().some((l) => l.toy === mouse));
});

test('the wand: the feather hangs below the handle, follows it, and never goes through the floor', () => {
  const sim = makeStub();
  sim.toys.setWand({ x: 0, y: 1.2, z: 0.5 });
  let swish = 0;
  sim.bus.on('wand:swish', () => swish++);
  for (let i = 0; i < 600; i++) {
    const t = i / 60;
    sim.toys.setWand({ x: Math.sin(t * 7) * 1.2, y: 0.5 + Math.sin(t * 3) * 0.45, z: 0.5 + Math.cos(t * 5) * 0.6 });
    sim.step(1 / 60);
    const f = sim.toys.wand.feather.pos;
    assert.ok(Number.isFinite(f.x + f.y + f.z) && f.y >= 0.029);
    const h = sim.toys.wand.handle;
    assert.ok(Math.hypot(f.x - h.x, f.y - h.y, f.z - h.z) < 1.2, 'string stretched');
  }
  assert.ok(swish > 0);
  assert.ok(sim.toys.wand.nodes.length >= 8 && sim.toys.wand.nodes.length <= 10);
  assert.ok(sim.toys.lures().some((l) => l.kind === 'feather'));
});
