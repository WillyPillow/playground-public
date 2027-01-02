// Toys are solid: against each other (swept sphere contacts, piles) and against the cats' torsos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLayout } from '../../src/sim/world/layout.js';
import { World } from '../../src/sim/world/world.js';
import { ToyBox } from '../../src/sim/toys/toys.js';
import { Emitter } from '../../src/core/events.js';
import { Sim } from '../../src/sim/sim.js';
import { DEFAULT_ROSTER } from '../../src/sim/cats/roster.js';
import { catCapsule, makeCapsule, pointSegDistSq } from '../../src/sim/cats/shape.js';

const DT = 1 / 60;
const INKWELL = DEFAULT_ROSTER[1];

function toyBox() {
  const world = new World(createLayout());
  const sim = { world, bus: new Emitter(), time: 0 };
  sim.toys = new ToyBox(sim);
  sim.step = (dt) => {
    sim.time += dt;
    sim.toys.update(dt);
  };
  return sim;
}

function solo({ brain = false, x = 0.3, z = 0.4, surface = null, yaw = 0 } = {}) {
  const sim = new Sim({ seed: 3, roster: [INKWELL] });
  const cat = sim.cats[0];
  sim.director.opening.active = false;
  cat.place(x, z, surface, yaw);
  cat.setPosture('stand');
  cat.brain.enabled = brain;
  cat.needs.energy = 0.9;
  cat.needs.food = 0.5;
  return { sim, cat };
}

const gap = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y, a.pos.z - b.pos.z) - a.radius - b.radius;

const cap = makeCapsule();
const q = { x: 0, z: 0, s: 0, t: 0 };
/** How deep a toy is inside a cat's torso (negative: clear of it). */
function depthInCat(cat, t) {
  catCapsule(cat, cap, 'torso');
  if (t.pos.y + t.radius < cap.y0 + 0.005 || t.pos.y - t.radius > cap.y1) return -1;
  return cap.r + t.radius - Math.sqrt(pointSegDistSq(t.pos.x, t.pos.z, cap.ax, cap.az, cap.bx, cap.bz, q));
}

test('two balls thrown at each other bounce apart and both come to rest without overlapping', () => {
  const sim = toyBox();
  const bounces = [];
  sim.bus.on('toy:bounce', (e) => bounces.push(e));
  const a = sim.toys.spawn('ball', { x: -0.4, y: 0.04, z: 0.5 }, { x: 5, y: 0, z: 0 });
  const b = sim.toys.spawn('ball', { x: 1.0, y: 0.04, z: 0.5 }, { x: -5, y: 0, z: 0 });
  let worst = 0;
  let reversed = false;
  for (let i = 0; i < 60 * 25; i++) {
    sim.step(DT);
    worst = Math.max(worst, -gap(a, b));
    if (a.vel.x < -0.5 && b.vel.x > 0.5) reversed = true;
  }
  assert.ok(reversed, 'they bounced apart');
  assert.ok(worst < 0.003, `never more than 3 mm inside each other (${worst.toFixed(4)})`);
  assert.ok(bounces.some((e) => e.on === 'toy'), 'the knock is reported');
  assert.ok(a.resting && b.resting, 'both come to rest');
  assert.ok(gap(a, b) > -0.002);
});

test('toys thrown at each other at 14 m/s do not pass through', () => {
  for (const [ka, kb] of [['ball', 'ball'], ['ball', 'treat'], ['treat', 'mouse']]) {
    const sim = toyBox();
    const a = sim.toys.spawn(ka, { x: -0.6, y: 0.6, z: 0.5 }, { x: 14, y: 0, z: 0 });
    const b = sim.toys.spawn(kb, { x: 1.2, y: 0.6, z: 0.5 }, { x: -14, y: 0, z: 0 });
    let crossed = false;
    let met = false;
    for (let i = 0; i < 30 && !met; i++) {
      sim.step(DT);
      met = a.vel.x < 12 || b.vel.x > -12;
      if (!met && a.pos.x > b.pos.x) crossed = true;
    }
    assert.ok(met && !crossed, `${ka} and ${kb} met instead of tunnelling`);
  }
});

test('a pile of six treats settles without overlap or jitter', () => {
  const sim = toyBox();
  const treats = [];
  const offs = [[0, 0], [0.004, 0.002], [-0.003, 0.005], [0.006, -0.004], [-0.005, -0.006], [0.001, 0.008]];
  for (let i = 0; i < 6; i++) treats.push(sim.toys.spawn('treat', { x: 0.3 + offs[i][0], y: 0.25 + i * 0.05, z: 0.5 + offs[i][1] }));
  for (let i = 0; i < 60 * 6; i++) sim.step(DT);
  for (const t of treats) assert.ok(t.resting, `${t.id} at rest`);
  for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) assert.ok(gap(treats[i], treats[j]) > -0.003, `${treats[i].id}/${treats[j].id} overlap ${(-gap(treats[i], treats[j])).toFixed(4)}`);
  const snap = JSON.stringify(treats.map((t) => [t.pos.x, t.pos.y, t.pos.z]));
  const bounces = [];
  sim.bus.on('toy:bounce', (e) => bounces.push(e));
  for (let i = 0; i < 60 * 3; i++) sim.step(DT);
  assert.equal(JSON.stringify(treats.map((t) => [t.pos.x, t.pos.y, t.pos.z])), snap, 'not a twitch');
  assert.equal(bounces.length, 0);
  // and when the one underneath is taken, whatever lay on it falls
  const top = treats.find((t) => t._on);
  if (top) {
    sim.toys.remove(top._on);
    sim.step(DT);
    assert.ok(!top.resting, 'its support went, so it falls');
  }
});

test('a ball rolled at a standing cat bounces off it', () => {
  const { sim, cat } = solo();
  const bounces = [];
  sim.bus.on('toy:bounce', (e) => bounces.push(e));
  sim.update(DT);
  const ball = sim.throwToy('ball', { x: cat.pos.x + 1.2, y: 0.05, z: cat.pos.z + 0.02 }, { x: -3, y: 0, z: 0 });
  let came = false;
  let worst = -1;
  for (let i = 0; i < 60 * 2; i++) {
    sim.update(DT);
    worst = Math.max(worst, depthInCat(cat, ball));
    if (ball.vel.x > 0.2) came = true;
  }
  assert.ok(came, 'it came back off the cat');
  assert.ok(ball.pos.x > cat.pos.x, 'and never went through');
  assert.ok(worst < 0.02, `at most 2 cm into the fur (${worst.toFixed(3)})`);
  assert.ok(bounces.some((e) => e.on === 'soft' && e.cat === cat), 'a soft bounce, off this cat');
});

test('a cat walking over a resting yarn ball pushes it along instead of swallowing it', () => {
  const { sim, cat } = solo({ x: 0.3, z: -0.2, yaw: 0 });
  const yarn = sim.throwToy('yarn', { x: 0.3, y: 0.06, z: 0.4 }, { x: 0, y: 0, z: 0 });
  for (let i = 0; i < 60; i++) sim.update(DT);
  assert.ok(yarn.resting);
  const z0 = yarn.pos.z;
  assert.ok(cat.goTo({ x: 0.3, z: 1.2 }, { gait: 'walk' }));
  let worst = -1;
  for (let i = 0; i < 60 * 6; i++) {
    sim.update(DT);
    worst = Math.max(worst, depthInCat(cat, yarn));
  }
  assert.ok(worst < 0.02, `never inside the cat (${worst.toFixed(3)})`);
  assert.ok(yarn.pos.z > z0 + 0.3, `pushed along (${z0.toFixed(2)} -> ${yarn.pos.z.toFixed(2)})`);
  assert.ok(yarn.pos.z > cat.pos.z, 'and it stays ahead of the cat');
});

test('a cat walking past the mug on the sideboard slides it but never pushes it off; a paw does', () => {
  const { sim, cat } = solo({ x: 0.85, z: -1.95, surface: 'sideboard.top', yaw: Math.PI / 2 });
  const mug = sim.toys.items.find((t) => t.id === 'mug2');
  const falls = [];
  sim.bus.on('prop:fall', (e) => falls.push(e));
  const start = { x: mug.pos.x, z: mug.pos.z };
  let worst = -1;
  for (const x of [1.75, 0.85, 1.75]) {
    assert.ok(cat.goTo({ x, z: -1.95 }, { gait: 'walk', surface: 'sideboard.top' }), 'a route along the top');
    for (let i = 0; i < 60 * 5; i++) {
      sim.update(DT);
      worst = Math.max(worst, depthInCat(cat, mug));
    }
  }
  assert.equal(falls.length, 0, 'it stays up');
  assert.ok(!mug.fallen && Math.abs(mug.pos.y - (0.72 + mug.radius)) < 0.005, 'still standing on the top');
  assert.ok(Math.hypot(mug.pos.x - start.x, mug.pos.z - start.z) > 0.01, 'slid aside');
  assert.ok(worst < 0.02, `the cat walks past it, not through it (${worst.toFixed(3)})`);
  // a deliberate tap still sends it over the edge
  cat.place(mug.pos.x, -1.98, 'sideboard.top', 0);
  sim.update(DT);
  sim.toys.kick(mug, 0, 0.25, 1.4, cat);
  for (let i = 0; i < 60 * 2; i++) sim.update(DT);
  assert.equal(falls.length, 1, 'knocked off');
  assert.equal(falls[0].cat, cat);
});

test('a cat still eats a dropped treat', () => {
  const { sim, cat } = solo({ brain: true });
  cat.needs.food = 0.3;
  const bites = [];
  sim.bus.on('cat:bite', (e) => bites.push(e));
  for (let i = 0; i < 30; i++) sim.update(DT);
  sim.setTool('treat');
  for (let i = 0; i < 90; i++) sim.update(DT);
  sim.setHand({ x: 0.8, y: 0.3, z: 1.0 });
  const treat = sim.dropTreat({ x: 0.8, y: 0.4, z: 1.0 });
  let worst = -1;
  for (let i = 0; i < 60 * 15 && !bites.length; i++) {
    sim.update(DT);
    if (!treat.removed) worst = Math.max(worst, depthInCat(cat, treat));
  }
  assert.ok(bites.some((e) => e.cat === cat), 'ate it');
  assert.ok(treat.removed, 'that one');
  assert.ok(worst < 0.02, `the treat stays under its mouth, not under its chest (${worst.toFixed(3)})`);
});

test('a cat still catches and carries the mouse', () => {
  const { sim, cat } = solo({ brain: true });
  const seen = { catch: 0 };
  sim.bus.on('cat:catch', () => seen.catch++);
  let carried = false;
  let next = 0;
  for (let i = 0; i < 60 * 150 && !carried; i++) {
    const t = i * DT;
    cat.needs.energy = Math.max(cat.needs.energy, 0.8);
    if (t >= next && !cat.carrying) {
      next = t + 5;
      const a = t * 1.7;
      sim.throwToy('mouse', { x: cat.pos.x + 0.9, y: 0.15, z: cat.pos.z + 0.6 }, { x: Math.sin(a) * 1.2, y: 0.3, z: Math.cos(a) * 1.2 });
    }
    sim.update(DT);
    if (cat.carrying && cat.carrying.kind === 'mouse') carried = true;
  }
  assert.ok(seen.catch >= 1 && carried, 'caught and carried');
});

test('two props pressed together against the edge of a shelf come apart and stay on it, even with no cat about', () => {
  const sim = toyBox();
  const items = sim.toys.items;
  const pot = items.find((t) => t.id === 'pot');
  const mug = items.find((t) => t.id === 'mug2');
  assert.ok(pot && mug && pot.home === mug.home, 'two props on one top');
  const surf = sim.world.surfaceById(mug.home);
  for (let i = 0; i < 30; i++) sim.step(DT);
  // left as a cat's body left them (overlap on throw seed 9): mug held at the far edge, pot pressed into it
  mug.pos.x = surf.maxX - mug.radius;
  mug.pos.z = -1.788;
  pot.pos.x = mug.pos.x - 0.044;
  pot.pos.z = -1.833;
  assert.ok(gap(pot, mug) < -0.03, 'set up inside each other');
  pot._slid = sim.toys._stepNo + 1; // the cat pushed it in this step, and leaves
  for (let i = 0; i < 60; i++) sim.step(DT);
  assert.ok(gap(pot, mug) > -0.002, `apart (${gap(pot, mug).toFixed(3)})`);
  for (const t of [pot, mug]) {
    assert.ok(!t.fallen && t.resting, `${t.id} still at rest on the top`);
    assert.ok(t.pos.x <= surf.maxX - t.radius + 1e-6 && t.pos.z >= surf.minZ + t.radius - 1e-6 && t.pos.z <= surf.maxZ - t.radius + 1e-6, `${t.id} within the top`);
  }
});

test('a yarn ball a cat walks into, pressed against the remote on the floor, pushes the remote on instead of staying inside the cat', () => {
  const { sim, cat } = solo({ x: 0.3, z: -0.2, yaw: 0 });
  const remote = sim.toys.items.find((t) => t.id === 'remote');
  // the remote has been knocked to the floor earlier: a loose thing lying there
  remote.fallen = true;
  remote.landed = true;
  remote.surface = null;
  remote.resting = false;
  remote.pos.x = 0.3;
  remote.pos.y = remote.radius;
  remote.pos.z = 0.62;
  const yarn = sim.throwToy('yarn', { x: 0.3, y: 0.06, z: 0.62 - remote.radius - 0.056 }, { x: 0, y: 0, z: 0 });
  for (let i = 0; i < 60; i++) sim.update(DT);
  assert.ok(yarn.resting && remote.resting, 'both lying still, touching');
  const r0 = remote.pos.z;
  assert.ok(cat.goTo({ x: 0.3, z: 1.4 }, { gait: 'walk' }));
  let worst = -1;
  for (let i = 0; i < 60 * 5; i++) {
    sim.update(DT);
    worst = Math.max(worst, depthInCat(cat, yarn));
  }
  assert.ok(worst < 0.02, `the yarn never stays inside the cat (${worst.toFixed(3)})`);
  assert.ok(remote.pos.z > r0 + 0.1, `the remote is pushed on (${r0.toFixed(2)} -> ${remote.pos.z.toFixed(2)})`);
});

test('a cat flopping onto its side over a mug in the corner of the sideboard knocks it off instead of lying in it', () => {
  const { sim, cat } = solo({ x: 1.7, z: -1.93, surface: 'sideboard.top', yaw: -Math.PI / 2 });
  const mug = sim.toys.items.find((t) => t.id === 'mug2');
  const top = sim.world.surfaceById('sideboard.top');
  sim.toys.slide(mug, top.maxX - mug.radius - mug.pos.x, top.maxZ - mug.radius - mug.pos.z);
  const falls = [];
  sim.bus.on('prop:fall', (e) => falls.push(e));
  for (let i = 0; i < 10; i++) sim.update(DT);
  cat.setPosture('side');
  cat.asleep = true;
  for (let i = 0; i < 60; i++) sim.update(DT);
  assert.ok(depthInCat(cat, mug) < 0.02, `not inside the lying cat (${depthInCat(cat, mug).toFixed(3)})`);
  assert.equal(falls.length, 1, 'over the edge');
  assert.equal(falls[0].cat, cat, 'and the cat gets the blame');
});
