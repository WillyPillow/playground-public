// The cats' own lives: needs, the room director, friendship, the shy cat, everyday behaviours, Moments.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../../src/sim/sim.js';
import { DEFAULT_ROSTER } from '../../src/sim/cats/roster.js';
import { LIFE } from '../../src/sim/cats/behaviours/life/index.js';
import { MOMENTS, PITY_TRIES } from '../../src/sim/moments.js';
import { SOURCES } from '../../src/sim/friendship.js';
import { LOUD_COOLDOWN, POUNCE_ROOM_GAP, POUNCE_LOCKOUT, LULL_AFTER, BOWL_MAX, affinityOf, bond } from '../../src/sim/director.js';
import { energyBand, addFun, FUN_CAP, itch, mark } from '../../src/sim/cats/needs.js';
import { FEAR } from '../../src/sim/cats/behaviours/life/shy.js';
import { patienceNeeded } from '../../src/sim/cats/behaviours/life/visit.js';
import { checkCat, checkToys } from '../../tools/lib/sim-invariants.mjs';
import { soak } from '../../tools/soak.mjs';

const DT = 1 / 60;
const [APRICOT, INKWELL, NIMBUS] = DEFAULT_ROSTER;

/** A returning-player room (no staged opening) with the given cats; `first` gives a first run instead. */
function room(roster = DEFAULT_ROSTER, { seed = 3, first = false } = {}) {
  return new Sim({ seed, roster, save: first ? null : {} });
}

function run(sim, seconds, each = null) {
  const n = Math.ceil(seconds / DT);
  for (let i = 0; i < n; i++) {
    if (each && each(i * DT) === true) return true;
    sim.update(DT);
    for (const cat of sim.cats) {
      const bad = checkCat(sim, cat);
      assert.equal(bad, null, `${cat.name} [${cat.behaviour}] ${bad}`);
    }
    assert.equal(checkToys(sim), null);
  }
  return false;
}

function phases(sim, cat, name) {
  const seen = new Set();
  return {
    seen,
    tick() {
      if (cat.behaviour === name && cat.brain.current && cat.memory[name].phase) seen.add(cat.memory[name].phase);
    },
  };
}

test('life behaviours are well-formed and unique', () => {
  const names = LIFE.map((b) => b.name);
  assert.equal(new Set(names).size, names.length);
  for (const n of ['idle', 'wander', 'sleep', 'wake', 'loaf', 'groom', 'eat', 'drink', 'scratch', 'perch', 'watch', 'box', 'spook', 'visit', 'greet', 'askFood', 'gift', 'handNap', 'mischief', 'zoomies', 'social', 'soloPlay', 'opening']) assert.ok(names.includes(n), n);
  for (const b of LIFE) assert.ok(typeof b.score === 'function' && typeof b.update === 'function' && b.label, b.name);
});

test('needs: wants stay in range, energy bands, fun caps, itch', () => {
  const sim = room();
  const cat = sim.cats[0];
  assert.ok(cat.life, 'the director gives every cat a life');
  run(sim, 30);
  for (const c of sim.cats) for (const k of ['groom', 'thirst', 'social', 'fear', 'comfort']) assert.ok(c.life[k] >= 0 && c.life[k] <= 1, `${k} ${c.life[k]}`);
  cat.needs.energy = 0.8;
  assert.equal(energyBand(cat), 'full');
  cat.needs.energy = 0.3;
  assert.equal(energyBand(cat), 'short');
  cat.needs.energy = 0.15;
  assert.equal(energyBand(cat), 'flop');
  cat.needs.energy = 0.05;
  assert.equal(energyBand(cat), 'spent');
  cat.needs.fun = 0.5;
  addFun(cat, 5, FUN_CAP.solo);
  assert.equal(cat.needs.fun, 0.7, 'solo play cannot fill the play need: the player always matters');
  cat.needs.fun = 0.9;
  addFun(cat, 5, FUN_CAP.solo);
  assert.equal(cat.needs.fun, 0.9, 'and never lowers it');
  mark(cat, sim, 'x');
  assert.equal(itch(cat, sim, 'x', 60), 0);
});

test('director: awake floor', () => {
  const sim = room();
  const [a, b, c] = sim.cats;
  const d = sim.director;
  for (const x of sim.cats) x.brain.enabled = false;
  assert.equal(d.sleepMod(a), 1);
  b.asleep = true;
  assert.equal(d.sleepMod(a), 0.8, 'all but one of the others asleep');
  c.asleep = true;
  assert.equal(d.sleepMod(a), 0.25, 'all the others asleep');
  a.needs.energy = 0.05;
  assert.equal(d.sleepMod(a), 1, 'unless it is spent');
  // everyone asleep anyway: the best-rested sleeper is told to wake
  a.asleep = true;
  a.needs.energy = 0.5;
  b.needs.energy = 0.7;
  c.needs.energy = 0.3;
  sim.update(DT);
  assert.equal(b.life.wakeNow, true);
  assert.equal(a.life.wakeNow, false);
  assert.equal(d.stats.reliefWakes, 1);
});

test('director: loud budget and pounce token', () => {
  const sim = room();
  const [a, b] = sim.cats;
  const d = sim.director;
  for (const x of sim.cats) x.brain.enabled = false;
  assert.equal(d.loudMod(a), 1);
  assert.ok(d.claimLoud(a));
  assert.equal(d.loudMod(b), 0);
  assert.equal(d.claimLoud(b), false);
  d.releaseLoud(a);
  assert.equal(d.loudMod(b), 0, 'cooling down');
  run(sim, LOUD_COOLDOWN + 0.1);
  assert.equal(d.loudMod(b), 1);
  sim.pointLaser({ x: 0, y: 0, z: 0 });
  sim.pointLaser({ x: 0.5, y: 0, z: 0 });
  assert.equal(d.loudMod(b), 0.2, 'the player is moving a prey tool');
  sim.pointLaser(null);

  assert.ok(d.mayPounce(a) && d.mayPounce(b));
  assert.ok(d.takePounce(a)); // the room has one token: the attention layer's, which the hunt takes the same way
  assert.equal(sim.attention.token.cat, a);
  assert.ok(d.mayPounce(a));
  assert.equal(d.mayPounce(b), false, 'one cat at a time');
  d.pounceLanded(a);
  assert.equal(d.mayPounce(b), false, 'room-wide gap');
  run(sim, POUNCE_ROOM_GAP + 0.05);
  assert.ok(d.mayPounce(b));
  assert.equal(d.mayPounce(a), false, 'personal lockout');
  run(sim, POUNCE_LOCKOUT - POUNCE_ROOM_GAP);
  assert.ok(d.mayPounce(a));
  // a token is never held for ever
  d.takePounce(b);
  run(sim, 4.2);
  assert.equal(d.pounce.cat, null);
});

test('director: lull breaker nudges one quiet cat', () => {
  const quiet = { name: 'loaf', label: 'loafing', score: () => 0.5, update: () => false };
  const sim = new Sim({ seed: 5, save: {}, behaviours: [quiet] });
  run(sim, LULL_AFTER + 2);
  assert.ok(sim.director.stats.nudges >= 1);
  const nudged = sim.cats.filter((c) => c.life.lullUntil > sim.time);
  assert.equal(nudged.length, 1);
  assert.equal(sim.director.quietMod(nudged[0], 'loaf'), 0.3);
  assert.equal(sim.director.quietMod(nudged[0], 'watch'), 0.5);
  assert.ok(sim.director.cutShort(nudged[0]));
});

test('friendship: capped sources, cat-initiated counts double, never lost', () => {
  const sim = room();
  const cat = sim.cats[0];
  for (const x of sim.cats) x.brain.enabled = false;
  for (let i = 0; i < 200; i++) sim.addFriendship(cat, 0.5, 'pet');
  assert.equal(cat.friendship.points, SOURCES.pet.cap, 'at most 12 a minute from petting');
  run(sim, 61);
  sim.addFriendship(cat, 0.5, 'pet');
  assert.equal(cat.friendship.points, SOURCES.pet.cap + 0.5, 'the window rolls over');
  const before = cat.friendship.points;
  sim.addFriendship(cat, -5);
  sim.addFriendship(cat, NaN, 'pet');
  sim.friendship.dip(cat, 0.5);
  assert.equal(cat.friendship.points, before, 'a bap or bolt costs nothing');
  assert.equal(cat.life.comfort, 0.5);
  run(sim, 26);
  assert.equal(cat.life.comfort, 1, 'comfort is back within 30 s');
  // treats: +2 for the first three in two minutes, then +0.5
  const b = sim.cats[1];
  for (let i = 0; i < 5; i++) sim.addFriendship(b, 2, 'treat');
  assert.equal(b.friendship.points, 3 * 2 + 2 * 0.5);
  // what the cat started counts double
  const c = sim.cats[2];
  sim.addFriendship(c, 1, 'bunt', { initiated: true });
  assert.equal(c.friendship.points, 2);
  // an unnamed source is granted as given (older callers)
  sim.addFriendship(c, 7);
  assert.equal(c.friendship.points, 9);
  // +5 the first time a Moment involves a cat, and levels are announced
  const levels = [];
  sim.bus.on('cat:friendship', (e) => levels.push(e.level));
  assert.ok(sim.moments.trigger('boxCat', c));
  assert.equal(c.friendship.points, 14);
  sim.addFriendship(c, 1);
  assert.deepEqual(levels, [1]);
});

test('moments: the full set of 28, pity rule, credit, save and restore', () => {
  assert.equal(MOMENTS.length, 28); // 30 in the design; two had no way to happen (no jump failure, no immune cat) and were removed
  assert.equal(new Set(MOMENTS.map((m) => m.id)).size, 28);
  for (const m of MOMENTS) assert.ok(m.title && m.text && m.hint && m.trigger && ['firsts', 'play', 'home', 'trust'].includes(m.tier), m.id);
  const sim = room();
  const cat = sim.cats[2];
  let ok = 0;
  let tries = 0;
  while (!ok && tries < 20) {
    tries++;
    ok = sim.moments.roll('blep', cat, 0) ? 1 : 0;
  }
  assert.equal(tries, PITY_TRIES, 'a chance-based Moment is forced on the fifth try');
  const got = [];
  sim.bus.on('moment', (m) => got.push(m));
  assert.ok(sim.moments.trigger('blep', cat));
  assert.equal(sim.moments.trigger('blep', sim.cats[0]), false, 'once per save');
  assert.equal(got.length, 1);
  assert.equal(got[0].cat, cat);
  assert.ok(got[0].text.includes('Nimbus'));
  const again = new Sim({ seed: 3, save: JSON.parse(JSON.stringify(sim.serialize())) });
  assert.ok(again.moments.isUnlocked('blep'));
  assert.equal(again.moments.list().find((m) => m.id === 'blep').catName, 'Nimbus');
  assert.equal(again.director.firstRun, false);
  assert.equal(again.director.opening.active, false);
});

test('sleep: settle chain, asleep, wake chain; power nap after play is 45-60 s', () => {
  const sim = room([APRICOT]);
  const cat = sim.cats[0];
  const ev = [];
  sim.bus.on('cat:sleep', () => ev.push(['sleep', sim.time]));
  sim.bus.on('cat:wake', () => ev.push(['wake', sim.time]));
  cat.needs.energy = 0.06;
  cat.needs.food = 1;
  const ph = phases(sim, cat, 'sleep');
  const wk = phases(sim, cat, 'wake');
  const seen = new Set();
  run(sim, 260, () => {
    ph.tick();
    wk.tick();
    seen.add(cat.behaviour);
    if (cat.asleep) assert.equal(cat.pose.eyeOpen, 0);
    return ev.length >= 2 && cat.behaviour !== 'wake' && cat.behaviour !== 'sleep';
  });
  assert.deepEqual(ev.map((e) => e[0]), ['sleep', 'wake']);
  for (const p of ['sniff', 'down', 'asleep']) assert.ok(ph.seen.has(p), `sleep phase ${p}`);
  for (const p of ['eyes', 'yawn', 'stretch', 'steps']) assert.ok(wk.seen.has(p), `wake phase ${p}`);
  assert.ok(cat.needs.energy > 0.7);
  const nap = ev[1][1] - ev[0][1];
  assert.ok(nap > 40 && nap < 170, `nap of ${nap.toFixed(0)} s`);

  // worn out by the player: a power nap
  const sim2 = room([INKWELL]);
  const c2 = sim2.cats[0];
  const ev2 = [];
  sim2.bus.on('cat:sleep', () => ev2.push(sim2.time));
  sim2.bus.on('cat:wake', () => ev2.push(sim2.time));
  sim2.director.preyAt = sim2.time;
  c2.needs.energy = 0.05;
  c2.needs.food = 1;
  c2.brain.force('sleep');
  run(sim2, 120, () => ev2.length >= 2);
  assert.equal(ev2.length, 2);
  assert.ok(ev2[1] - ev2[0] >= 44 && ev2[1] - ev2[0] <= 61, `power nap of ${(ev2[1] - ev2[0]).toFixed(1)} s`);
  assert.ok(c2.needs.energy >= 0.55);
});

test('everyday: eat at the bowl, drink, groom, scratch, watch the bird and chatter, sit in the box, perch', () => {
  const sim = room([INKWELL]);
  const cat = sim.cats[0];
  const count = {};
  sim.bus.on('*', (type) => (count[type] = (count[type] || 0) + 1));
  const go = (name, seconds) => {
    cat.brain.cooldowns = {};
    assert.ok(cat.brain.force(name), name);
    let done = false;
    run(sim, seconds, () => {
      done = cat.brain.current === null || cat.behaviour !== name;
      return done;
    });
    return done;
  };
  cat.needs.food = 0.2;
  cat.needs.energy = 0.9;
  const meals = sim.director.bowl.meals;
  go('eat', 60);
  assert.ok(count['cat:bite'] >= 10);
  assert.ok(cat.needs.food > 0.8);
  assert.equal(sim.director.bowl.meals, meals - 1);
  assert.ok(cat.life.groom >= 0.3, 'a face wash is due after a meal');
  cat.life.thirst = 0.9;
  go('drink', 40);
  assert.ok(count['cat:lap'] >= 15 && cat.life.thirst < 0.1);
  cat.life.groom = 0.9;
  let groomed = false;
  cat.brain.force('groom');
  run(sim, 30, () => {
    groomed = groomed || (cat.pose.action && cat.pose.action.name === 'groom');
    return cat.behaviour !== 'groom' || !cat.brain.current;
  });
  assert.ok(groomed && cat.life.groom < 0.65);
  go('scratch', 40);
  assert.ok(count['cat:scratch'] >= 8);
  // the bird
  sim.bird.present = true;
  sim._birdLeave = sim.time + 30;
  cat.brain.cooldowns = {};
  cat.brain.force('watch');
  let chatter = 0;
  run(sim, 25, () => {
    if (cat.pose.action && cat.pose.action.name === 'chatter') chatter += DT;
  });
  assert.ok(chatter >= 2, `chattered ${chatter.toFixed(1)} s`);
  assert.ok(sim.moments.isUnlocked('ekEkEk'));
  assert.equal(cat.pose.tail, 'twitch');
  sim.bird.present = false;
  cat.brain.clear();
  // the box
  cat.needs.fun = 0.95;
  cat.life.groom = cat.life.thirst = 0;
  cat.place(0.3, 0.4, null, 0);
  cat.setPosture('stand');
  cat.brain.cooldowns = {};
  sim.director.lively.at = sim.time; // (a lone quiet cat would be nudged on by the lull breaker)
  cat.brain.force('box');
  run(sim, 20, () => sim.moments.isUnlocked('boxCat'));
  assert.ok(sim.moments.isUnlocked('boxCat'));
  assert.equal(count['cat:box'], 1);
  assert.equal(cat.surface.id, 'box.floor');
  // a perch
  cat.brain.clear();
  cat.brain.cooldowns = {};
  cat.brain.force('perch');
  let high = false;
  run(sim, 30, () => {
    high = high || (cat.memory.perch.phase === 'sit' && cat.pos.y >= 0.9);
    return high;
  });
  assert.ok(high, 'reached a perch 0.9 m or more up');
});

test('shy cat: a fast hand frightens her (freeze, bolt, hide, peek); friendship is untouched', () => {
  const sim = room([NIMBUS, APRICOT]);
  const [shy, boldCat] = sim.cats;
  boldCat.brain.enabled = false;
  boldCat.place(-1.8, 1.4, null, 0);
  shy.place(0, 0.2, null, 0);
  shy.setPosture('sit');
  shy.needs.energy = 0.9;
  boldCat.place(0.4, 0.2, null, 0);
  shy.friendship.points = 3;
  sim.setTool('hand');
  const ph = phases(sim, shy, 'spook');
  let peak = 0;
  // the hand swoops in from behind at 3 m/s
  run(sim, 30, (t) => {
    const z = Math.max(-0.1, -2 + 3 * t);
    if (t < 1.5) sim.setHand({ x: 0, y: 0.2, z });
    else sim.setHand({ x: 2.2, y: 0.3, z: 1.8 }); // and backs right off
    peak = Math.max(peak, shy.life.fear);
    ph.tick();
    return t > 3 && shy.behaviour !== 'spook';
  });
  assert.ok(peak >= FEAR.retreat, `fear peaked at ${peak.toFixed(2)}`);
  assert.ok(boldCat.life.fear < FEAR.freeze, 'the bold cat next to her did not mind');
  for (const p of ['freeze', 'retreat', 'hide', 'peek']) assert.ok(ph.seen.has(p), `spook phase ${p}`);
  // a crash on top of that: she bolts, flat out, tail low
  sim.setHand(null);
  shy.place(-2.0, -1.2, null, 0);
  shy.life.fear = 0.95;
  let top = '';
  let tail = '';
  run(sim, 30, (t) => {
    ph.tick();
    if (shy.behaviour === 'spook' && shy.memory.spook.phase === 'bolt' && shy.moving) {
      top = shy.motor.gait;
      tail = shy.pose.tail;
    }
    return t > 3 && shy.behaviour !== 'spook';
  });
  assert.ok(ph.seen.has('bolt'));
  assert.equal(top, 'run', 'flat out (the motor slows the last steps before the hop into the box)');
  assert.equal(tail, 'low');
  assert.ok(shy.friendship.points >= 3, 'never lost');
  assert.ok(shy.life.fear < FEAR.freeze, 'and she calmed down');
  assert.equal(shy.moodHint, null);
});

test('trust game: slow and still wins; a still hand gets sniffed; friends bunt and follow', () => {
  assert.ok(patienceNeeded({ friendship: { level: 0 }, personality: { bold: 0.1 } }) > 8);
  assert.equal(patienceNeeded({ friendship: { level: 1 }, personality: { bold: 0.1 } }), 4);
  assert.equal(patienceNeeded({ friendship: { level: 3 }, personality: { bold: 0.1 } }), 1.5);

  const sim = room([APRICOT]);
  const cat = sim.cats[0];
  cat.place(0, 0, null, 0);
  cat.needs.energy = 0.9;
  cat.needs.food = 0.9;
  cat.needs.affection = 0.2;
  sim.setTool('hand');
  const hand = { x: 1.2, y: 0.15, z: 0.8 };
  // a hand that keeps waving is not approached
  run(sim, 8, (t) => sim.setHand({ x: hand.x + 0.4 * Math.sin(t * 6), y: hand.y, z: hand.z }));
  assert.notEqual(cat.behaviour, 'visit');
  const ph = phases(sim, cat, 'visit');
  run(sim, 60, () => {
    sim.setHand(hand);
    ph.tick();
    return sim.moments.isUnlocked('helloYou') && cat.behaviour !== 'visit';
  });
  assert.ok(sim.moments.isUnlocked('helloYou'), 'the feline handshake');
  assert.ok(ph.seen.has('go') && ph.seen.has('sniff') && ph.seen.has('sit'));
  assert.ok(!ph.seen.has('bunt'), 'a stranger does not bunt');
  assert.ok(cat.friendship.points >= 4 + 5, 'sniff (x2: her idea) and the Moment');

  // at level 3 the visit goes on to a head bunt and following the hand
  sim.addFriendship(cat, 100);
  assert.ok(cat.friendship.level >= 3);
  cat.brain.cooldowns = {};
  cat.needs.affection = 0.1;
  const ph2 = phases(sim, cat, 'visit');
  let headbutt = false;
  run(sim, 60, (t) => {
    sim.setHand(ph2.seen.has('follow') ? { x: hand.x - 0.8, y: hand.y, z: hand.z - 0.5 } : hand);
    ph2.tick();
    headbutt = headbutt || (cat.pose.action && cat.pose.action.name === 'headbutt');
    return ph2.seen.has('sit') && cat.behaviour !== 'visit';
  });
  assert.ok(ph2.seen.has('bunt') && ph2.seen.has('follow') && headbutt);
});

test('hand nap: a drowsy friend falls asleep on a still hand and wakes when it leaves', () => {
  const sim = room([APRICOT]);
  const cat = sim.cats[0];
  cat.place(0, 0, null, 0);
  sim.addFriendship(cat, 110);
  cat.needs.energy = 0.4;
  cat.needs.food = 0.9;
  sim.setTool('hand');
  const hand = { x: 0.8, y: 0.05, z: 0.6 };
  const pts = cat.friendship.points;
  run(sim, 90, () => {
    sim.setHand(hand);
    cat.needs.energy = Math.min(cat.needs.energy, 0.45);
    return sim.moments.isUnlocked('cantMove');
  });
  assert.equal(cat.behaviour, 'handNap');
  assert.ok(cat.asleep && sim.moments.isUnlocked('cantMove'));
  assert.equal(sim.director.hand.parkedBy, cat);
  assert.ok(cat.friendship.points >= pts + 4 + 5, '+1 per 5 s and the Moment');
  let woke = false;
  sim.bus.on('cat:wake', () => (woke = true));
  run(sim, 1, () => sim.setHand({ x: -1.5, y: 0.3, z: -0.5 }));
  assert.ok(woke && !cat.asleep);
  assert.equal(sim.director.hand.parkedBy, null);
});

test('hunger is a request: empty bowl, follow me, refill pays', () => {
  const sim = room([APRICOT]);
  const cat = sim.cats[0];
  const d = sim.director;
  cat.place(0.5, 0.5, null, 0);
  cat.needs.energy = 0.9;
  cat.needs.food = 0.15;
  d.bowl.meals = 0;
  d.bowl.emptyAt = sim.time;
  const ph = phases(sim, cat, 'askFood');
  const said = [];
  const emotes = [];
  sim.bus.on('cat:vocal', (e) => said.push(e.kind));
  sim.bus.on('cat:emote', (e) => emotes.push(e.emote));
  run(sim, 20, () => {
    ph.tick();
    return ph.seen.has('wait');
  });
  for (const p of ['come', 'meow', 'lead', 'wait']) assert.ok(ph.seen.has(p), `askFood phase ${p}`);
  assert.ok(said.includes('meow'));
  assert.ok(emotes.includes('hungry'));
  assert.equal(d.bowl.requestedBy, cat);
  assert.equal(cat.mood, 'hungry');
  const pts = cat.friendship.points;
  assert.ok(d.refillBowl());
  assert.equal(d.bowl.meals, BOWL_MAX);
  assert.equal(cat.friendship.points, pts + 5);
  assert.equal(d.refillBowl(), false);
  let ate = false;
  run(sim, 30, () => {
    ate = ate || cat.behaviour === 'eat';
    return cat.needs.food > 0.8;
  });
  assert.ok(ate && cat.needs.food > 0.8);
});

test('mischief: the look comes first, two taps, the push, the Moment goes to the culprit', () => {
  const sim = room([INKWELL]);
  const cat = sim.cats[0];
  cat.needs.energy = 0.9;
  cat.needs.food = 0.9;
  const log = [];
  sim.bus.on('prop:nudge', (e) => log.push(['nudge', sim.time, e.cat]));
  sim.bus.on('prop:fall', (e) => log.push(['fall', sim.time, e.cat]));
  sim.bus.on('prop:land', () => log.push(['land', sim.time]));
  cat.brain.force('mischief');
  assert.equal(sim.director.loud.cat, cat);
  let stareAt = -1;
  let lookedAtPlayer = false;
  run(sim, 40, () => {
    const m = cat.memory.mischief;
    if (cat.behaviour === 'mischief' && m.phase === 'stare' && stareAt < 0) stareAt = sim.time;
    if (cat.behaviour === 'mischief' && m.phase === 'stare2' && cat.pose.lookAt) lookedAtPlayer = lookedAtPlayer || Math.abs(cat.pose.lookAt.x - sim.director.presence.x) < 1e-9;
    return cat.behaviour !== 'mischief' || !cat.brain.current;
  });
  const kinds = log.map((l) => l[0]);
  assert.deepEqual(kinds, ['nudge', 'nudge', 'fall', 'land']);
  assert.ok(stareAt > 0 && log[0][1] - stareAt >= 1.3, 'eye contact for over a second before the first tap');
  assert.ok(lookedAtPlayer, 'and again before the push');
  assert.ok(log[2][1] - log[1][1] >= 1.6, 'the pause before the push is the player\'s window');
  assert.equal(log[2][2], cat);
  assert.ok(sim.moments.isUnlocked('propDown'));
  assert.equal(sim.moments.unlocked.propDown.cat, 'Inkwell');
  assert.equal(sim.director.loud.cat, null);
  assert.ok(sim.director.loud.freeAt > sim.time, 'the loud slot cools down');
});

test('cat-to-cat: affinity matrix, drift is clamped, friends socialise', () => {
  const sim = room();
  const [a, i, n] = sim.cats;
  assert.equal(affinityOf(a, i), 0.75);
  assert.equal(affinityOf(n, a), 0.6);
  assert.equal(affinityOf(i, n), 0.35);
  for (let k = 0; k < 40; k++) bond(a, i);
  assert.ok(Math.abs(affinityOf(a, i) - 0.9) < 1e-9, 'drift stops at +0.15');
  n.brain.enabled = false;
  i.brain.enabled = false;
  i.place(0.5, 0.5, null, 0);
  i.setPosture('sit');
  i.behaviour = 'idle';
  a.place(-0.8, 0.2, null, 0);
  a.life.social = 1;
  a.brain.force('social');
  assert.equal(a.memory.social.other, i);
  const ph = phases(sim, a, 'social');
  run(sim, 30, () => {
    ph.tick();
    return a.behaviour !== 'social' || !a.brain.current;
  });
  assert.ok(ph.seen.has('nose') && ph.seen.has('stay'));
  assert.ok(a.life.social < 0.5);
  assert.ok(a.distTo(i.pos) < 0.8);
});

test('voice: six seconds between a cat\'s meows, one call at a time in the room', () => {
  const sim = room();
  const [a, b] = sim.cats;
  for (const x of sim.cats) x.brain.enabled = false;
  const d = sim.director;
  assert.ok(d.mayVocalise(a, 'meow'));
  assert.equal(d.mayVocalise(b, 'trill'), false, 'room gap of 1.5 s');
  assert.ok(d.mayVocalise(b, 'purr'), 'purrs are not calls');
  run(sim, 1.6);
  assert.ok(d.mayVocalise(b, 'trill'));
  run(sim, 1.6);
  assert.equal(d.mayVocalise(a, 'meow'), false, 'her own meow gap');
  assert.ok(d.mayVocalise(a, 'mrrp'));
  run(sim, 3);
  assert.ok(d.mayVocalise(a, 'meow'));
});

test('first run: staged cast, heads on the player, the host greets at the first gesture; it all yields', () => {
  const sim = room(DEFAULT_ROSTER, { first: true, seed: 7 });
  const d = sim.director;
  const [apricot, inkwell, nimbus] = sim.cats;
  assert.ok(d.firstRun && d.opening.active);
  assert.equal(d.opening.roles.host, apricot);
  assert.equal(d.opening.roles.gremlin, inkwell);
  assert.equal(d.opening.roles.shy, nimbus);
  assert.ok(d.opening.prop && d.opening.prop.fallen, 'something is already on the floor in front of the gremlin');
  assert.equal(nimbus.surface.id, 'box.floor');
  let bats = 0;
  sim.bus.on('cat:bat', (e) => (bats += e.cat === inkwell ? 1 : 0));
  run(sim, 8);
  for (const c of sim.cats) assert.equal(c.behaviour, 'opening', c.name);
  assert.equal(apricot.posture, 'sit');
  assert.ok(apricot.pose.lookAt && nimbus.pose.lookAt, 'they are looking at you');
  assert.ok(bats >= 2, 'the gremlin is batting her loot');
  assert.equal(nimbus.surface.id, 'box.floor');
  // the first gesture: the host trills, trots over and says hello within a few seconds
  let greeted = -1;
  const said = [];
  sim.bus.on('cat:greet', (e) => (greeted = e.cat === apricot ? sim.time : greeted));
  sim.bus.on('cat:vocal', (e) => e.cat === apricot && said.push(e.kind));
  const t0 = sim.time;
  sim.setTool('hand');
  run(sim, 10, () => {
    sim.setHand({ x: 1.0, y: 0.15, z: 1.2 });
    return greeted >= 0;
  });
  assert.ok(greeted >= 0 && greeted - t0 < 6, `greeted after ${(greeted - t0).toFixed(1)} s`);
  assert.ok(said.includes('trill'));
  assert.equal(apricot.pose.tail, 'up');
  // real prey makes the gremlin drop her game at once
  sim.setTool('laser');
  run(sim, 6, (t) => sim.pointLaser({ x: -0.6 + 0.5 * Math.sin(t * 2), y: 0, z: 0.2 + 0.4 * Math.cos(t * 3) }));
  assert.notEqual(inkwell.behaviour, 'opening');
  sim.pointLaser(null);
  run(sim, 60);
  assert.equal(d.opening.active, false, 'the opening is over after a minute');
  assert.ok(sim.cats.every((c) => c.behaviour !== 'opening'));
});

test('returning player: friends greet at the door (Welcome home), strangers do not', () => {
  const first = room();
  first.addFriendship(first.cats[0], 120);
  const sim = new Sim({ seed: 9, save: JSON.parse(JSON.stringify(first.serialize())) });
  sim.director.restForNewSession();
  assert.ok(sim.cats.filter((c) => c.needs.energy >= 0.7).length >= 2, 'at least two cats ready to play');
  const greeters = [];
  sim.bus.on('cat:greet', (e) => greeters.push(e.cat.name));
  run(sim, 20);
  assert.deepEqual(greeters, ['Apricot']);
  assert.ok(sim.moments.isUnlocked('welcomeHome'));
});

test('the room: 10 idle and 10 busy minutes with no violations, never all asleep, something always going on', () => {
  for (const player of ['idle', 'mixed']) {
    const r = soak({ minutes: 10, seed: 11, player });
    assert.equal(r.violationCount, 0, r.violations.join('\n'));
    const st = r.sim.director.stats;
    const total = st.asleep.reduce((a, b) => a + b, 0);
    assert.ok(st.asleep[3] / total < 0.01, `${player}: all asleep ${((st.asleep[3] / total) * 100).toFixed(1)}%`);
    assert.ok(st.maxLull < 60, `${player}: longest lull ${st.maxLull.toFixed(0)} s`);
    for (const c of r.cats) {
      const s = c.share.sleep || 0;
      assert.ok(s < 0.5, `${player}: ${c.name} slept ${(s * 100).toFixed(0)}%`);
    }
  }
});
