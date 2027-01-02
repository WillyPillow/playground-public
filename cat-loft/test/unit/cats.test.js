import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../../src/sim/sim.js';
import { DEFAULT_ROSTER } from '../../src/sim/cats/roster.js';
import { BEHAVIOURS, PLAY, LIFE } from '../../src/sim/cats/behaviours/index.js';
import { FRIENDSHIP_LEVELS } from '../../src/sim/cats/cat.js';
import { GAITS } from '../../src/sim/cats/motor.js';
import { SPOT_NAMES } from '../../src/sim/types.js';
import { checkCat, checkToys } from '../../tools/lib/sim-invariants.mjs';
import { makeRobot } from '../../tools/lib/robot-player.mjs';

const DT = 1 / 60;
const MID = { x: 0.3, z: 0.4 };

/** One cat, driven by hand (brain off), standing in the middle of the floor. */
function soloSim(seed = 1) {
  const sim = new Sim({ seed, roster: [DEFAULT_ROSTER[1]] });
  const cat = sim.cats[0];
  cat.brain.enabled = false;
  cat.place(MID.x, MID.z, null, 0);
  cat.setPosture('stand');
  return { sim, cat };
}

function run(sim, seconds, until = null) {
  const n = Math.ceil(seconds / DT);
  for (let i = 0; i < n; i++) {
    sim.update(DT);
    for (const cat of sim.cats) {
      const bad = checkCat(sim, cat);
      assert.equal(bad, null, `${cat.name} at t=${sim.time.toFixed(2)}: ${bad}`);
    }
    if (until && until()) return true;
  }
  return !until;
}

test('roster: three cats with complete genomes and personalities', () => {
  assert.deepEqual(DEFAULT_ROSTER.map((r) => r.genome.name), ['Apricot', 'Inkwell', 'Nimbus']);
  for (const r of DEFAULT_ROSTER) {
    for (const k of ['playful', 'energy', 'bold', 'cuddly', 'mischief', 'foodie', 'chatty', 'social']) assert.ok(r.personality[k] >= 0 && r.personality[k] <= 1, `${r.genome.id}.${k}`);
    assert.ok(r.genome.coat && r.genome.coat.base && r.archetype);
  }
  assert.equal(BEHAVIOURS.length, PLAY.length + LIFE.length);
  for (const name of ['idle', 'wander', 'sleep', 'eat', 'chase', 'petted']) assert.ok(BEHAVIOURS.some((b) => b.name === name), name);
});

test('goTo reaches floor targets and every spot, at every gait', () => {
  const { sim, cat } = soloSim();
  const targets = [{ x: -1.2, z: 1.0 }, { x: 1.9, z: -1.0 }, { x: -1.5, z: -1.2 }, { x: 2.0, z: 0.8 }, { x: 0, z: 2.0 }];
  const gaits = Object.keys(GAITS);
  targets.forEach((target, i) => {
    assert.ok(cat.goTo(target, { gait: gaits[i % gaits.length] }), `route to ${JSON.stringify(target)}`);
    assert.ok(run(sim, 40, () => !cat.moving), 'timed out');
    assert.ok(cat.arrived && !cat.stuck, `did not arrive at ${JSON.stringify(target)}`);
    assert.ok(cat.distTo(target) < 0.2, `ended ${cat.distTo(target)} away`);
  });
  for (const name of SPOT_NAMES) {
    const spot = sim.world.spots[name];
    assert.ok(cat.goTo(spot, { gait: 'trot' }), `route to spot ${name}`);
    assert.ok(run(sim, 40, () => !cat.moving), `timed out going to ${name}`);
    assert.ok(cat.arrived, `did not arrive at ${name}`);
    assert.ok(cat.distTo(spot) < 0.2, `spot ${name}: ended ${cat.distTo(spot)} away`);
    run(sim, 1);
    assert.ok(Math.abs(Math.atan2(Math.sin(cat.yaw - spot.yaw), Math.cos(cat.yaw - spot.yaw))) < 0.05, `faces the spot's yaw at ${name}`);
    assert.equal((cat.surface && cat.surface.id) ?? null, spot.surface ?? null, `surface at ${name}`);
  }
});

test('gait speeds: pose.speed is the true ground speed and matches the gait', () => {
  for (const gait of Object.keys(GAITS)) {
    const { sim, cat } = soloSim();
    cat.place(-1.4, 0.9, null, Math.PI / 2);
    cat.goTo({ x: 1.6, z: 0.9 }, { gait });
    let top = 0;
    let prev = { x: cat.pos.x, z: cat.pos.z };
    run(sim, 3, () => {
      const real = Math.hypot(cat.pos.x - prev.x, cat.pos.z - prev.z) / DT;
      assert.ok(Math.abs(real - cat.pose.speed) < 1e-6, 'pose.speed differs from the real ground speed');
      prev = { x: cat.pos.x, z: cat.pos.z };
      top = Math.max(top, cat.pose.speed);
      return !cat.moving;
    });
    assert.ok(Math.abs(top - GAITS[gait]) < 0.05 * GAITS[gait] + 0.02, `${gait}: top speed ${top}`);
  }
});

test('jumping onto and off every surface works', () => {
  const { sim, cat } = soloSim();
  let jumps = 0;
  sim.bus.on('cat:jump', () => jumps++);
  let lands = 0;
  sim.bus.on('cat:land', () => lands++);
  for (const s of sim.world.surfaces) {
    const centre = { x: (s.minX + s.maxX) / 2, z: (s.minZ + s.maxZ) / 2 };
    assert.ok(cat.goTo(centre, { surface: s.id }), `no route to ${s.id}`);
    assert.ok(run(sim, 60, () => !cat.moving), `timed out going to ${s.id}`);
    assert.ok(cat.arrived, `did not arrive on ${s.id} (stuck: ${cat.stuck})`);
    assert.equal(cat.surface && cat.surface.id, s.id, `not on ${s.id}`);
    assert.ok(Math.abs(cat.pos.y - s.y) < 1e-6);
    cat.setPosture('sit');
    run(sim, 0.5);
    assert.ok(cat.goTo(MID), `no route back from ${s.id}`);
    assert.ok(run(sim, 60, () => !cat.moving), `timed out coming back from ${s.id}`);
    assert.ok(cat.arrived && cat.distTo(MID) < 0.2 && cat.pos.y < 0.01, `did not get back from ${s.id}`);
    assert.equal(cat.posture, 'stand');
  }
  assert.ok(jumps >= sim.world.surfaces.length && jumps === lands);
});

test('jumpTo and pounceAt: phases, events, landing', () => {
  const { sim, cat } = soloSim();
  const phases = [];
  cat.setPosture('sit');
  assert.ok(cat.jumpTo({ x: -1.75, z: 0.35 }, { surface: 'sofa.seat' }) === false, 'too far to jump');
  cat.place(-1.2, 0.35, null, 0);
  cat.setPosture('sit');
  assert.ok(cat.jumpTo({ x: -1.85, z: 0.35 }, { surface: 'sofa.seat' }));
  run(sim, 3, () => {
    if (cat.pose.jump && phases[phases.length - 1] !== cat.pose.jump.phase) phases.push(cat.pose.jump.phase);
    return !cat.jumping;
  });
  assert.deepEqual(phases, ['prep', 'air', 'land']);
  assert.equal(cat.surface.id, 'sofa.seat');
  assert.equal(cat.pose.jump, null);

  cat.place(0, 0.4, null, 0);
  let pounces = 0;
  sim.bus.on('cat:jump', (e) => e.style === 'pounce' && pounces++);
  assert.ok(cat.pounceAt({ x: 0.9, z: 0.4 }));
  assert.ok(!cat.pounceAt({ x: 0.9, z: 0.4 }), 'already jumping');
  run(sim, 2, () => !cat.jumping);
  assert.ok(Math.hypot(cat.pos.x - 0.9, cat.pos.z - 0.4) < 1e-6 && cat.pos.y === 0 && pounces === 1);
  assert.ok(!cat.pounceAt({ x: -2.0, z: 0.4 }), 'beyond pounce range');
});

test('actions, postures, vocal rate limit', () => {
  const { sim, cat } = soloSim();
  assert.ok(cat.play('yawn'));
  assert.equal(cat.action, 'yawn');
  run(sim, 1);
  assert.ok(cat.pose.action.t > 0.4 && cat.pose.action.t < 0.8);
  run(sim, 1);
  assert.equal(cat.action, null);
  assert.ok(cat.actionDone && cat.pose.action === null);
  cat.play('groom', { duration: 1 });
  run(sim, 0.5);
  assert.ok(Math.abs(cat.pose.action.t - 0.5) < 0.03, 'loop t is seconds');
  run(sim, 0.6);
  assert.equal(cat.action, null);
  assert.equal(cat.play('moonwalk'), false);
  let vocals = 0;
  sim.bus.on('cat:vocal', () => vocals++);
  assert.ok(cat.say('meow'));
  assert.ok(!cat.say('meow'));
  assert.equal(vocals, 1);
  assert.equal(cat.action, 'meow');
  // sitting cats stand up before walking
  cat.setPosture('loaf');
  const start = { ...cat.pos };
  cat.goTo({ x: 1.2, z: 1.0 });
  run(sim, 0.3);
  assert.ok(Math.hypot(cat.pos.x - start.x, cat.pos.z - start.z) < 1e-9 && cat.posture === 'stand', 'still getting up');
  run(sim, 6, () => !cat.moving);
  assert.ok(cat.arrived);
});

test('friendship levels and cat:friendship', () => {
  const { sim, cat } = soloSim();
  const levels = [];
  sim.bus.on('cat:friendship', (e) => levels.push([e.prevLevel, e.level]));
  sim.addFriendship(cat, FRIENDSHIP_LEVELS[1] - 1);
  assert.equal(cat.friendship.level, 0);
  sim.addFriendship(cat, 2);
  assert.equal(cat.friendship.level, 1);
  sim.addFriendship(cat, 1000);
  assert.equal(cat.friendship.level, 5);
  assert.equal(cat.friendship.progress, 1);
  sim.addFriendship(cat, -50);
  assert.equal(cat.friendship.level, 5);
  assert.deepEqual(levels, [[0, 1], [1, 5]]);
});

test('behaviours: a tired cat sleeps and wakes, a hungry cat eats, a laser gets chased, petting purrs', () => {
  const sim = new Sim({ seed: 5 });
  const [a, b, c] = sim.cats;
  const seen = {};
  sim.bus.on('*', (type, p) => ((seen[type] = seen[type] || []).push(p)));
  a.needs.energy = 0.05;
  b.needs.food = 0.05;
  run(sim, 60);
  assert.ok(seen['cat:sleep'] && seen['cat:sleep'][0].cat === a, 'the tired cat fell asleep');
  assert.ok(a.asleep && a.pose.asleep && a.pose.eyeOpen === 0);
  assert.ok(seen['cat:bite'] && seen['cat:bite'].some((e) => e.cat === b && e.what === 'kibble'), 'the hungry cat ate');
  assert.ok(b.needs.food > 0.5);
  // the laser
  c.needs.energy = 0.9;
  for (let i = 0; i < 60 * 40; i++) {
    const t = i * DT;
    sim.pointLaser({ x: Math.sin(t * 0.9) * 1.2, y: 0, z: 0.4 + Math.cos(t * 1.4) * 0.8 });
    sim.update(DT);
  }
  sim.pointLaser(null);
  assert.ok(seen['cat:pounce'] && seen['cat:pounce'].length > 0, 'someone pounced');
  assert.ok(seen['cat:miss'] && seen['cat:miss'].length > 0, 'and missed the dot');
  assert.ok(!(seen['cat:catch'] || []).some((e) => e.toy === null && sim.toys.wand.active === false), 'the laser is never caught');
  assert.ok(seen['cat:behaviour'].some((e) => e.name === 'chase'));
  // petting (the hand follows the cat's root, so a cat still walking off the hunt would read as a stroke against the fur)
  seen['cat:pet'] = [];
  c.stop();
  for (let i = 0; i < 20; i++) sim.update(DT);
  for (let i = 0; i < 60 * 6; i++) {
    sim.petCat(c, 'chin', { x: c.pos.x, y: c.pos.y + 0.3, z: c.pos.z }, 0.3);
    sim.update(DT);
  }
  assert.equal(c.behaviour, 'petted');
  assert.ok(c.pose.petted && c.pose.petted.zone === 'chin' && c.pose.purr > 0.3);
  assert.ok(seen['cat:pet'].length >= 18 && seen['cat:pet'].length <= 26, `cat:pet about four times a second (${seen['cat:pet'].length} in 6 s)`);
  sim.stopPetting();
  run(sim, 1);
  assert.equal(c.pose.petted, null);
  run(sim, 200, () => seen['cat:wake']);
  assert.ok(seen['cat:wake'], 'the sleeper woke');
  assert.ok(sim.moments.count >= 2 && seen.moment.length === sim.moments.count);
});

test('commands: treats, catnip, tools, grab and throw, serialize round-trip', () => {
  const sim = new Sim({ seed: 9 });
  const seen = {};
  sim.bus.on('*', (type) => (seen[type] = (seen[type] || 0) + 1));
  sim.setTool('laser');
  sim.pointLaser({ x: 0, y: 0, z: 0 });
  sim.setTool('wand');
  assert.ok(!sim.toys.laser.on && seen['laser:on'] === 1 && seen['laser:off'] === 1 && seen['tool:change'] === 2);
  sim.moveWand({ x: 0, y: 1, z: 0 });
  sim.moveWand(null);
  assert.ok(seen['wand:on'] === 1 && seen['wand:off'] === 1);
  for (let i = 0; i < 7; i++) sim.dropTreat({ x: 0.2 * i, y: 0, z: 1.9 });
  assert.equal(sim.player.treats.count, 0);
  assert.equal(seen['treat:drop'], 5);
  assert.ok(sim.sprinkleCatnip({ x: 0, y: 0, z: 0 }));
  assert.ok(!sim.sprinkleCatnip({ x: 0, y: 0, z: 0 }));
  assert.equal(sim.toys.catnip.length, 1);
  const toy = sim.throwToy('mouse', { x: 0, y: 1, z: 1 }, { x: 100, y: 0, z: 0 });
  assert.ok(Math.hypot(toy.vel.x, toy.vel.y, toy.vel.z) <= 14.001);
  assert.ok(sim.grabToy(toy) && toy.heldBy === 'hand');
  sim.dragToy({ x: 0.5, y: 1.2, z: 0.5 });
  for (let i = 0; i < 30; i++) sim.update(DT);
  assert.ok(Math.abs(toy.pos.y - 1.2) < 1e-9, 'held toys do not fall');
  sim.releaseToy({ x: 0, y: 2, z: -3 });
  sim.callCats({ x: 0, y: 0, z: 1 });
  sim.setMode('evening');
  assert.ok(seen.call === 1 && seen['env:mode'] === 1 && seen['toy:throw'] === 2);
  for (let i = 0; i < 60 * 95 /* [play] catnip piles now last 90 s */; i++) {
    sim.update(DT);
    assert.equal(checkToys(sim), null);
  }
  assert.ok(sim.player.treats.count >= 2, 'treats regenerate');
  assert.equal(sim.toys.catnip.length, 0, 'catnip fades');
  sim.addFriendship(sim.cats[0], 50);
  const save = JSON.parse(JSON.stringify(sim.serialize()));
  const again = new Sim({ seed: 9, save });
  assert.deepEqual(again.serialize(), save);
  assert.equal(again.cats[0].friendship.level, 2);
  assert.equal(again.env.mode, 'evening');
  // garbage in: nothing throws, nothing goes NaN
  sim.update(NaN);
  sim.update(-1);
  sim.update(5);
  sim.pointLaser({ x: NaN, y: 0, z: 0 });
  sim.throwToy('ball', { x: 1e9, y: -5, z: 0 }, { x: Infinity, y: 0, z: 0 });
  sim.petCat('nobody', 'head', { x: 0, y: 0, z: 0 }, 1);
  sim.cats[0].goTo({ x: NaN, z: 0 });
  for (let i = 0; i < 120; i++) sim.update(DT);
  assert.equal(checkToys(sim), null);
  for (const cat of sim.cats) assert.equal(checkCat(sim, cat), null);
});

test('determinism: same seed and command script give identical state after 120 s', () => {
  const runOne = () => {
    const sim = new Sim({ seed: 42 });
    const robot = makeRobot(sim, 'mixed', 42);
    const log = [];
    sim.bus.on('*', (type) => log.push(type));
    for (let i = 0; i < 120 * 60; i++) {
      const dt = i % 7 === 0 ? 1 / 30 : 1 / 60;
      robot.step(dt);
      sim.update(dt);
    }
    return {
      state: JSON.stringify(sim.serialize()),
      cats: JSON.stringify(sim.cats.map((c) => [c.pos, c.yaw, c.behaviour, c.pose])),
      toys: JSON.stringify(sim.toys.items.map((t) => [t.id, t.pos, t.vel])),
      events: log.join(','),
    };
  };
  const a = runOne();
  const b = runOne();
  assert.equal(a.state, b.state);
  assert.equal(a.cats, b.cats);
  assert.equal(a.toys, b.toys);
  assert.equal(a.events, b.events);
  assert.ok(a.events.length > 500);
});

test('pose: valid for every cat on every tick of a 5 minute run with a busy player', () => {
  for (const [seed, mode] of [[1, 'mixed'], [2, 'idle']]) {
    const sim = new Sim({ seed });
    const robot = makeRobot(sim, mode, seed);
    const pose = sim.cats.map((c) => c.pose);
    for (let i = 0; i < 300 * 60; i++) {
      robot.step(DT);
      sim.update(DT);
      for (let k = 0; k < sim.cats.length; k++) {
        const cat = sim.cats[k];
        assert.equal(cat.pose, pose[k], 'the pose object is reused');
        const bad = checkCat(sim, cat);
        if (bad) assert.fail(`seed ${seed} ${mode}: ${cat.name} (${cat.behaviour}) at t=${sim.time.toFixed(2)}: ${bad}`);
      }
      const badToy = checkToys(sim);
      if (badToy) assert.fail(`seed ${seed} ${mode} t=${sim.time.toFixed(2)}: ${badToy}`);
    }
  }
});

test('update is cheap', () => {
  const sim = new Sim({ seed: 3 });
  const robot = makeRobot(sim, 'mixed', 3);
  for (let i = 0; i < 2000; i++) {
    robot.step(DT);
    sim.update(DT);
  }
  const n = 20000;
  const t0 = performance.now();
  for (let i = 0; i < n; i++) {
    robot.step(DT);
    sim.update(DT);
  }
  const ms = (performance.now() - t0) / n;
  assert.ok(ms < 0.5, `sim.update takes ${ms.toFixed(4)} ms`);
});
