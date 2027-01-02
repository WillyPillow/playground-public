// Petting as a conversation: zones with like values and stimulation rates, stroke quality from the hand's
// speed, a bliss ladder (lean, purr, knead, flop, melt) and an overstimulation ladder (tail flick, thump, skin
// ripple, bap). Pure bookkeeping on cat.pet - the `petted` behaviour turns it into pose and events.
// Numbers: docs/design/cat-behaviour.md recommendation 3 and appendix F.

import { clamp, clamp01, lerp } from '../core/math.js';

/**
 * like: -1 (hates) .. 1 (loves).  stim: overstimulation per second of contact, before patience.
 * head: forehead and ear base.  Zones beyond the PetPose contract (neck, flank) are accepted if a view sends them.
 */
export const PET_ZONES = Object.freeze({
  chin: { like: 0.9, stim: 0.015, head: true },
  cheek: { like: 0.9, stim: 0.015, head: true },
  head: { like: 0.8, stim: 0.02, head: true },
  neck: { like: 0.6, stim: 0.035 },
  back: { like: 0.4, stim: 0.06 },
  rump: { like: 0.1, stim: 0.1 }, // tail base
  flank: { like: 0, stim: 0.1 },
  tail: { like: -0.5, stim: 0.25 },
  paw: { like: -0.6, stim: 0.25 },
  belly: { like: -0.8, stim: 0.25 }, // a flopped cat springs the belly trap instead
});

export const BLISS = Object.freeze({ lean: 0.2, purr: 0.4, knead: 0.6, flop: 0.8, melt: 1.0 });
/** Overstimulation stages 1..4: tail-tip flick, thump, skin ripple, bap. */
export const STIM = Object.freeze([0, 0.45, 0.65, 0.85, 1.0]);
export const STAGE_GAP = 0.8;
export const FAST_HAND = 1.2;
export const BELLY_DWELL = 0.4;
export const PET_XP_PER_MIN = 12;

/** @returns the petting state kept on cat.pet */
export function makePetState() {
  return {
    bliss: 0,
    stim: 0,
    /** overstimulation stage shown so far in this bout: 0 none, 1 flick, 2 thump, 3 ripple, 4 bapped */
    stage: 0,
    stageAt: -10,
    zone: null,
    zoneTime: 0,
    touching: false,
    touchedAt: -99,
    boutStart: -99,
    quality: 0,
    like: 0,
    /** the bliss ladder rung reached: 0 none, 1 lean, 2 purr, 3 knead, 4 flop, 5 melt */
    rung: 0,
    meltAt: -99,
    bellyTime: 0,
    /** the cat leans away from the hand until this time (after a bap) */
    leanAwayUntil: 0,
    /** it will not be petted before this time (after a bap, after the belly trap) */
    refuseUntil: 0,
    /** seconds the hand has been stroking it in its sleep; it wakes into the stroke after 3 s */
    sleepPet: 0,
    sleepyAt: -99,
    /** it asked for more (head-bunt) at this time; resuming soon after pays a bonus */
    askedAt: -99,
    bapAt: -99,
    trapAt: -99,
    xpStart: 0,
    xp: 0,
    px: 0,
    pz: 0,
    hasPrev: false,
    against: false,
  };
}

/** 1 at 0.08 - 0.5 m/s with the fur, 0.5 against it, 0.8 for a still fingertip scratch on the head, 0.3 when frantic. */
export function strokeQuality(zone, speed, against = false) {
  const z = PET_ZONES[zone] || PET_ZONES.flank;
  if (!(speed >= 0)) return 0;
  if (speed > FAST_HAND) return 0.3;
  if (speed < 0.08) return z.head ? 0.8 : 0.5;
  const q = speed <= 0.5 ? 1 : lerp(1, 0.5, (speed - 0.5) / (FAST_HAND - 0.5));
  return against ? q * 0.5 : q;
}

/** Whether this cat takes a belly rub as a treat rather than a trap. */
export const bellyPrivilege = (cat) => cat.archetype === 'cuddlebug' && cat.friendship.level >= 5;

/** like value of a zone for this cat right now (the belly depends on privilege). */
export function zoneLike(cat, zone) {
  if (zone === 'belly' && bellyPrivilege(cat)) return 0.5;
  const z = PET_ZONES[zone] || PET_ZONES.flank;
  return z.like;
}

/** Stimulation gained per second on this zone at this hand speed. */
export function stimRate(cat, zone, speed, zoneTime) {
  const z = PET_ZONES[zone] || PET_ZONES.flank;
  const like = zoneLike(cat, zone);
  const base = zone === 'belly' && bellyPrivilege(cat) ? 0.05 : z.stim;
  const patient = cat.personality.patient ?? 0.5;
  let r = base * (1.3 - patient);
  if (speed > FAST_HAND) r *= 1.8;
  if (zoneTime > 6) r *= 1.5;
  if (like < 0) r *= 2;
  if (cat.needs.energy < 0.25) r *= 0.7;
  if (cat.nip && cat.sim.time < cat.nip.afterglowUntil) r *= 0.7;
  return r;
}

/** metres of hand travel after which a stroke's direction (with or against the fur) is judged again */
const STROKE_STEP = 0.01;

/**
 * One tick of contact. Updates cat.pet and reports what just happened.
 * @param {{ zone: string, point: {x:number,y:number,z:number}, speed: number }} pet
 * @returns {{ stage: number, newStage: boolean, rung: number, newRung: boolean, trap: boolean, liking: number, xp: number }}
 */
export function petTouch(cat, sim, pet, dt, out = RESULT) {
  const p = cat.pet;
  const now = sim.time;
  if (!p.touching) {
    p.touching = true;
    if (now - p.touchedAt > 3) {
      p.boutStart = now;
      p.stage = p.stim >= STIM[1] ? Math.min(p.stage, 1) : 0; // a new bout re-plays its warnings
    }
    p.hasPrev = false;
    p.zoneTime = 0;
  }
  p.touchedAt = now;
  if (pet.zone !== p.zone) {
    p.zone = pet.zone;
    p.zoneTime = 0;
    p.bellyTime = 0;
  }
  p.zoneTime += dt;
  // with or against the fur: is the hand travelling toward the head (local +z), measured on the cat (a cat
  // shuffling or being nudged under a still hand is not a stroke)?
  // Judged per centimetre travelled, not per tick: a slow stroke moves under a millimetre per tick at high
  // refresh rates, and a per-tick test would never see it change direction.
  if (p.hasPrev) {
    const mx = pet.point.x - cat.pos.x - p.px;
    const mz = pet.point.z - cat.pos.z - p.pz;
    const moved = Math.hypot(mx, mz);
    if (moved > STROKE_STEP) {
      p.against = mx * Math.sin(cat.yaw) + mz * Math.cos(cat.yaw) > 0.75 * moved;
      p.px = pet.point.x - cat.pos.x;
      p.pz = pet.point.z - cat.pos.z;
    }
  } else {
    p.px = pet.point.x - cat.pos.x;
    p.pz = pet.point.z - cat.pos.z;
    p.hasPrev = true;
  }

  const like = zoneLike(cat, pet.zone);
  const q = strokeQuality(pet.zone, pet.speed, p.against);
  p.like = like;
  p.quality = q;
  let gain = 1;
  if (cat.needs.energy < 0.25) gain *= 1.5;
  if (cat.nip && now < cat.nip.afterglowUntil) gain *= 1.3;
  if (like > 0) p.bliss = clamp01(p.bliss + 0.12 * like * q * gain * dt);
  else p.bliss = Math.max(0, p.bliss - 0.1 * dt);
  p.stim = clamp(p.stim + stimRate(cat, pet.zone, pet.speed, p.zoneTime) * dt, 0, 1.2);

  // belly trap: a dwell on the belly of a flopped cat
  out.trap = false;
  if (pet.zone === 'belly' && !bellyPrivilege(cat) && (cat.posture === 'belly' || cat.posture === 'side')) {
    p.bellyTime += dt;
    if (p.bellyTime >= BELLY_DWELL && now - p.trapAt > 4) {
      p.trapAt = now;
      p.bellyTime = 0;
      out.trap = true;
    }
  }

  // overstimulation ladder: one stage at a time, at least 0.8 s apart, so there are always three warnings before a bap
  out.newStage = false;
  if (p.stage < 4 && p.stim >= STIM[p.stage + 1] && now - p.stageAt >= STAGE_GAP) {
    p.stage++;
    p.stageAt = now;
    out.newStage = true;
    if (p.stage === 4) p.bapAt = now;
  }
  // bliss ladder
  const rung = p.bliss >= BLISS.melt ? 5 : p.bliss >= BLISS.flop ? 4 : p.bliss >= BLISS.knead ? 3 : p.bliss >= BLISS.purr ? 2 : p.bliss >= BLISS.lean ? 1 : 0;
  out.newRung = rung > p.rung;
  p.rung = rung;
  out.rung = rung;
  out.stage = p.stage;
  // friendship: +0.5 per second while bliss >= 0.3, at most 12 a minute
  out.xp = 0;
  if (p.bliss >= 0.3 && p.stage < 2) {
    if (now - p.xpStart >= 60) {
      p.xpStart = now;
      p.xp = 0;
    }
    const add = Math.min(0.5 * dt, PET_XP_PER_MIN - p.xp);
    if (add > 0) {
      p.xp += add;
      out.xp = add;
    }
  }
  out.liking = clamp(like * (0.4 + 0.6 * q) - Math.max(0, p.stim - STIM[1]) * 1.6 - (now < p.leanAwayUntil ? 0.6 : 0), -1, 1);
  return out;
}
const RESULT = { stage: 0, newStage: false, rung: 0, newRung: false, trap: false, liking: 0, xp: 0 };

/**
 * One tick without contact: bliss fades at 0.05/s (so the purr lingers), stimulation at 0.12/s, or 0.25/s when
 * the hand has paused for a second but is still offered nearby.
 */
export function petRest(cat, sim, dt) {
  const p = cat.pet;
  const now = sim.time;
  p.touching = false;
  p.bellyTime = 0;
  if (p.bliss > 0) p.bliss = Math.max(0, p.bliss - 0.05 * dt);
  if (p.stim > 0) {
    const hand = sim.player.hand;
    const offered = hand && now - p.touchedAt >= 1 && Math.hypot(hand.x - cat.pos.x, hand.z - cat.pos.z) < 0.6;
    p.stim = Math.max(0, p.stim - (offered ? 0.25 : 0.12) * dt);
  }
  if (p.stage > 0 && p.stage < 4 && p.stim < STIM[p.stage] - 0.1) p.stage--;
  if (p.stage === 4 && p.stim < 0.3) p.stage = 0; // forgiven
  p.rung = p.bliss >= BLISS.melt ? 5 : p.bliss >= BLISS.flop ? 4 : p.bliss >= BLISS.knead ? 3 : p.bliss >= BLISS.purr ? 2 : p.bliss >= BLISS.lean ? 1 : 0;
}

/** Seconds of continuous contact on one zone until each overstimulation stage, from the formulas (for tests and tuning). */
export function secondsToStage(cat, zone, speed = 0.3) {
  const out = [];
  let stim = 0;
  let t = 0;
  const dt = 0.05;
  for (let stage = 1; stage <= 4; stage++) {
    while (stim < STIM[stage] && t < 600) {
      stim += stimRate(cat, zone, speed, t) * dt;
      t += dt;
    }
    out.push(t);
  }
  return out;
}
