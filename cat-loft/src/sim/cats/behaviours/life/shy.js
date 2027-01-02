// The shy cat's trust game (docs/design/cat-behaviour.md recommendation 9): an explicit fear model and the
// freeze -> retreat -> bolt -> hide -> peek chain. Slow, still and patient wins; nothing here ever costs friendship.
// Every cat runs the model; boldness decides how much of it you ever see.

import { clamp01, wrapAngle } from '../../../../core/math.js';
import { affinityOf } from '../../../director.js';
import { begin, MOODS } from './common.js';

export const FEAR = Object.freeze({ freeze: 0.35, retreat: 0.6, bolt: 0.85 });
/** The hand must have been slower than this (m/s) for GREEN_AFTER seconds before a wary cat steps toward it. */
export const GREEN_SPEED = 0.15;
export const GREEN_AFTER = 1.5;
/** A hand faster than this within RED_RANGE metres freezes her mid-step. */
export const RED_SPEED = 0.5;
export const RED_RANGE = 2;

const inCover = (cat) => !!cat.surface && !!cat.surface.enclosed;

/** Green light: may this cat move toward the hand now? */
export function greenLight(cat, sim) {
  const h = sim.director.hand;
  return h.present && h.slowFor >= GREEN_AFTER;
}

/** Red light: the hand just moved fast near her. */
export function redLight(cat, sim) {
  const h = sim.director.hand;
  return h.present && h.speed > RED_SPEED && Math.hypot(h.pos.x - cat.pos.x, h.pos.z - cat.pos.z) < RED_RANGE;
}

/** Per-tick fear update, called by the Director for every cat. */
export function updateFear(cat, sim, director, dt) {
  const l = cat.life;
  const h = director.hand;
  const b = clamp01(cat.personality.bold + l.boldBonus);
  if (l.boldUntil && sim.time > l.boldUntil) l.boldBonus = l.boldUntil = 0;
  let threat = 0;
  if (h.present && !cat.asleep) {
    const dx = h.pos.x - cat.pos.x;
    const dz = h.pos.z - cat.pos.z;
    const d = Math.hypot(dx, dz);
    // Only the hand's own motion counts: how much closer it came to where she is now. Her own steps toward a
    // still hand are her decision, not a threat.
    const appeared = !l.handAt;
    const was = appeared ? d : Math.hypot(l.handAt.x - cat.pos.x, l.handAt.z - cat.pos.z);
    if (appeared) l.handAt = { x: 0, z: 0 };
    l.handAt.x = h.pos.x;
    l.handAt.z = h.pos.z;
    const closing = dt > 0 ? (was - d) / dt : 0;
    const stroking = (sim.player.petting && sim.player.petting.cat === cat) || cat.behaviour === 'petted';
    const behind = d < 0.5 && Math.abs(wrapAngle(Math.atan2(dx, dz) - cat.yaw)) > (100 * Math.PI) / 180;
    // a hand arriving from behind: it has to have come (or appeared) there itself, not her turning her back on
    // a resting hand and not the stroke she is enjoying, and it stops being news after a second
    if (behind && (appeared || was >= 0.5)) l.behindAt = sim.time;
    if (!stroking) {
      if (closing > 0.3) threat += (0.5 * Math.min(closing, 3)) / (d + 0.3);
      if (behind && sim.time - (l.behindAt ?? -1e9) < 1) threat += 0.6;
    }
  } else l.handAt = null;
  if (threat > 0) l.fear = clamp01(l.fear + threat * (1 - b) * (1 - 0.15 * cat.friendship.level) * dt);
  let tau = 5 + 10 * (1 - b);
  let calm = inCover(cat);
  if (!calm) {
    for (const o of sim.cats) if (o !== cat && !o.asleep && affinityOf(cat, o) >= 0.55 && cat.distTo(o.pos) < 1.5) calm = true;
  }
  if (calm) tau *= 0.5;
  l.fear = Math.max(0, l.fear - (l.fear * dt) / tau);
}

/** A fear impulse (crash, a toy landing close). Scaled by shyness. */
export function scare(cat, amount) {
  if (!cat.life || cat.asleep) return;
  cat.life.fear = clamp01(cat.life.fear + amount * (1 - clamp01(cat.personality.bold + cat.life.boldBonus)));
}

/** Catnip courage: +0.4 boldness for 60 s. */
export function embolden(cat, sim, amount = 0.4, seconds = 60) {
  cat.life.boldBonus = amount;
  cat.life.boldUntil = sim.time + seconds;
}

function coverSpot(cat, sim) {
  const w = sim.world;
  const box = w.spots.box;
  const s = box && box.surface ? w.surfaceById(box.surface) : null;
  let busy = false;
  if (s) for (const o of sim.cats) if (o !== cat && o.surface === s) busy = true;
  if (box && !busy) return { x: box.x, z: box.z, surface: box.surface || null };
  // no cover free: as far from the hand as the room allows
  const h = sim.director.hand.pos;
  let best = null;
  let bd = -1;
  for (let i = 0; i < 6; i++) {
    const p = w.randomPoint(cat.rng);
    const d = Math.hypot(p.x - h.x, p.z - h.z);
    if (d > bd) {
      bd = d;
      best = p;
    }
  }
  return { x: best.x, z: best.z, surface: null };
}

/**
 * Spook: freeze (one forepaw up, ears half out, weight back) at fear 0.35, retreat 2.5 m or to cover at 0.6,
 * bolt with the tail low at 0.85, hide 8-20 s, then peek: ears, eyes, one step.
 * @type {import('../../brain.js').Behaviour}
 */
export const spook = {
  name: 'spook',
  label(cat) {
    const p = cat.memory.spook.phase;
    return p === 'freeze' ? 'frozen, one paw raised' : p === 'retreat' ? 'backing off' : p === 'bolt' ? 'bolting for cover' : p === 'hide' ? 'hiding' : 'peeking out';
  },
  minTime: 0.5,
  inertia: 0.1,
  score(cat) {
    if (cat.brain.current === spook) return 1.1; // runs its chain to the end
    if (cat.asleep) return 0;
    return cat.life.fear >= FEAR.freeze ? 1.05 + 0.2 * cat.life.fear : 0;
  },
  enter(cat, sim) {
    const m = cat.memory.spook;
    begin(m, 'freeze');
    m.dur = cat.rng.range(0.5, 1.2);
    m.hide = cat.rng.range(8, 20);
    m.backedOff = false;
    m.handAt = { x: sim.director.hand.pos.x, z: sim.director.hand.pos.z };
    m.handWas = sim.director.hand.present; // only a hand that was there can back off
    cat.life.flinchAt = sim.time;
    cat.stop();
    cat.stopAction();
    cat.setPosture('crouch');
    cat.express(MOODS.wary);
    cat.express({ lean: -0.3 });
    cat.look(sim.director.hand.present ? sim.director.hand.pos : sim.director.presence);
    cat.moodHint = 'scared';
  },
  update(cat, sim, dt) {
    const m = cat.memory.spook;
    const l = cat.life;
    const h = sim.director.hand;
    m.t += dt;
    // backing off within 2 s of the flinch halves the wait and is worth +2 (once per 30 s)
    if (m.handWas && !m.backedOff && sim.time - l.flinchAt < 2 && (!h.present || Math.hypot(h.pos.x - m.handAt.x, h.pos.z - m.handAt.z) >= 1) && Math.hypot(h.pos.x - cat.pos.x, h.pos.z - cat.pos.z) > 1) {
      m.backedOff = true;
      m.hide *= 0.5;
      sim.addFriendship(cat, 2, 'backOff');
    }
    switch (m.phase) {
      case 'freeze':
        if (l.fear >= FEAR.bolt || (l.fear >= FEAR.retreat && m.t >= 0.3)) {
          const bolt = l.fear >= FEAR.bolt;
          const c = coverSpot(cat, sim);
          cat.setPosture('stand');
          cat.express(bolt ? MOODS.bolting : MOODS.wary);
          cat.express({ tail: 'low', lean: 0 });
          if (!cat.goTo(c, { gait: bolt ? 'run' : 'trot', surface: c.surface })) cat.goTo(sim.world.randomPoint(cat.rng), { gait: 'trot' });
          if (bolt) {
            l.bolts = sim.time - l.boltAt < 60 ? l.bolts + 1 : 1;
            l.boltAt = sim.time;
            if (l.bolts >= 2 && !sim.director.hints.letHerCome) {
              sim.director.hints.letHerCome = true;
              sim.bus.emit('toast', { text: `Let ${cat.name} come to you.`, kind: 'tip' });
            }
            sim.friendship.dip(cat, 0.5);
          }
          begin(m, bolt ? 'bolt' : 'retreat');
        } else if (m.t >= m.dur && l.fear < FEAR.freeze) return true; // it passed: carry on
        else if (m.t > 4) l.fear = Math.min(l.fear, FEAR.freeze - 0.05);
        break;
      case 'retreat':
      case 'bolt':
        if (!cat.moving || m.t > 6) {
          cat.stop();
          begin(m, 'hide');
          l.hiddenUntil = sim.time + m.hide;
          cat.setPosture(inCover(cat) ? 'loaf' : 'crouch');
          cat.express({ tail: 'tucked', ears: 'side', eyeOpen: 1, pupil: 0.8, arousal: 0.6 });
          cat.look(sim.director.presence);
        }
        break;
      case 'hide':
        if (m.t >= m.hide && l.fear < FEAR.freeze) begin(m, 'peek');
        else if (m.t > 40) return true;
        break;
      default: // peek: ears, then eyes, then one step
        if (m.t < 0.8) cat.express({ ears: 'forward' });
        else if (m.t < 1.8) {
          cat.express({ eyeOpen: 1, pupil: 0.6, tail: 'low' });
          cat.look(sim.director.presence);
        } else if (m.t - dt < 1.8) {
          cat.setPosture('stand');
          if (!inCover(cat)) {
            const p = sim.world.randomPoint(cat.rng, { near: cat.pos, radius: 0.3 });
            cat.goTo(p, { gait: 'stalk' });
          }
        } else if (m.t > 3.2) return true;
    }
    return false;
  },
  exit(cat) {
    cat.moodHint = null;
    cat.stop();
    cat.relax();
    if (cat.posture === 'crouch') cat.setPosture('stand');
  },
};
