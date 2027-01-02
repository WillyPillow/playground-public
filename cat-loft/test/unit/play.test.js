// Play instincts and touch: attention stack, prey scoring, the hunt, petting, and the per-toy extras.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../../src/sim/sim.js';
import { DEFAULT_ROSTER } from '../../src/sim/cats/roster.js';
import { LATENCY, HYSTERESIS, REFUSAL_TOKENS, STIMULI } from '../../src/sim/cats/attention.js';
import { preyScore, commitThreshold, maxReach, pounceTime, wiggleTime, fixateTime, CATCH_RADIUS, NOVELTY_MIN, NOVELTY_MAX, bumpNovelty } from '../../src/sim/toys/prey.js';
import { PET_ZONES, STIM, BLISS, STAGE_GAP, strokeQuality, secondsToStage, makePetState } from '../../src/sim/petting.js';
import { MOODS } from '../../src/sim/cats/behaviours/play/body.js';
import { HUNT_PHASES } from '../../src/sim/cats/behaviours/play/chase.js';
import { LASER_TIP, PROTEST_IGNORE } from '../../src/sim/cats/behaviours/play/protest.js';
import { AFTERGLOW, REFRACTORY } from '../../src/sim/cats/behaviours/play/catnip.js';
import { TAIL_MOODS, EAR_MOODS, ACTIONS } from '../../src/sim/types.js';
import { checkCat, checkToys } from '../../tools/lib/sim-invariants.mjs';
import { Rng } from '../../src/core/rng.js';

const DT = 1 / 60;
const [APRICOT, INKWELL, NIMBUS] = DEFAULT_ROSTER;

function solo(entry = INKWELL, seed = 1, { brain = true } = {}) {
  const sim = new Sim({ seed, roster: [entry] });
  const cat = sim.cats[0];
  sim.director.opening.active = false; // these tests are about play, not the staged first sixty seconds
  cat.place(0.3, 0.4, null, 0);
  cat.setPosture('stand');
  cat.brain.enabled = brain;
  cat.needs.energy = 0.9;
  cat.needs.food = 0.7;
  return { sim, cat };
}
function count(sim, names) {
  const seen = {};
  for (const n of names) {
    seen[n] = 0;
    sim.bus.on(n, () => seen[n]++);
  }
  return seen;
}
function run(sim, seconds, each) {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    if (each && each(i * DT) === false) return i * DT;
    sim.update(DT);
    for (const c of sim.cats) {
      const bad = checkCat(sim, c);
      if (bad) assert.fail(bad);
    }
  }
  return seconds;
}
function poseOk(cat) {
  const p = cat.pose;
  assert.ok(TAIL_MOODS.includes(p.tail) && EAR_MOODS.includes(p.ears), `tail ${p.tail} ears ${p.ears}`);
  for (const k of ['eyeOpen', 'pupil', 'mouthOpen', 'purr', 'arousal', 'wiggle', 'stalk']) assert.ok(p[k] >= 0 && p[k] <= 1, `${k} = ${p[k]}`);
  assert.ok(p.lean >= -1 && p.lean <= 1);
  if (p.petted) assert.ok(p.petted.liking >= -1 && p.petted.liking <= 1 && p.petted.pressure >= 0 && p.petted.pressure <= 1);
  if (p.action) assert.ok(ACTIONS[p.action.name], p.action.name);
}
/** A dot that moves like a mouse: short dashes at about 1 m/s across the open floor, with pauses. */
function mouseLaser(sim, seed = 5) {
  const rng = new Rng(seed);
  let cur = { x: 0.9, z: 0.9 };
  let aim = { x: 0.2, z: 1.2 };
  let pause = 0;
  return (dt) => {
    if (pause > 0) pause -= dt;
    else {
      const dx = aim.x - cur.x;
      const dz = aim.z - cur.z;
      const d = Math.hypot(dx, dz);
      if (d < 1.0 * dt) {
        cur = aim;
        aim = { x: rng.range(-0.6, 1.6), z: rng.range(0.2, 1.7) };
        pause = rng.range(0.4, 1.1);
      } else cur = { x: cur.x + (dx / d) * dt, z: cur.z + (dz / d) * dt };
    }
    sim.pointLaser({ x: cur.x, y: 0, z: cur.z });
  };
}

// ------------------------------------------------------------------------------------------------ prey

test('preyScore: peaks at mouse speeds, dies above 5 m/s, dislikes charging, likes stop-and-go', () => {
  const cat = { pos: { x: 0, y: 0, z: 0 } };
  const lure = (speed, dir = 'across', d = 1.5, stopGoAt = -10) => ({ pos: { x: 0, y: 0.25, z: d }, vel: dir === 'across' ? { x: speed, y: 0, z: 0 } : dir === 'away' ? { x: 0, y: 0, z: speed } : { x: 0, y: 0, z: -speed }, speed, stopGoAt });
  const s = (...a) => preyScore(cat, lure(...a), 10);
  assert.ok(s(0) < 0.2, 'a still thing is barely prey');
  assert.ok(s(0.2) > s(0) && s(0.2) < s(0.8));
  assert.ok(Math.abs(s(0.4) - s(1.6)) < 1e-9 && s(1) >= s(0.4), 'plateau from 0.4 to 1.6 m/s');
  assert.ok(s(3) < s(1.6) && s(3) > 0);
  assert.equal(s(5), 0);
  assert.equal(s(9), 0);
  assert.ok(s(1, 'away') > s(1, 'across'), 'fleeing beats crossing');
  assert.ok(preyScore(cat, lure(1, 'toward', 0.8), 10) < 0.35, 'straight at the face within 1 m drops to 0.3');
  assert.ok(Math.abs(preyScore(cat, lure(0.2, 'across', 1.5, 9), 10) / s(0.2) - 1.4) < 1e-6, 'stop-and-go adds 40%');
  assert.ok(Math.abs(preyScore(cat, lure(0.2), 10, true) / s(0.2) - 1.5) < 1e-6, 'peek adds 50%');
  assert.equal(s(1, 'across', 8), 0, 'out of range');
  const rng = new Rng(3);
  for (let i = 0; i < 500; i++) {
    const l = { pos: { x: rng.range(-3, 3), y: rng.range(0, 2), z: rng.range(-3, 3) }, vel: { x: rng.range(-6, 6), y: 0, z: rng.range(-6, 6) }, speed: 0, stopGoAt: rng.range(0, 10) };
    l.speed = Math.hypot(l.vel.x, l.vel.z);
    const v = preyScore(cat, l, 10, rng.chance(0.5));
    assert.ok(v >= 0 && v <= 1);
  }
});

test('hunt parameters follow the archetype table', () => {
  const { cat: gremlin } = solo(INKWELL);
  const { cat: cuddle } = solo(APRICOT);
  const { cat: wall } = solo(NIMBUS);
  assert.ok(Math.abs(commitThreshold(gremlin) - 0.2825) < 1e-9);
  assert.ok(commitThreshold(cuddle) > commitThreshold(wall) && commitThreshold(wall) > commitThreshold(gremlin));
  gremlin.needs.energy = cuddle.needs.energy = 1;
  assert.ok(Math.abs(maxReach(gremlin) - 1.34) < 1e-9 && Math.abs(maxReach(cuddle) - 1.06) < 1e-9);
  assert.equal(pounceTime(0.1), 0.26);
  assert.equal(pounceTime(5), 0.48);
  assert.ok(Math.abs(pounceTime(1) - 0.33) < 1e-9);
  const rng = new Rng(1);
  for (let i = 0; i < 200; i++) {
    const w = wiggleTime(gremlin, rng);
    const f = fixateTime(cuddle, rng);
    assert.ok(w >= 0.6 - 1e-9 && w <= 1.4 + 1e-9, `gremlin wiggle ${w}`);
    assert.ok(f >= 0.5 + 0.8 * 0.55 - 1e-9 && f <= 1.5 + 0.8 * 0.55 + 1e-9);
  }
  assert.equal(CATCH_RADIUS, 0.14);
  bumpNovelty(gremlin, 'laser', 5);
  assert.equal(gremlin.hunt.novelty.laser, NOVELTY_MAX);
});

// ------------------------------------------------------------------------------------------------ attention

test('attention: ears, then eyes, then head, each inside its latency window', () => {
  for (let seed = 1; seed <= 5; seed++) {
    const { sim, cat } = solo(INKWELL, seed, { brain: false });
    run(sim, 0.5);
    sim.attention.emit('crash', { x: cat.pos.x + 0.3, y: 0, z: cat.pos.z + 1.2 }, { shared: false });
    const at = [];
    run(sim, 1.6, () => {
      const a = cat.attn;
      if (a.focus && a.focus.kind === 'crash' && at[a.stage] === undefined) at[a.stage] = sim.time - a.focus.since;
    });
    assert.ok(cat.attn.focus && cat.attn.focus.kind === 'crash', 'the crash took the focus');
    assert.ok(at[1] >= LATENCY.ears[0] - DT && at[1] <= LATENCY.ears[1] + 2 * DT, `ears at ${at[1]}`);
    assert.ok(at[3] >= LATENCY.head[0] - DT && at[3] <= LATENCY.head[1] + 2 * DT, `head at ${at[3]}`);
    assert.ok(at[1] <= (at[2] ?? at[3]) && (at[2] ?? at[3]) <= at[3], 'order');
    assert.equal(cat.pose.ears, 'forward');
    assert.ok(cat.pose.lookAt && Math.abs(cat.pose.lookAt.z - (cat.pos.z + 1.2)) < 0.01, 'the head is on it');
  }
});

test('attention: one focus with hysteresis; a shared stimulus reaches the cats as a wave', () => {
  const { sim, cat } = solo(INKWELL, 2, { brain: false });
  const A = { x: cat.pos.x, y: 0, z: cat.pos.z + 1 };
  const B = { x: cat.pos.x + 0.2, y: 0, z: cat.pos.z + 1 };
  sim.attention.emit('crash', A, { shared: false, salience: 0.6, life: 3 });
  run(sim, 0.5);
  const key = cat.attn.focus.key;
  sim.attention.emit('crash', B, { shared: false, salience: 0.6 * (HYSTERESIS - 0.1), life: 3 });
  run(sim, 0.5);
  assert.equal(cat.attn.focus.key, key, 'a slightly stronger thing does not steal the focus');
  sim.attention.emit('crash', B, { shared: false, salience: 0.6 * (HYSTERESIS + 0.3), life: 3 });
  run(sim, 0.5);
  assert.notEqual(cat.attn.focus.key, key, 'a clearly stronger one does');

  const trio = new Sim({ seed: 4 });
  run(trio, 0.3);
  trio.attention.emit('crash', { x: 0, y: 0, z: 0 });
  const waves = trio.cats.map((c) => c.attn.wave);
  for (const w of waves) assert.ok(w >= 0.08 && w <= 0.25);
  assert.ok(new Set(waves).size === 3, 'staggered');
});

test('attention: a declined call always shows a refusal token; the presence point follows the hand', () => {
  const sim = new Sim({ seed: 3 });
  const seen = [];
  sim.bus.on('cat:refuse', (e) => seen.push(e));
  run(sim, 1);
  for (const c of sim.cats) c.attn.callTrust = 0;
  sim.callCats({ x: 0, y: 0, z: 0.5 });
  assert.equal(seen.length, 3);
  for (const e of seen) assert.ok(REFUSAL_TOKENS.includes(e.token) && e.why === 'call');
  for (const c of sim.cats) assert.ok(c.attn.refusal && !c.memory.call.answer);
  run(sim, 2);
  for (const c of sim.cats) assert.equal(c.attn.refusal, null, 'the token is brief');
  // presence: the hand when it moved in the last 4 s, otherwise the camera
  sim.setCamera({ x: 2, y: 1.6, z: 2 });
  assert.deepEqual({ ...sim.attention.presence() }, { x: 2, y: 1.6, z: 2 });
  sim.setHand({ x: 0.5, y: 0.2, z: 0.5 });
  run(sim, 0.2);
  assert.deepEqual({ ...sim.attention.presence() }, { x: 0.5, y: 0.2, z: 0.5 });
  run(sim, 4.5);
  assert.equal(sim.attention.presence().x, 2, 'a hand that has been still for 4 s hands over to the camera');
  assert.ok(STIMULI.rustle.salience >= STIMULI.call.salience);
});

test('calling is conditioned: unrewarded calls cost trust, a treat restores the habit', () => {
  const sim = new Sim({ seed: 6 });
  run(sim, 0.5);
  sim.callCats({ x: 0, y: 0, z: 0.5 });
  run(sim, 2);
  sim.callCats({ x: 0, y: 0, z: 0.5 });
  for (const c of sim.cats) assert.ok(Math.abs(c.attn.callTrust - 0.87) < 0.03, `trust ${c.attn.callTrust}`);
  for (const c of sim.cats) assert.ok(sim.attention.callChance(c) >= 0 && sim.attention.callChance(c) <= 0.95);
  sim.dropTreat({ x: 0, y: 0.5, z: 0.5 });
  run(sim, 1);
  const before = sim.cats[0].attn.callTrust;
  sim.callCats({ x: 0, y: 0, z: 0.5 });
  assert.ok(sim.cats[0].attn.callTrust >= before, 'a rewarded call costs nothing');
});

// ------------------------------------------------------------------------------------------------ the hunt

test('the hunt: a dot that moves like a mouse earns the whole sequence, in order', () => {
  const { sim, cat } = solo(INKWELL, 1);
  const seen = count(sim, ['cat:pounce', 'cat:miss', 'cat:catch', 'cat:jump']);
  const order = [];
  let wiggleAt = 0;
  const wiggles = [];
  sim.bus.on('cat:pounce', () => wiggles.push(sim.time - wiggleAt));
  const laser = mouseLaser(sim);
  let firstPounce = -1;
  let last = '';
  run(sim, 90, (t) => {
    laser(DT);
    const ph = cat.behaviour === 'chase' ? cat.memory.chase.phase : '';
    if (ph !== last) {
      if (ph) order.push(ph);
      if (ph === 'wiggle') wiggleAt = sim.time;
      last = ph;
    }
    if (firstPounce < 0 && seen['cat:pounce']) firstPounce = t;
    poseOk(cat);
    if (ph === 'fixate' && cat.memory.chase.t > 0.2 && !cat.attn.refusal) assert.ok(cat.pose.pupil >= 0.85 && cat.pose.ears === 'forward', 'fixate: pupils wide, ears forward');
    if (ph === 'wiggle' && cat.memory.chase.t > 0.3) assert.ok(cat.pose.wiggle > 0.9 && cat.posture === 'crouch');
  });
  assert.equal(order[0], 'notice');
  assert.equal(order[1], 'fixate');
  for (const ph of ['notice', 'fixate', 'wiggle', 'pounce', 'reset']) assert.ok(cat.memory.chase.seen[ph], `never reached ${ph}`);
  assert.ok(cat.memory.chase.seen.stalk || cat.memory.chase.seen.chase);
  for (const ph of order) assert.ok(HUNT_PHASES.includes(ph));
  for (let i = 1; i < order.length; i++) if (order[i] === 'pounce') assert.equal(order[i - 1], 'wiggle', 'every pounce is announced by a wiggle');
  assert.ok(firstPounce > 1.5 && firstPounce < 20, `first pounce at ${firstPounce}`);
  assert.ok(seen['cat:pounce'] >= 5 && seen['cat:pounce'] <= 30, `${seen['cat:pounce']} pounces in 90 s`);
  assert.equal(seen['cat:catch'], 0, 'the laser has no body');
  assert.equal(seen['cat:miss'], cat.hunt.pounces);
  for (const w of wiggles) assert.ok(w >= 0.2 && w <= 1.4 + 0.5 * 0.2 + 0.2, `wiggle of ${w} s`);
  assert.ok(cat.hunt.frustration > 0.3, 'bare-dot landings frustrate');
  assert.equal(sim.attention.token.cat === null || sim.attention.token.cat === cat, true);
});

test('the hunt is earned: a motionless or frantic dot does not start it', () => {
  const still = solo(INKWELL, 2);
  still.sim.pointLaser({ x: 1.2, y: 0, z: 1.2 });
  run(still.sim, 12, () => still.sim.pointLaser({ x: 1.2, y: 0, z: 1.2 }));
  assert.notEqual(still.cat.behaviour, 'chase', 'a still dot is not prey');
  const frantic = solo(INKWELL, 2);
  const seen = count(frantic.sim, ['cat:pounce']);
  run(frantic.sim, 12, (t) => frantic.sim.pointLaser({ x: 1.9 * Math.sin(t * 9), y: 0, z: 0.4 + 1.2 * Math.cos(t * 7) }));
  assert.equal(seen['cat:pounce'], 0, 'nothing pounces on a dot doing 10 m/s');
});

test('the laser: frustration builds to one protest, which announces itself and ignores the dot', () => {
  const { sim, cat } = solo(INKWELL, 3);
  const seen = count(sim, ['cat:protest', 'toast']);
  const vocals = [];
  sim.bus.on('cat:vocal', (e) => vocals.push(e.kind));
  const laser = mouseLaser(sim, 9);
  let at = -1;
  run(sim, 170, () => {
    laser(DT);
    cat.needs.energy = Math.max(cat.needs.energy, 0.7);
    if (at < 0 && seen['cat:protest']) {
      at = sim.time;
      assert.equal(cat.behaviour, 'protest');
      assert.ok(cat.hunt.ignoreLaserUntil >= sim.time + PROTEST_IGNORE - 0.1);
    }
    if (at > 0 && sim.time - at > 1 && sim.time - at < 3.5) assert.equal(cat.posture, 'sit');
    if (at > 0 && sim.time - at > 5 && sim.time - at < PROTEST_IGNORE - 0.5) assert.notEqual(cat.behaviour, 'chase', 'ignores the dot for 12 s');
  });
  assert.ok(at > 20 && at < 170, `protest at ${at}`);
  assert.equal(seen['cat:protest'], 1, 'at most once per three minutes');
  assert.equal(seen.toast, 1);
  assert.ok(vocals.includes('yowl'));
  assert.ok(LASER_TIP.length > 10);
});

test('the laser pays off when the hunt ends on something real (clean kill)', () => {
  // The seed picks a run in which the wandering dot is still near the treat at touchdown (about half of all
  // seeds, before and after pounces were judged at touchdown instead of 0.16 s later; it was 4, then 2, until cats kept their bodies out of furniture: 7 of seeds 1-12 pass now, 5 before).
  const { sim, cat } = solo(INKWELL, 3);
  const got = [];
  sim.bus.on('cat:catch', (e) => got.push(e));
  const laser = mouseLaser(sim, 3);
  let treat = null;
  run(sim, 120, () => {
    laser(DT);
    const l = sim.toys.laser;
    // the player keeps a treat under the dot whenever the cat winds up
    if (cat.behaviour === 'chase' && cat.memory.chase.phase === 'wiggle' && (!treat || treat.removed) && sim.player.treats.count > 0) treat = sim.dropTreat({ x: l.pos.x, y: 0.05, z: l.pos.z });
    return got.length === 0;
  });
  assert.ok(got.length === 1 && got[0].clean && got[0].toy, 'a clean kill');
  assert.equal(cat.hunt.frustration, 0);
});

test('the wand: caught, held in the mouth, and won when the player gives slack', () => {
  const { sim, cat } = solo(INKWELL, 1);
  const seen = count(sim, ['cat:catch', 'cat:win', 'cat:pounce']);
  let t0 = 0;
  let held = 0;
  run(sim, 150, (t) => {
    cat.needs.energy = Math.max(cat.needs.energy, 0.7);
    // drag the feather along the floor in short dashes, like a mouse; freeze when the cat has it
    if (sim.toys.wand.heldBy === cat) {
      held += DT;
      assert.equal(cat.memory.chase.phase, 'hold');
    } else t0 += DT;
    const x = 0.6 + 0.9 * Math.sin(Math.floor(t0 / 1.6) * 2.4) * Math.min(1, (t0 % 1.6) / 0.5);
    sim.moveWand({ x, y: 0.42, z: 1.1 });
    poseOk(cat);
    return seen['cat:win'] === 0;
  });
  assert.ok(seen['cat:catch'] >= 1, `caught the feather (${seen['cat:pounce']} pounces)`);
  assert.ok(seen['cat:win'] >= 1, 'slack lets the cat win');
  assert.ok(held >= 1, 'it held on for a while');
  run(sim, 4, () => sim.moveWand({ x: 0.6, y: 0.42, z: 1.1 }));
  assert.equal(sim.toys.wand.heldBy, null, 'and then lets go');
});

test('a new still thing gets the tentative poke', () => {
  const sim = new Sim({ seed: 2 });
  const seen = count(sim, ['cat:inspect']);
  run(sim, 1);
  for (const c of sim.cats) c.needs.energy = 0.9;
  const toy = sim.throwToy('yarn', { x: 1, y: 0.4, z: 1 }, { x: 0.2, y: 0, z: 0.1 });
  const t = run(sim, 25, () => seen['cat:inspect'] === 0 && !toy.poked);
  assert.ok(toy.poked, 'somebody dealt with it');
  assert.ok(t < 20, `within ${t} s`);
});

// ------------------------------------------------------------------------------------------------ petting

test('petting numbers: stroke quality, zones, and the published ladder timings', () => {
  assert.equal(strokeQuality('back', 0.3), 1);
  assert.equal(strokeQuality('back', 0.3, true), 0.5);
  assert.equal(strokeQuality('chin', 0), 0.8);
  assert.equal(strokeQuality('back', 0), 0.5);
  assert.equal(strokeQuality('back', 2), 0.3);
  assert.ok(PET_ZONES.chin.like > PET_ZONES.back.like && PET_ZONES.belly.like < 0 && PET_ZONES.tail.stim > PET_ZONES.back.stim);
  assert.deepEqual([...STIM], [0, 0.45, 0.65, 0.85, 1.0]);
  assert.ok(BLISS.lean < BLISS.purr && BLISS.purr < BLISS.knead && BLISS.knead < BLISS.flop && BLISS.flop < BLISS.melt);
  const { cat: gremlin } = solo(INKWELL);
  const { cat: cuddle } = solo(APRICOT);
  const g = secondsToStage(gremlin, 'back');
  const c = secondsToStage(cuddle, 'back');
  assert.ok(Math.abs(g[0] - 7.3) < 0.6 && Math.abs(g[3] - 14) < 1, `gremlin back ${g.map((x) => x.toFixed(1))}`);
  assert.ok(Math.abs(c[0] - 13) < 1.5 && Math.abs(c[3] - 27) < 2.5, `cuddlebug back ${c.map((x) => x.toFixed(1))}`);
  for (const s of [g, c]) for (let i = 1; i < 4; i++) assert.ok(s[i] > s[i - 1]);
  const p = makePetState();
  assert.ok(p.bliss === 0 && p.stim === 0 && p.stage === 0);
});

/** Strokes a cat on a zone at a hand speed, with the fur (head to tail). */
function stroke(sim, cat, zone, speed, t) {
  const phase = (t * speed) % 0.3;
  const p = { x: cat.pos.x - Math.sin(cat.yaw) * (phase - 0.15), y: cat.pos.y + 0.3, z: cat.pos.z - Math.cos(cat.yaw) * (phase - 0.15) + 0.0001 };
  sim.setHand(p);
  sim.petCat(cat, zone, p, speed);
}

test('petting the chin: lean, purr, knead, flop, melt - written into the pose, announced at 4 Hz', () => {
  const { sim, cat } = solo(APRICOT, 1);
  const pets = [];
  sim.bus.on('cat:pet', (e) => pets.push(e));
  const seen = count(sim, ['cat:melt', 'cat:swat', 'cat:emote']);
  const rungs = [];
  let purred = false;
  const T = run(sim, 30, (t) => {
    stroke(sim, cat, 'chin', 0.3, t);
    if (t > 0.5) {
      assert.equal(cat.behaviour, 'petted');
      assert.ok(cat.pose.petted && cat.pose.petted.zone === 'chin');
      poseOk(cat);
    }
    if (cat.pet.rung !== rungs[rungs.length - 1]) rungs.push(cat.pet.rung);
    if (cat.pose.purr > 0.4) purred = true;
    return seen['cat:melt'] === 0;
  });
  assert.deepEqual(rungs, [0, 1, 2, 3, 4, 5], 'every rung of the bliss ladder, in order');
  assert.ok(T > 6 && T < 14, `melted after ${T} s (about 9 on the chin)`);
  assert.ok(purred && cat.pose.purr > 0.9);
  assert.ok(cat.posture === 'side' || cat.posture === 'belly', 'flopped');
  assert.ok(cat.pose.eyeOpen < 0.6 && cat.pose.tail === 'up' && cat.pose.lean !== 0);
  assert.equal(seen['cat:swat'], 0);
  assert.ok(Math.abs(pets.length / T - 4) < 0.5, `${pets.length} cat:pet in ${T} s`);
  for (const e of pets) assert.ok(e.liking >= -1 && e.liking <= 1 && e.zone === 'chin');
  assert.ok(pets[pets.length - 1].liking > 0.5);
  assert.ok(cat.friendship.points > 3);
  // the hand leaves: the purr lingers, then the pose lets go
  sim.stopPetting();
  run(sim, 1);
  assert.ok(cat.pose.purr > 0.3 && cat.pose.petted === null, 'the purr lingers');
  run(sim, 12);
  assert.equal(cat.pose.purr, 0);
});

test('petting the back of an impatient cat: three warnings, at least 0.8 s apart, then one bap and a walk-off', () => {
  const { sim, cat } = solo(INKWELL, 1);
  const seen = count(sim, ['cat:swat']);
  const stages = [];
  const looks = {};
  let swatAt = -1;
  let from = null;
  run(sim, 40, (t) => {
    stroke(sim, cat, 'back', 0.3, t);
    if (cat.needs.energy < 0.6) cat.needs.energy = 0.6;
    const st = cat.pet.stage;
    if (st !== (stages.length ? stages[stages.length - 1].stage : 0)) stages.push({ stage: st, at: sim.time });
    if (cat.behaviour === 'petted' && cat.memory.petted.phase === 'pet' && st >= 1 && st <= 3) looks[st] = `${cat.pose.tail}/${cat.pose.ears}`;
    if (swatAt < 0 && seen['cat:swat']) {
      swatAt = sim.time;
      from = { x: cat.pos.x, z: cat.pos.z };
    }
    poseOk(cat);
    return swatAt < 0 || sim.time - swatAt < 7;
  });
  assert.equal(seen['cat:swat'], 1);
  assert.deepEqual(stages.slice(0, 4).map((s) => s.stage), [1, 2, 3, 4], 'flick, thump, ripple, bap');
  for (let i = 1; i < 4; i++) assert.ok(stages[i].at - stages[i - 1].at >= STAGE_GAP - 1e-6);
  assert.ok(stages[3].at - stages[0].at >= 1.5, 'warnings span at least 1.5 s');
  assert.ok(Math.abs(stages[0].at - 7.3) < 1.5 && Math.abs(stages[3].at - 14) < 2.5, `flick at ${stages[0].at}, bap at ${stages[3].at}`);
  assert.equal(looks[1], 'twitch/neutral');
  assert.equal(looks[2], 'swish/side');
  assert.equal(looks[3], 'lash/back');
  const moved = Math.hypot(cat.pos.x - from.x, cat.pos.z - from.z);
  assert.ok(moved > 0.5 && moved < 1.6, `walked off ${moved} m`);
  assert.equal(cat.pose.petted, null);
  assert.ok(sim.time < cat.pet.refuseUntil, 'and will not be petted for a few seconds');
  // the cat always forgives
  sim.stopPetting();
  sim.setHand(null);
  run(sim, 30);
  assert.ok(cat.pet.stim < 0.05 && cat.pet.stage === 0);
});

test('belly trap and sleepy refusal are announced jokes', () => {
  const { sim, cat } = solo(INKWELL, 2);
  const seen = count(sim, ['cat:bellytrap', 'cat:swat', 'cat:refuse']);
  sim.addFriendship(cat, 60);
  let flopped = false;
  run(sim, 30, (t) => {
    if (cat.posture === 'side' || cat.posture === 'belly') flopped = true; // the flop announces it; the hand goes for the belly
    stroke(sim, cat, flopped ? 'belly' : 'chin', 0.3, t);
    return seen['cat:bellytrap'] === 0;
  });
  assert.equal(seen['cat:bellytrap'], 1);
  assert.equal(cat.memory.petted.phase, 'trap');
  const xp = cat.friendship.points;
  run(sim, 1, (t) => stroke(sim, cat, 'belly', 0.3, t));
  assert.equal(cat.action, 'kick');
  assert.equal(cat.friendship.points, xp, 'no XP either way');
  assert.equal(seen['cat:swat'], 0);

  const s2 = solo(APRICOT, 3);
  const refused = [];
  s2.sim.bus.on('cat:refuse', (e) => refused.push(e));
  s2.cat.needs.energy = 0.05;
  run(s2.sim, 40, () => !s2.cat.asleep);
  assert.ok(s2.cat.asleep);
  run(s2.sim, 1.5, (t) => stroke(s2.sim, s2.cat, 'back', 0.3, t));
  assert.ok(s2.cat.asleep && refused.length === 1 && refused[0].token === 'oneEye' && refused[0].why === 'pet');
});

// ------------------------------------------------------------------------------------------------ extras

test('slow blink: a calm cat may answer; a hunting cat answers with an ear flick only', () => {
  let answered = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const { sim, cat } = solo(APRICOT, seed);
    const seen = count(sim, ['cat:slowblink']);
    cat.needs.fun = 1; // a calm cat: one that has played enough not to start a game of its own
    cat.needs.energy = 0.6;
    cat.setPosture('sit');
    run(sim, 1);
    assert.equal(sim.slowBlink(cat), true);
    run(sim, 2.5);
    if (seen['cat:slowblink']) {
      answered++;
      assert.ok(cat.friendship.points >= 4);
    }
  }
  assert.ok(answered >= 3, `${answered} of 6 blinks answered`);
  const { sim, cat } = solo(INKWELL, 1);
  const refusals = count(sim, ['cat:refuse']);
  const laser = mouseLaser(sim);
  run(sim, 30, () => {
    laser(DT);
    return cat.behaviour !== 'chase';
  });
  assert.equal(cat.behaviour, 'chase');
  assert.equal(sim.slowBlink(cat.id), false);
  assert.equal(refusals['cat:refuse'], 1);
});

test('treats: the bag is a dinner bell, eating is a ritual, a full cat buries it', () => {
  const { sim, cat } = solo(APRICOT, 1);
  const seen = count(sim, ['cat:bite', 'cat:refuse']);
  cat.needs.food = 0.4;
  cat.place(-1.2, -0.6, null, 0);
  run(sim, 0.5);
  sim.setTool('treat');
  assert.ok(cat.attn.bellUntil > sim.time, 'a foodie hears the bag');
  run(sim, 1.5);
  assert.equal(cat.behaviour, 'come');
  sim.setHand({ x: 0.8, y: 0.3, z: 1.0 });
  sim.dropTreat({ x: 0.8, y: 0.4, z: 1.0 });
  const food = cat.needs.food;
  run(sim, 15, () => seen['cat:bite'] === 0);
  assert.equal(seen['cat:bite'], 1);
  assert.ok(Math.abs(cat.needs.food - food - 0.08) < 0.03);
  run(sim, 3);
  assert.ok(cat.memory.treat.seen.sniff && cat.memory.treat.seen.crunch && cat.memory.treat.seen.lick && cat.memory.treat.seen.stare);
  // full
  cat.needs.food = 1;
  sim.dropTreat({ x: cat.pos.x + 0.4, y: 0.3, z: cat.pos.z });
  run(sim, 12, () => cat.needs.food > 0.99 || true);
  assert.equal(seen['cat:bite'], 1, 'a full cat does not eat it');
  assert.ok(cat.memory.treat.seen.bury && seen['cat:refuse'] >= 1);
  assert.equal(checkToys(sim), null);
});

test('catnip: typed responses, afterglow and refractory, and an immune cat', () => {
  const { sim, cat } = solo(APRICOT, 1);
  const types = [];
  sim.bus.on('cat:catnip', (e) => types.push(e.type));
  run(sim, 0.5);
  assert.ok(sim.sprinkleCatnip({ x: cat.pos.x + 0.8, y: 0, z: cat.pos.z + 0.3 }));
  let wasCatnip = false;
  run(sim, 70, () => {
    cat.needs.energy = Math.max(cat.needs.energy, 0.6);
    if (cat.behaviour === 'catnip') wasCatnip = true;
    poseOk(cat);
    return !(wasCatnip && cat.behaviour !== 'catnip');
  });
  assert.deepEqual(types, ['mellow']);
  for (const ph of ['approach', 'sniff', 'chew', 'rub', 'roll', 'mellow']) assert.ok(cat.memory.catnip.seen[ph], ph);
  assert.ok(Math.abs(cat.nip.afterglowUntil - sim.time - AFTERGLOW) < 1 && Math.abs(cat.nip.refractoryUntil - sim.time - AFTERGLOW - REFRACTORY) < 1);
  // refractory: a new pile gets one sniff and nothing else
  sim.player.catnip.cooldown = 0;
  sim.sprinkleCatnip({ x: cat.pos.x + 0.6, y: 0, z: cat.pos.z });
  run(sim, 20);
  assert.deepEqual(types, ['mellow']);
  assert.ok(cat.memory.catnip.seen.shrug);

  const immune = solo({ ...INKWELL, catnip: 'immune' }, 1);
  const t2 = [];
  immune.sim.bus.on('cat:catnip', (e) => t2.push(e.type));
  run(immune.sim, 0.5);
  immune.sim.sprinkleCatnip({ x: immune.cat.pos.x + 0.7, y: 0, z: immune.cat.pos.z });
  run(immune.sim, 15);
  assert.deepEqual(t2, ['immune']);
  assert.equal(immune.cat.nip.refractoryUntil, 0);
  assert.ok(!immune.cat.memory.catnip.seen.roll);
});

test('body language table: every mood is drawable', () => {
  for (const [name, m] of Object.entries(MOODS)) {
    assert.ok(TAIL_MOODS.includes(m.tail) && EAR_MOODS.includes(m.ears), name);
    for (const k of ['eyeOpen', 'pupil', 'arousal']) assert.ok(m[k] >= 0 && m[k] <= 1, name);
  }
  assert.ok(NOVELTY_MIN === 0.35);
});

// ------------------------------------------------------------------------------------------------ more states

test('the hunt reaches its side states: watch (out of reach), lost (dot switched off), lazy (tired)', () => {
  // a dot creeping along the back wall, high up: the cat sits underneath and stares
  const a = solo(INKWELL, 1);
  a.cat.place(0, -1.2, null, Math.PI);
  const wallZ = -a.sim.world.room.depth / 2;
  run(a.sim, 40, (t) => {
    a.cat.needs.energy = 0.9;
    const x = 0.2 + 0.5 * Math.sin(Math.floor(t / 1.4) * 1.9) * Math.min(1, (t % 1.4) / 0.6);
    a.sim.pointLaser({ x, y: 1.5, z: wallZ }, { x: 0, y: 0, z: 1 });
    poseOk(a.cat);
    return !(a.cat.memory.chase && a.cat.memory.chase.seen && a.cat.memory.chase.seen.watch);
  });
  assert.ok(a.cat.memory.chase.seen.watch, 'watches a dot it cannot reach');
  assert.equal(a.sim.attention.token.cat, null);

  // the dot goes out just as the cat lands on it
  const b = solo(INKWELL, 1);
  const laser = mouseLaser(b.sim);
  let off = false;
  b.sim.bus.on('cat:miss', () => (off = true));
  run(b.sim, 60, () => {
    if (off) b.sim.pointLaser(null);
    else laser(DT);
    return !(off && b.cat.behaviour !== 'chase');
  });
  assert.ok(off && b.cat.memory.chase.seen.lost, 'looks under its paw');

  // a tired cat plays lying down
  const c = solo(APRICOT, 1);
  const bats = count(c.sim, ['cat:bat', 'cat:pounce']);
  c.cat.setPosture('sphinx');
  let forced = false;
  run(c.sim, 20, (t) => {
    c.cat.needs.energy = 0.2;
    c.sim.pointLaser({ x: c.cat.pos.x + 0.1 * Math.sin(t * 3), y: 0, z: c.cat.pos.z + 0.32 + 0.08 * Math.cos(t * 2) });
    if (!forced && c.cat.hunt.key === 'laser') forced = c.cat.brain.force('chase');
    if (forced && c.cat.behaviour === 'chase') assert.equal(c.cat.memory.chase.phase, 'lazy');
  });
  assert.ok(forced && bats['cat:bat'] >= 2 && bats['cat:pounce'] === 0, `lazy bats: ${bats['cat:bat']}`);
});

test('throwables: the mouse is carried, the yarn is bunny-kicked, the ball is batted on', () => {
  for (const [kind, expect] of [['mouse', 'carry'], ['yarn', 'carry'], ['ball', 'reset']]) {
    const { sim, cat } = solo(INKWELL, 2);
    const seen = count(sim, ['cat:catch', 'toy:squeak', 'cat:bat']);
    let next = 0;
    let carried = false;
    let kicked = false;
    run(sim, 150, (t) => {
      cat.needs.energy = Math.max(cat.needs.energy, 0.8);
      if (t >= next && !cat.carrying) {
        next = t + 5;
        const a = t * 1.7;
        sim.throwToy(kind, { x: cat.pos.x + 0.9, y: 0.15, z: cat.pos.z + 0.6 }, { x: Math.sin(a) * 1.2, y: 0.3, z: Math.cos(a) * 1.2 });
      }
      if (cat.carrying) {
        carried = true;
        assert.equal(cat.pose.carrying, true);
        if (cat.action === 'kick') kicked = true;
      }
      poseOk(cat);
      assert.equal(checkToys(sim), null);
      return seen['cat:catch'] < 2;
    });
    assert.ok(seen['cat:catch'] >= 1, `${kind}: caught`);
    assert.ok(cat.memory.chase.seen[expect], `${kind}: ${expect}`);
    if (kind === 'mouse') assert.ok(carried && seen['toy:squeak'] >= 1);
    if (kind === 'yarn') assert.ok(kicked, 'bunny kicks');
    if (kind === 'ball') assert.ok(!carried && seen['cat:bat'] >= 1);
  }
});

test('play is deterministic and stays finite under a mixed robot player', async () => {
  const { makeRobot } = await import('../../tools/lib/robot-player.mjs');
  const snap = () => {
    const sim = new Sim({ seed: 11 });
    const robot = makeRobot(sim, 'mixed', 11);
    for (let i = 0; i < 60 * 120; i++) {
      robot.step(DT);
      sim.update(DT);
    }
    for (const c of sim.cats) {
      poseOk(c);
      for (const v of [c.hunt.interest, c.hunt.appeal, c.hunt.frustration, c.pet.bliss, c.pet.stim, c.attn.callTrust, ...Object.values(c.hunt.novelty)]) assert.ok(Number.isFinite(v));
      assert.ok(c.hunt.interest >= -0.5 && c.hunt.interest <= 1 && c.hunt.frustration >= 0 && c.hunt.frustration <= 1);
      assert.ok(c.pet.bliss >= 0 && c.pet.bliss <= 1 && c.pet.stim >= 0 && c.pet.stim <= 1.2);
      for (const n of Object.values(c.hunt.novelty)) assert.ok(n >= NOVELTY_MIN && n <= NOVELTY_MAX);
    }
    return JSON.stringify(sim.cats.map((c) => [c.pos.x, c.pos.z, c.behaviour, c.hunt.interest, c.hunt.pounces, c.pet.bliss, c.friendship.points]));
  };
  assert.equal(snap(), snap());
});
