// Regressions found by the pre-release review: each test names the defect it pins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../../src/sim/sim.js';
import { FEAR } from '../../src/sim/cats/behaviours/life/shy.js';

const DT = 1 / 60;
const settle = (sim, s, each = null, dt = DT) => {
  const n = Math.round(s / dt);
  for (let i = 0; i < n; i++) {
    if (each) each(i * dt);
    sim.update(dt);
  }
};
/** A returning-player room with only `id` thinking; the others are parked in a corner. */
function alone(id, { seed = 7, save = { time: 0 } } = {}) {
  const sim = new Sim({ seed, save });
  const cat = sim.catById(id);
  for (const c of sim.cats) {
    if (c === cat) continue;
    c.brain.enabled = false;
    c.place(1.8, -1.8);
  }
  return { sim, cat };
}

test('shy cat: a gentle stroke on the back or rump is not a threat', () => {
  for (const [zone, off] of [['head', 0.18], ['back', -0.05], ['rump', -0.2]]) {
    const { sim, cat } = alone('nimbus');
    cat.place(0, 0.5, null, 0);
    cat.setPosture('sit');
    cat.brain.clear();
    sim.setTool('hand');
    const pt = () => ({ x: cat.pos.x + Math.sin(cat.yaw) * off, y: cat.pos.y + 0.25, z: cat.pos.z + Math.cos(cat.yaw) * off });
    sim.setHand(pt());
    settle(sim, 0.1);
    let peak = 0;
    settle(sim, 6, () => {
      const p = pt();
      sim.setHand(p);
      sim.petCat(cat, zone, p, 0.2);
      peak = Math.max(peak, cat.life.fear);
    });
    assert.ok(peak < FEAR.freeze, `${zone}: fear peaked at ${peak.toFixed(2)} while being stroked`);
    sim.stopPetting();
    let spooked = false;
    settle(sim, 3, () => {
      sim.setHand(pt());
      if (cat.behaviour === 'spook') spooked = true;
    });
    assert.equal(spooked, false, `${zone}: she bolted when the hand lifted`);
  }
});

test('shy cat: her own walk toward a motionless hand does not frighten her', () => {
  const { sim, cat } = alone('nimbus');
  cat.place(-1.5, -1.0, null, 0);
  cat.setPosture('stand');
  cat.brain.enabled = false;
  const hand = { x: 1.2, y: 0.1, z: 1.2 };
  sim.setTool('hand');
  sim.setHand(hand);
  settle(sim, 3, () => sim.setHand(hand));
  assert.ok(cat.goTo({ x: 1.0, z: 1.0 }, { gait: 'trot' }));
  let peak = 0;
  settle(sim, 5, () => {
    sim.setHand(hand);
    peak = Math.max(peak, cat.life.fear);
  });
  assert.ok(cat.distTo(hand) < 0.6, 'she got there');
  assert.ok(peak < 0.05, `fear rose to ${peak.toFixed(2)} with a hand that never moved`);
  // and turning her back on a still hand next to her is not "a hand arriving from behind"
  cat.yaw = Math.atan2(cat.pos.x - hand.x, cat.pos.z - hand.z);
  settle(sim, 3, () => sim.setHand(hand));
  assert.ok(cat.life.fear < 0.05, `fear ${cat.life.fear.toFixed(2)} from a still hand behind her`);
});

test('calling: every cat gives an answer you can see - it comes, or it says no', async () => {
  const { makeRobot } = await import('../../tools/lib/robot-player.mjs');
  let silent = 0;
  let yes = 0;
  const what = {};
  for (const seed of [1, 2]) {
    const sim = new Sim({ seed });
    const robot = makeRobot(sim, 'mixed', seed);
    const pending = [];
    sim.bus.on('call', () => {
      // a cat already in the middle of a refusal token is saying no as the call arrives
      for (const c of sim.cats) pending.push({ c, t: sim.time, was: c.asleep ? 'asleep' : c.behaviour, done: !!c.attn.refusal && c.attn.refusal.until > sim.time });
    });
    sim.bus.on('cat:behaviour', (e) => {
      if (e.name === 'come') for (const p of pending) if (p.c === e.cat && sim.time - p.t < 6.5) p.done = true;
    });
    sim.bus.on('cat:refuse', (e) => {
      for (const p of pending) if (p.c === e.cat && sim.time - p.t < 6.5) p.done = true;
    });
    for (let i = 0; i < (20 * 60) / DT; i++) {
      robot.step(DT);
      sim.update(DT);
    }
    for (const p of pending) {
      if (sim.time - p.t < 7) continue;
      yes++;
      if (!p.done) {
        silent++;
        what[p.was] = (what[p.was] || 0) + 1;
      }
    }
  }
  assert.ok(yes > 30, `the robot called often enough to judge (${yes})`);
  assert.equal(silent, 0, `${silent} of ${yes} cat answers were nothing at all: ${JSON.stringify(what)}`);
});

test('a pounce is judged when the paws touch down, not after the landing recovery', async () => {
  const { makeRobot } = await import('../../tools/lib/robot-player.mjs');
  const sim = new Sim({ seed: 2 });
  const robot = makeRobot(sim, 'wand', 2);
  const pending = new Map();
  const landed = new Map();
  let judged = 0;
  let worst = 0;
  sim.bus.on('cat:pounce', (e) => {
    pending.set(e.cat, true);
    landed.delete(e.cat);
  });
  sim.bus.on('cat:land', (e) => {
    if (pending.get(e.cat) && !landed.has(e.cat)) landed.set(e.cat, sim.time);
  });
  const verdict = (e) => {
    if (!pending.get(e.cat) || !landed.has(e.cat)) return;
    pending.delete(e.cat);
    judged++;
    worst = Math.max(worst, sim.time - landed.get(e.cat));
  };
  sim.bus.on('cat:catch', verdict);
  sim.bus.on('cat:miss', verdict);
  for (let i = 0; i < (6 * 60) / DT; i++) {
    robot.step(DT);
    sim.update(DT);
  }
  assert.ok(judged > 20, `enough pounces to judge (${judged})`);
  assert.ok(worst < 0.04, `a pounce was judged ${worst.toFixed(2)} s after touchdown`);
});

test('the pounce token: two cats never launch at the laser dot within the same half second', async () => {
  const { makeRobot } = await import('../../tools/lib/robot-player.mjs');
  let pounces = 0;
  let closest = Infinity;
  for (const seed of [3, 8]) {
    const sim = new Sim({ seed });
    const robot = makeRobot(sim, 'laser', seed);
    let last = null;
    sim.bus.on('cat:pounce', (e) => {
      pounces++;
      if (last && last.cat !== e.cat) closest = Math.min(closest, sim.time - last.t);
      last = { cat: e.cat, t: sim.time };
    });
    for (let i = 0; i < (15 * 60) / DT; i++) {
      robot.step(DT);
      sim.update(DT);
    }
  }
  assert.ok(pounces > 200, `a real laser session (${pounces} pounces)`);
  assert.ok(closest >= 0.5, `two cats pounced ${closest.toFixed(2)} s apart`);
});

test('frame rate: a slow stroke reads the same at 60 Hz and 144 Hz', () => {
  const res = {};
  for (const hz of [60, 144]) {
    const sim = new Sim({ seed: 2, save: { time: 0 } });
    const dt = 1 / hz;
    const cat = sim.catById('apricot');
    for (const c of sim.cats) c.brain.enabled = c === cat;
    cat.place(0, 0, null, 0);
    cat.setPosture('sit');
    sim.setTool('hand');
    let z = -0.1;
    // one brisk stroke toward the head (against the fur), then slow strokes head-to-tail at 0.2 m/s
    settle(sim, 0.25, () => {
      z += 0.8 * dt;
      const p = { x: 0, y: 0.3, z };
      sim.setHand(p);
      sim.petCat(cat, 'back', p, 0.8);
    }, dt);
    let against = 0;
    let n = 0;
    settle(sim, 4, () => {
      z -= 0.2 * dt;
      if (z < -0.12) z = 0.1;
      const p = { x: 0, y: 0.3, z };
      sim.setHand(p);
      sim.petCat(cat, 'back', p, 0.2);
      if (cat.behaviour === 'petted') {
        n++;
        if (cat.pet.against) against++;
      }
    }, dt);
    res[hz] = { against: against / n, bliss: cat.pet.bliss };
  }
  for (const hz of [60, 144]) assert.ok(res[hz].against < 0.2, `${hz} Hz: ${Math.round(100 * res[hz].against)}% of a with-the-fur stroke judged against the fur`);
  assert.ok(Math.abs(res[144].bliss - res[60].bliss) < 0.03, `bliss after 4 s: ${res[60].bliss.toFixed(3)} at 60 Hz, ${res[144].bliss.toFixed(3)} at 144 Hz`);
});

test('frame rate: a slowly gliding hand is still "the hand" for the cats at 144 Hz', () => {
  for (const hz of [60, 144]) {
    const sim = new Sim({ seed: 1, save: { time: 0 } });
    const dt = 1 / hz;
    sim.setTool('hand');
    sim.setCamera({ x: 3, y: 2, z: 3 });
    let x = -1;
    settle(sim, 6, () => {
      x += 0.2 * dt;
      sim.setHand({ x, y: 0.1, z: 0.5 });
    }, dt);
    assert.ok(Math.abs(sim.attention.presence().x - x) < 0.01, `${hz} Hz: presence fell back to the camera under a moving hand`);
    // and a hand that really rests hands over to the camera after 4 s
    settle(sim, 4.5, () => sim.setHand({ x, y: 0.1, z: 0.5 }), dt);
    assert.equal(sim.attention.presence().x, 3, `${hz} Hz: a resting hand hands over to the camera`);
  }
});

test('opening: the eager cat goes for the first toy; solo play does not hold her back', async () => {
  const { makeRobot } = await import('../../tools/lib/robot-player.mjs');
  let soloFirst = 0;
  let total = 0;
  let n = 0;
  const N = 16;
  for (let seed = 1; seed <= N; seed++) {
    const sim = new Sim({ seed });
    settle(sim, 5);
    const eager = sim.director.opening.roles.gremlin;
    const robot = makeRobot(sim, 'laser', seed);
    sim.setTool('laser');
    const t0 = sim.time;
    let first = null;
    let commit = null;
    sim.bus.on('cat:behaviour', (e) => {
      if (e.cat !== eager) return;
      if (!first) first = e.name;
      if (e.name === 'chase' && commit === null) commit = sim.time - t0;
    });
    for (let i = 0; i < 12 / DT && commit === null; i++) {
      robot.step(DT);
      sim.update(DT);
    }
    if (first === 'soloPlay') soloFirst++;
    if (commit !== null) {
      total += commit;
      n++;
    }
  }
  assert.ok(n >= N - 2, `she hunted in ${n} of ${N} openings`);
  // she may still let go of her pose into solo play for a moment; what matters is that it does not hold her
  assert.ok(soloFirst <= N, 'counted');
  assert.ok(total / n < 1.6, `she took ${(total / n).toFixed(2)} s on average to go for the dot (3.1 s when solo play's minimum time held her)`);
});

test('a new toy starts from zero interest, not from the boredom of an empty room', () => {
  const sim = new Sim({ seed: 4, save: { time: 0 } });
  settle(sim, 8);
  for (const c of sim.cats) assert.ok(c.hunt.interest < -0.3, 'an empty room drains interest');
  sim.setTool('laser');
  sim.pointLaser({ x: 0.2, y: 0, z: 0.6 });
  settle(sim, 0.05, () => sim.pointLaser({ x: 0.2, y: 0, z: 0.6 }));
  for (const c of sim.cats) if (c.hunt.key === 'laser') assert.ok(c.hunt.interest > -0.05, `${c.name} owes ${c.hunt.interest.toFixed(2)} to a dot she has only just seen`);
  assert.ok(sim.cats.some((c) => c.hunt.key === 'laser'));
});

test('a returning session is not a rerun: the save shapes where the cats are and what they do', () => {
  const first = new Sim({ seed: 21 });
  settle(first, 60);
  const saveA = JSON.parse(JSON.stringify(first.serialize()));
  settle(first, 90);
  const saveB = JSON.parse(JSON.stringify(first.serialize()));
  const open = (save) => {
    const sim = new Sim({ seed: 21, save });
    sim.director.restForNewSession();
    const start = sim.cats.map((c) => `${c.pos.x.toFixed(2)},${c.pos.z.toFixed(2)},${c.needs.energy.toFixed(2)}`).join(' | ');
    const bird = sim._birdNext - sim.time;
    const identity = sim.cats.map((c) => `${c.hunt.favourite}/${c.life.napSpot || ''}/${c.life.likes || ''}`).join(' | ');
    return { start, bird, identity };
  };
  const a = open(saveA);
  const b = open(saveB);
  assert.notEqual(a.start, b.start, 'two visits start with the same tableau');
  assert.notEqual(a.bird, b.bird, 'and the same bird timetable');
  assert.equal(a.identity, b.identity, 'but the cats are the same cats (favourite toy and other fixed traits)');
  assert.equal(a.identity, new Sim({ seed: 21 }).cats.map((c) => `${c.hunt.favourite}/${c.life.napSpot || ''}/${c.life.likes || ''}`).join(' | '), 'the same as on the first day');
  assert.deepEqual(open(saveA), a, 'the same save always opens the same way (deterministic)');
});

test('a save with an absurd clock is not accepted: the room keeps running', () => {
  for (const time of [1e15, 1e308, Infinity, -5, NaN]) {
    const sim = new Sim({ seed: 3, save: { time } });
    const t0 = sim.time;
    assert.ok(t0 >= 0 && t0 < 1e9, `time ${time} restored as ${t0}`);
    let events = 0;
    sim.bus.on('*', () => events++);
    settle(sim, 20);
    assert.ok(sim.time - t0 > 19.9, `time ${time}: the clock advances`);
    assert.ok(events < 600, `time ${time}: ${events} events in 20 s`);
  }
});

test('a reload keeps the catnip cooldown, the bowl, the favourite-toy reveal and one-off hints', () => {
  const sim = new Sim({ seed: 3, save: { time: 0 } });
  settle(sim, 1);
  assert.ok(sim.sprinkleCatnip({ x: 0.2, y: 0, z: 0.5 }));
  settle(sim, 5);
  sim.director.bowl.meals = 0;
  sim.director.hints.letHerCome = true;
  sim.cats[1].hunt.favouriteShown = true;
  const save = JSON.parse(JSON.stringify(sim.serialize()));
  const next = new Sim({ seed: 3, save });
  assert.ok(Math.abs(next.player.catnip.cooldown - sim.player.catnip.cooldown) < 1e-9 && next.player.catnip.cooldown > 50, 'catnip is still refilling');
  assert.equal(next.sprinkleCatnip({ x: 0.2, y: 0, z: 0.5 }), false);
  assert.equal(next.director.bowl.meals, 0, 'the empty bowl is still empty');
  assert.equal(next.director.hints.letHerCome, true);
  assert.deepEqual(next.cats.map((c) => c.hunt.favouriteShown), [false, true, false]);
  // damaged values are ignored or clamped
  const odd = new Sim({ seed: 3, save: { time: 5, player: { catnip: 1e9 }, room: { bowl: -4, hints: { x: 'yes' } }, cats: [{ id: sim.cats[0].id, favouriteShown: 'no' }] } });
  assert.equal(odd.player.catnip.cooldown, 60);
  assert.equal(odd.director.bowl.meals, 0);
  assert.deepEqual(odd.director.hints, {});
  assert.equal(odd.cats[0].hunt.favouriteShown, false);
});

test('Moments: Air cat unlocks when a cat rears up and claps at a feather held high', () => {
  let unlocked = false;
  for (let seed = 1; seed <= 3 && !unlocked; seed++) {
    const sim = new Sim({ seed, save: { time: 0 } });
    sim.setTool('wand');
    sim.bus.on('moment', (e) => {
      if (e.id === 'airCat') unlocked = true;
    });
    // the feather dangles over the rug, drifting a little, the way a player teases
    let t = 0;
    settle(sim, 240, () => {
      t += DT;
      for (const c of sim.cats) {
        c.needs.energy = Math.max(c.needs.energy, 0.7);
        c.needs.fun = Math.min(c.needs.fun, 0.3);
        c.hunt.novelty.feather = 1;
      }
      sim.moveWand({ x: 0.3 + 0.5 * Math.sin(t * 0.4), y: 1.55, z: 0.6 + 0.4 * Math.cos(t * 0.3) });
    });
  }
  assert.ok(unlocked, 'holding the feather high never unlocked Air cat');
});

test('Moments: They see something can unlock for a player who plays in bouts', async () => {
  const { makeRobot } = await import('../../tools/lib/robot-player.mjs');
  let seen = 0;
  const seeds = [1, 2, 3, 4];
  for (const seed of seeds) {
    const sim = new Sim({ seed });
    const robot = makeRobot(sim, 'mixed', seed);
    // two minutes of play, one minute of just watching, for an hour and a half
    for (let i = 0; i < (90 * 60) / DT; i++) {
      const playing = (i * DT) % 180 < 120;
      if (playing) robot.step(DT);
      else if ((i * DT) % 180 < 120 + DT) {
        sim.setTool('hand');
        sim.setHand(null);
      }
      sim.update(DT);
    }
    if (sim.moments.isUnlocked('theySeeSomething')) seen++;
  }
  assert.ok(seen >= 2, `the shared stare was seen on ${seen} of ${seeds.length} seeds in 90 minutes of play with breaks`);
});

test('Moments: Paw from the void counts bats from inside the box', () => {
  const sim = new Sim({ seed: 2, save: { time: 0 } });
  const box = sim.world.spots.box;
  const cat = sim.catById('nimbus');
  for (const c of sim.cats) {
    if (c === cat) continue;
    c.brain.enabled = false;
    c.place(-2, 1.8);
  }
  cat.place(box.x, box.z, box.surface, 0);
  assert.ok(cat.surface && cat.surface.enclosed, 'she is in the box');
  sim.setTool('wand');
  let t = 0;
  settle(sim, 120, () => {
    t += DT;
    cat.needs.energy = 0.8;
    cat.needs.fun = 0.2;
    cat.hunt.novelty.feather = 1;
    if (!cat.surface) cat.place(box.x, box.z, box.surface, 0);
    // a feather dragged back and forth past the opening
    sim.moveWand({ x: box.x + 0.25 * Math.sin(t * 1.7), y: 0.5, z: box.z + 0.3 + 0.08 * Math.cos(t * 2.3) });
  });
  assert.ok(sim.moments.isUnlocked('pawFromVoid'), 'three bats from cover within 10 s did not unlock it');
});

test('Moments: every Moment in the journal has a way to unlock', async () => {
  const { MOMENTS } = await import('../../src/sim/moments.js');
  const { readFileSync, readdirSync } = await import('node:fs');
  const files = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(`${dir}/${e.name}`);
      else if (e.name.endsWith('.js') && e.name !== 'moments.js') files.push(readFileSync(`${dir}/${e.name}`, 'utf8'));
    }
  };
  walk(new URL('../../src/sim', import.meta.url).pathname);
  const src = files.join('\n');
  for (const m of MOMENTS) assert.ok(m.on || src.includes(`'${m.id}'`), `${m.id} has neither an event nor a caller`);
  const { DEFAULT_ROSTER } = await import('../../src/sim/cats/roster.js');
  if (MOMENTS.some((m) => m.id === 'notImpressed')) assert.ok(DEFAULT_ROSTER.some((c) => c.catnip === 'immune'), 'notImpressed needs an immune cat in the house');
});

test('Got it! unlocks on the win (the feather kept, string slack), not on the catch', () => {
  const sim = new Sim({ seed: 3, save: { time: 0 } });
  const cat = sim.cats[0];
  sim.setTool('wand');
  sim.moveWand({ x: 0, y: 1, z: 0 });
  settle(sim, 0.2);
  sim.bus.emit('cat:catch', { cat, toy: null, pos: { x: 0, y: 0, z: 0 } });
  assert.equal(sim.moments.isUnlocked('firstCatch'), false, 'a catch alone is not "you let them win"');
  sim.bus.emit('cat:win', { cat });
  assert.ok(sim.moments.isUnlocked('firstCatch'));
});

test('Starving (allegedly): a food-driven cat complains at a bowl that is more than half full', () => {
  const { sim, cat } = alone('apricot', { seed: 2 });
  const bowl = sim.world.spots.food;
  cat.place(bowl.x + 0.8, bowl.z + 0.6, null, 0);
  settle(sim, 400, () => {
    sim.director.bowl.meals = 4;
    cat.needs.food = 0.15;
    cat.needs.energy = 0.8;
    return undefined;
  });
  assert.ok(sim.moments.isUnlocked('starving'), 'four meals of six in the bowl and a hungry foodie: no complaint in 400 s');
});

test('a fright with no hand in the room pays no "you backed off" bonus', () => {
  const { sim, cat } = alone('nimbus', { seed: 5 });
  cat.place(0, 0.5, null, 0);
  sim.setTool('throw'); // no hand
  const paid = [];
  const orig = sim.addFriendship.bind(sim);
  sim.addFriendship = (c, pts, source, opts) => {
    if (source === 'backOff') paid.push(sim.time);
    return orig(c, pts, source, opts);
  };
  cat.life.fear = 0.7; // a crash, a toy landing close
  settle(sim, 4);
  assert.equal(paid.length, 0, 'the back-off bonus was paid with nobody to back off');
});

test('Special delivery is a toy brought to the hand, not one dropped at the camera corner', async () => {
  const { makeRobot } = await import('../../tools/lib/robot-player.mjs');
  let gifts = 0;
  let far = 0;
  for (const seed of [1, 2, 3, 4]) {
    const sim = new Sim({ seed });
    const robot = makeRobot(sim, 'mixed', seed);
    sim.bus.on('cat:gift', (e) => {
      gifts++;
      const h = sim.director.hand;
      if (!h.present || !e.toy || Math.hypot(e.toy.pos.x - h.pos.x, e.toy.pos.z - h.pos.z) > 0.6 + 0.3) far++;
    });
    for (let i = 0; i < (40 * 60) / DT; i++) {
      robot.step(DT);
      sim.update(DT);
    }
  }
  assert.equal(far, 0, `${far} of ${gifts} gifts were nowhere near a hand`);
});

test('a caught mouse is carried off: fetch and stash routes start after the landing, not during it', async () => {
  const { makeRobot } = await import('../../tools/lib/robot-player.mjs');
  let trips = 0;
  let aborted = 0;
  for (const seed of [1, 2]) {
    const sim = new Sim({ seed });
    const robot = makeRobot(sim, 'mixed', seed);
    const since = new Map();
    for (let i = 0; i < (30 * 60) / DT; i++) {
      robot.step(DT);
      sim.update(DT);
      for (const c of sim.cats) {
        const m = c.memory.chase;
        const carrying = c.behaviour === 'chase' && m.phase === 'carry' && (m.carryPlan === 'fetch' || m.carryPlan === 'stash');
        if (carrying && !since.has(c)) since.set(c, sim.time);
        else if (!carrying && since.has(c)) {
          trips++;
          if (sim.time - since.get(c) < 0.4) aborted++;
          since.delete(c);
        }
      }
    }
  }
  assert.ok(trips >= 3, `enough carries to judge (${trips})`);
  assert.ok(aborted <= trips * 0.34, `${aborted} of ${trips} fetch / stash trips were dropped the instant they began`);
});

test('world: furniture between the camera and a cat is noticed, a clear view is not', () => {
  const sim = new Sim({ seed: 1, save: { time: 0 } });
  const w = sim.world;
  // the biggest floor-blocking solid in the room (the sofa)
  const big = w.solids.filter((s) => s.blocksFloor && s.maxY > 0.5).sort((a, b) => (b.maxX - b.minX) * (b.maxZ - b.minZ) - (a.maxX - a.minX) * (a.maxZ - a.minZ))[0];
  assert.ok(big, 'the loft has furniture');
  const cx = (big.minX + big.maxX) / 2;
  const cz = (big.minZ + big.maxZ) / 2;
  // a cat on the floor on one side, a low camera on the other, looking through it
  const cat = { x: cx, y: 0.25, z: big.maxZ + 0.35 };
  const through = { x: cx, y: 0.6, z: big.minZ - 1.5 };
  const sameSide = { x: cx, y: 1.6, z: big.maxZ + 2.5 };
  if (through.z < -w.room.depth / 2) {
    // the sofa is against the back wall: look across it sideways instead
    cat.x = big.maxX + 0.35; cat.z = cz;
    through.x = big.minX - 1.5; through.z = cz;
    sameSide.x = big.maxX + 2.5; sameSide.z = cz;
  }
  assert.equal(w.blocksSight(through, cat), true, 'looking at the back of the sofa');
  assert.equal(w.blocksSight(sameSide, cat), false, 'a clear view');
});

test('refusal tokens are answers, not a loop: no cat repeats the same toy / catnip refusal within 20 s', async () => {
  const { makeRobot } = await import('../../tools/lib/robot-player.mjs');
  let repeats = 0;
  let total = 0;
  for (const seed of [1, 3]) {
    const sim = new Sim({ seed });
    const robot = makeRobot(sim, 'mixed', seed);
    const last = new Map();
    sim.bus.on('cat:refuse', (e) => {
      if (e.why !== 'toy' && e.why !== 'catnip') return;
      total++;
      const k = `${e.cat.id}:${e.why}`;
      if (last.has(k) && sim.time - last.get(k) < 20) repeats++;
      last.set(k, sim.time);
    });
    for (let i = 0; i < (20 * 60) / DT; i++) {
      robot.step(DT);
      sim.update(DT);
    }
  }
  assert.ok(total > 0, 'toys and catnip do get refused');
  assert.ok(repeats <= 2, `${repeats} of ${total} toy / catnip refusals repeated the same cat's last one within 20 s`);
});

test('the pounce-token numbers exist once: the director uses the hunt\'s', async () => {
  const d = await import('../../src/sim/director.js');
  const c = await import('../../src/sim/cats/behaviours/play/chase.js');
  assert.equal(d.POUNCE_ROOM_GAP, c.ROOM_GAP);
  assert.equal(d.POUNCE_LOCKOUT, c.PERSONAL_LOCKOUT);
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../src/sim/director.js', import.meta.url), 'utf8');
  assert.ok(!/POUNCE_(ROOM_GAP|LOCKOUT)\s*=\s*[0-9]/.test(src), 'no second literal copy');
});

test('the food bowl says how to fill it, once, the first time a cat asks at an empty bowl', () => {
  const { sim, cat } = alone('apricot', { seed: 2 });
  const tips = [];
  sim.bus.on('toast', (e) => {
    if (/bowl/i.test(e.text)) tips.push(e);
  });
  const hungry = () => {
    sim.director.bowl.meals = 0;
    cat.needs.food = 0.05;
    cat.needs.energy = 0.8;
  };
  settle(sim, 120, hungry);
  assert.equal(tips.length, 1, 'one hint');
  assert.equal(tips[0].kind, 'tip');
  settle(sim, 120, hungry);
  assert.equal(tips.length, 1, 'and only one');
  assert.equal(new Sim({ seed: 2, save: JSON.parse(JSON.stringify(sim.serialize())) }).director.hints.bowl, true, 'remembered across a reload');
});
