// Needs beyond the four the HUD shows, and the small formulas every life behaviour shares.
// cat.needs.{energy,food,fun,affection} are "fullness" (1 = satisfied) and are advanced by cat.js.
// cat.life holds what this module adds; its needs are "wants" (0 = fine, 1 = urgent), as in the design reference:
//   groom, thirst, social, fear (the shy cat's model, see behaviours/life/shy.js), comfort (dips after a bap).
// Nothing in cat.life is saved: needs never accumulate across absence.

import { clamp01, smoothstep } from '../../core/math.js';

/** Seconds for a want to travel 0 -> 1 (design reference, appendix G). */
export const RATES = Object.freeze({ groom: 260, thirst: 700, social: 300 });
/** Solo fun can only fill the play need this far: the player always matters. (fun = 1 - play need) */
export const FUN_CAP = Object.freeze({ solo: 0.7, mischief: 0.7, chase: 0.8, zoomies: 0.85 });
/** Energy bands: the verb set, not an on/off switch. */
export const ENERGY = Object.freeze({ full: 0.5, short: 0.25, flop: 0.1 });

/** smoothstep with the reference's argument order: sm(x, a, b). */
export const sm = (x, a, b) => smoothstep(a, b, x);

export const lazy = (cat) => 1 - cat.personality.energy;
export const shy = (cat) => 1 - bold(cat);
export const curious = (cat) => (cat.personality.bold + cat.personality.playful) / 2;
/** Boldness including temporary courage (catnip, a relaxed friend nearby). */
export const bold = (cat) => clamp01(cat.personality.bold + (cat.life ? cat.life.boldBonus : 0));

/** @returns {'full'|'short'|'flop'|'spent'} which verb set the cat's energy selects */
export function energyBand(cat) {
  const e = cat.needs.energy;
  return e >= ENERGY.full ? 'full' : e >= ENERGY.short ? 'short' : e >= ENERGY.flop ? 'flop' : 'spent';
}

/** Creates cat.life. Called once per cat by the Director. */
export function initLife(cat, sim) {
  const r = cat.rng.fork('life');
  const did = {};
  // stagger the itches so three cats do not all want the same thing at t = 0
  for (const id of ['perch', 'scratch', 'box', 'explore', 'solo', 'mischief', 'social', 'watch', 'stare', 'visit', 'blink']) did[id] = sim.time - r.range(0, 120);
  cat.life = {
    groom: r.range(0.1, 0.45),
    thirst: r.range(0.1, 0.5),
    social: r.range(0.1, 0.5),
    fear: 0,
    comfort: 1,
    boldBonus: 0,
    /** id -> sim time this cat last did it (for itch terms) */
    did,
    wokeAt: -1e9,
    wakeNow: false,
    /** lull breaker: until this time quiet behaviours are cut short and score lower */
    lullUntil: 0,
    /** designated responder / opening: until this time the hunt commit threshold should be halved (read by play behaviours) */
    eagerUntil: 0,
    pounceLockUntil: 0,
    tongueOut: false,
    hiddenUntil: 0,
    bolts: 0,
    boltAt: -1e9,
    flinchAt: -1e9,
    rng: r,
  };
  return cat.life;
}

/** min(1, seconds since this cat last did `id` / t) */
export function itch(cat, sim, id, t) {
  const at = cat.life.did[id];
  return at === undefined ? 1 : clamp01((sim.time - at) / t);
}

export function mark(cat, sim, id) {
  cat.life.did[id] = sim.time;
}

/** Adds fun without crossing the cap of that kind of play. */
export function addFun(cat, amount, cap = 1) {
  if (cat.needs.fun < cap) cat.needs.fun = Math.min(cap, cat.needs.fun + amount);
}

/** Extra energy cost of an activity (cat.js already drains by speed and posture). */
export function spend(cat, dt, activity) {
  cat.needs.energy = clamp01(cat.needs.energy - (dt * activity * (1.6 - 1.2 * cat.personality.energy)) / 300);
}

/** Per-tick advance of the wants in cat.life. */
export function updateLife(cat, sim, dt) {
  const l = cat.life;
  const k = cat.asleep ? 0.3 : 1;
  l.groom = clamp01(l.groom + (dt * k) / RATES.groom);
  l.thirst = clamp01(l.thirst + dt / RATES.thirst);
  l.social = clamp01(l.social + (dt * k) / RATES.social);
  if (l.comfort < 1) l.comfort = Math.min(1, l.comfort + dt / 25);
  // hunger: the foodie gets hungry a little faster (reference: 540 / (.8 + .4 foodie)); cat.js applies the base rate
  if (!cat.asleep) cat.needs.food = clamp01(cat.needs.food - (dt * (0.4 * cat.personality.foodie - 0.2)) / 540);
}

/** Rested values for a returning player: at least two cats ready to play, nobody starving. */
export function restNeeds(cats, rng) {
  cats.forEach((cat, i) => {
    const n = cat.needs;
    n.energy = i < 2 ? rng.range(0.72, 0.95) : rng.range(0.5, 0.9);
    n.fun = i < 2 ? rng.range(0.2, 0.5) : rng.range(0.2, 0.6);
    n.food = rng.range(0.5, 0.8);
    n.affection = rng.range(0.35, 0.65);
  });
}
