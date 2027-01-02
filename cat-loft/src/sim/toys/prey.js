// Prey scoring: how much a moving thing looks like prey to a given cat, and the per-cat hunt bookkeeping built
// on it (interest that has to be earned, per-toy novelty, a favourite toy, laser frustration).
// Numbers follow docs/design/cat-behaviour.md, recommendation 2 and appendix E.

import { clamp, clamp01, lerp, smoothstep } from '../../core/math.js';

/** The things a cat can hunt, and the keys of cat.hunt.novelty. */
export const TOY_KEYS = Object.freeze(['laser', 'feather', 'ball', 'yarn', 'mouse']);
export const TOY_NAMES = Object.freeze({ laser: 'the red dot', feather: 'the feather wand', ball: 'the bell ball', yarn: 'the yarn', mouse: 'the toy mouse' });

/** Per-archetype hunting style (appendix E). commit and reach come from the formulas; skill is the lead on a moving target. */
export const HUNT_STYLE = Object.freeze({
  cuddlebug: { skill: 0.5 },
  hunter: { skill: 0.9 },
  loaf: { skill: 0.4 },
  wallflower: { skill: 0.7 },
  gremlin: { skill: 0.8 },
  diva: { skill: 1.0 },
  cat: { skill: 0.7 },
});

export const APPEAL_FLOOR = 0.13;
/** seconds a thrown toy stays prey after it comes to rest */
export const FRESH_SECONDS = 5;
export const BORED_AFTER = 6;
export const CATCH_RADIUS = 0.14;
export const NOVELTY_MIN = 0.35;
export const NOVELTY_MAX = 1.15;

/** interest needed before a cat commits to a hunt: 0.2 + 0.55 (1 - playful). */
export const commitThreshold = (cat) => 0.2 + 0.55 * (1 - cat.personality.playful);
/** how far a cat can pounce or leap, m: 0.7 + 0.8 energetic (0.5 + 0.5 energy). */
export const maxReach = (cat) => 0.7 + 0.8 * cat.personality.energy * (0.5 + 0.5 * cat.needs.energy);
/** flight time of a pounce over `dist` metres. */
export const pounceTime = (dist) => clamp(0.22 + 0.11 * dist, 0.26, 0.48);
/** wiggle length in seconds: U(0.5, 1.3) + 0.5 (1 - energetic). */
export const wiggleTime = (cat, rng) => rng.range(0.5, 1.3) + 0.5 * (1 - cat.personality.energy);
/** fixate length in seconds: U(0.5, 1.5) + 0.8 (1 - energetic). */
export const fixateTime = (cat, rng) => rng.range(0.5, 1.5) + 0.8 * (1 - cat.personality.energy);
export const huntSkill = (cat) => (HUNT_STYLE[cat.archetype] || HUNT_STYLE.cat).skill;

/**
 * How prey-like a lure moves, from this cat's point of view. 0..1.
 * Peaks at 0.4 - 1.6 m/s, likes motion across or away, stop-and-go (+40%) and things that just slipped out of
 * sight (+50%); drops to 0.3 for things charging the face and to zero above 5 m/s.
 * @param {{pos:{x:number,y:number,z:number}}} cat
 * @param {import('./toys.js').Lure} l
 * @param {number} now     sim time
 * @param {boolean} [peek] the lure went out of this cat's sight less than 3 s ago
 */
export function preyScore(cat, l, now, peek = false) {
  const dx = l.pos.x - cat.pos.x;
  const dz = l.pos.z - cat.pos.z;
  const d = Math.hypot(dx, dz, l.pos.y - cat.pos.y - 0.25);
  const v = l.speed;
  if (!(v >= 0) || !(d >= 0)) return 0;
  // a thrown toy that has only just stopped may run again: it stays prey for a few seconds (then it is a thing to poke)
  const fresh = l.toy && l.toy.resting && l.toy.restAt !== undefined && !l.toy.poked && now - l.toy.restAt < FRESH_SECONDS;
  const speed = v < 0.05 ? (fresh ? 0.7 : 0.15) : v < 0.4 ? lerp(0.4, 1, v / 0.4) : v <= 1.6 ? 1 : v < 5 ? lerp(1, 0.15, (v - 1.6) / 3.4) : 0;
  let away = 0;
  const h = Math.hypot(dx, dz);
  if (v > 0.05 && h > 1e-3) away = (l.vel.x * dx + l.vel.z * dz) / (v * h);
  const dir = away < -0.6 && d < 1 ? 0.3 : 0.85 + 0.25 * Math.max(away, 0);
  const stopGo = now - l.stopGoAt < 2 ? 1.4 : 1;
  const range = d < 0.25 ? 0.6 : d < 3 ? 1 : d < 7 ? lerp(1, 0.2, (d - 3) / 4) : 0;
  return clamp01(speed * dir * stopGo * (peek ? 1.5 : 1) * range);
}

/** @returns the persistent hunt state kept on cat.hunt */
export function makeHuntState(cat) {
  const novelty = {};
  for (const k of TOY_KEYS) novelty[k] = 1;
  return {
    /** earned interest in the current candidate, -0.5..1; the hunt starts when it reaches commitThreshold */
    interest: 0,
    /** the candidate: its lure kind and (for throwables) the toy */
    key: null,
    toy: null,
    appeal: 0,
    prey: 0,
    visible: true,
    lostAt: -99,
    /** per-toy novelty 0.35..1.15 */
    novelty,
    /** hidden favourite toy: interest and play XP x1.5 */
    favourite: cat.favouriteToy || TOY_KEYS[(cat.idRng || cat.rng).fork('favourite').int(0, TOY_KEYS.length - 1)],
    favouriteShown: false,
    /** laser frustration 0..1 (+0.14 per bare-dot landing, -0.006/s) */
    frustration: 0,
    misses: 0,
    engaged: false,
    lock: false,
    boredFor: 0,
    /** the designated-responder rule halves this for the best-suited cat when nobody engages */
    commitScale: 1,
    lastPounceAt: -99,
    lastLaserPounceAt: -99,
    protestDue: false,
    protestAt: -999,
    ignoreLaserUntil: 0,
    /** a toy it could not get at: left alone until ignoreToyUntil */
    ignoreToy: null,
    ignoreToyUntil: 0,
    pounces: 0,
    catches: 0,
    noticed: {},
  };
}

/** preyScore x novelty x drive x playfulness x energy: what the interest integrates. */
export function appealOf(cat, l, now, peek) {
  const h = cat.hunt;
  const p = cat.personality;
  const drive = 0.45 + 0.55 * (1 - cat.needs.fun);
  const fav = l.kind === h.favourite ? 1.5 : 1;
  return preyScore(cat, l, now, peek) * h.novelty[l.kind] * fav * drive * (0.3 + 0.9 * p.playful) * smoothstep(0.08, 0.3, cat.needs.energy);
}

const huntable = (l, cat, now) =>
  l.kind in cat.hunt.novelty && !(l.kind === 'laser' && now < cat.hunt.ignoreLaserUntil) && !(l.heldBy && l.heldBy !== cat) && !(l.toy && l.toy === cat.hunt.ignoreToy && now < cat.hunt.ignoreToyUntil);

export const EYE_HEIGHT = 0.28;

/**
 * Line of sight along the floor: false when a solid that stands on the floor and is taller than a cat's eye
 * crosses the segment. (world.lineClear is a walking test: it also fails near walls and furniture edges.)
 */
export function sightClear(world, ax, az, bx, bz) {
  const solids = world.solids;
  const dx = bx - ax;
  const dz = bz - az;
  for (let i = 0; i < solids.length; i++) {
    const s = solids[i];
    if (s.maxY < EYE_HEIGHT || s.minY > EYE_HEIGHT) continue;
    // slab test against the box, shrunk a little so a toy lying against furniture is still seen
    const x0 = s.minX + 0.04;
    const x1 = s.maxX - 0.04;
    const z0 = s.minZ + 0.04;
    const z1 = s.maxZ - 0.04;
    if (x0 >= x1 || z0 >= z1) continue;
    let t0 = 0;
    let t1 = 1;
    if (Math.abs(dx) < 1e-9) {
      if (ax < x0 || ax > x1) continue;
    } else {
      let ta = (x0 - ax) / dx;
      let tb = (x1 - ax) / dx;
      if (ta > tb) {
        const sw = ta;
        ta = tb;
        tb = sw;
      }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 > t1) continue;
    }
    if (Math.abs(dz) < 1e-9) {
      if (az < z0 || az > z1) continue;
    } else {
      let ta = (z0 - az) / dz;
      let tb = (z1 - az) / dz;
      if (ta > tb) {
        const sw = ta;
        ta = tb;
        tb = sw;
      }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 > t1) continue;
    }
    return false;
  }
  return true;
}

/** The live lure a cat's hunt state points at, or null. */
export function targetLure(cat, sim) {
  const h = cat.hunt;
  if (!h.key) return null;
  const lures = sim.toys.lures();
  for (let i = 0; i < lures.length; i++) {
    const l = lures[i];
    if (l.kind === h.key && l.toy === h.toy) return l;
  }
  return null;
}

/**
 * Per-tick bookkeeping for one cat: picks the most appealing lure (sticky while hunting), integrates interest,
 * drifts novelty and frustration. Runs whether or not the cat is hunting.
 */
export function trackPrey(cat, sim, dt) {
  const h = cat.hunt;
  const now = sim.time;
  h.frustration = Math.max(0, h.frustration - 0.006 * dt);
  for (let i = 0; i < TOY_KEYS.length; i++) {
    const k = TOY_KEYS[i];
    const n = h.novelty[k];
    if (h.engaged && k === h.key) h.novelty[k] = Math.max(NOVELTY_MIN, n - 0.004 * dt);
    else if (n < 1) h.novelty[k] = Math.min(1, n + 0.003 * dt);
  }
  let best = null;
  let bestAppeal = 0;
  let bestPrey = 0;
  let current = null;
  if (!cat.asleep) {
    const lures = sim.toys.lures();
    for (let i = 0; i < lures.length; i++) {
      const l = lures[i];
      if (!huntable(l, cat, now)) continue;
      const isCurrent = l.kind === h.key && l.toy === h.toy;
      if (isCurrent) current = l;
      if (h.lock && !isCurrent) continue;
      let a = appealOf(cat, l, now, isCurrent && !h.visible && now - h.lostAt < 3);
      const raw = a;
      if (isCurrent && h.engaged) a = a * 1.3 + 0.02; // hysteresis: stay on the one being hunted
      if (a > bestAppeal || (h.lock && isCurrent)) {
        bestAppeal = a;
        best = l;
        bestPrey = raw;
      }
    }
  }
  if (h.lock && current) best = current;
  if (!best) {
    if (!h.lock) {
      h.key = null;
      h.toy = null;
    }
    h.appeal = 0;
    h.prey = 0;
  } else {
    if (best.kind !== h.key || best.toy !== h.toy) {
      h.key = best.kind;
      h.toy = best.toy;
      h.visible = true;
      // a new candidate starts from scratch: neither the last one's head start nor the debt run up while
      // there was nothing to hunt (the negative values for a stuck toy are set after this)
      if (!h.engaged) h.interest = Math.max(0, Math.min(h.interest, 0.1));
    }
    // line of sight along the floor (things up in the air or on furniture are always seen)
    const onFloor = best.pos.y < 0.3 && cat.pos.y < 0.3;
    const vis = !onFloor || sightClear(sim.world, cat.pos.x, cat.pos.z, best.pos.x, best.pos.z);
    if (h.visible && !vis) h.lostAt = now;
    h.visible = vis;
    const peek = !vis && now - h.lostAt < 3;
    h.prey = preyScore(cat, best, now, peek);
    h.appeal = appealOf(cat, best, now, peek) * (vis || peek ? 1 : 0.5);
  }
  h.interest = clamp(h.interest + (h.appeal - APPEAL_FLOOR) * 1.2 * dt, -0.5, 1);
  h.boredFor = h.appeal < APPEAL_FLOOR ? h.boredFor + dt : 0;
}

/** The player switched to this toy: it is a little newer again. */
export function bumpNovelty(cat, key, amount = 0.15) {
  const h = cat.hunt;
  if (h && key in h.novelty) h.novelty[key] = Math.min(NOVELTY_MAX, h.novelty[key] + amount);
}
