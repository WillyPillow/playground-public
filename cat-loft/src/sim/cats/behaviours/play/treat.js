// Treat: trot over to the nearest treat and eat it - sniff, crunch, lick the lips, then the expectant stare.
// A cat that is full sniffs it, looks at the player, scrapes the floor around it as if burying it, and leaves.
// See docs/design/cat-behaviour.md recommendation 14.

import { wear } from './body.js';

export const TREAT_FOOD = 0.08;
/** how full a cat must be to turn a treat down */
export const fullAt = (cat) => (cat.personality.foodie >= 0.85 ? 0.97 : 0.88);

const LABELS = Object.freeze({ crunch: 'munching a treat', lick: 'licking its lips', stare: 'hoping for another treat', bury: 'burying a treat for later', sniff: 'sniffing a treat' });

function nearestTreat(cat, sim) {
  const skip = cat.memory.treat && cat.memory.treat.skip;
  let best = null;
  let bestD = Infinity;
  const items = sim.toys.items;
  for (let i = 0; i < items.length; i++) {
    const t = items[i];
    if (t.kind !== 'treat' || t.heldBy || t.removed || (skip && skip[t.id])) continue;
    const d = cat.distTo(t.pos);
    if (d < bestD) {
      bestD = d;
      best = t;
    }
  }
  return best;
}

function setPhase(m, phase, dur) {
  m.phase = phase;
  m.t = 0;
  m.dur = dur;
  m.seen[phase] = true;
}

/** @type {import('../../brain.js').Behaviour} */
export const treat = {
  name: 'treat',
  label: (cat) => LABELS[cat.memory.treat.phase] || 'after a treat',
  minTime: 0.5,
  score(cat, sim) {
    if (cat.brain.current === treat && cat.memory.treat.phase !== 'go') return 0.7;
    const t = nearestTreat(cat, sim);
    if (!t) return 0;
    return 0.55 + 0.3 * cat.personality.foodie + 0.15 * (1 - cat.needs.food) - 0.03 * cat.distTo(t.pos);
  },
  enter(cat) {
    const m = cat.memory.treat;
    m.seen = m.seen || {};
    m.toy = null;
    m.planAt = 0;
    m.taps = 0;
    m.skip = m.skip || {}; // treats this cat has found it cannot reach, or does not want
    setPhase(m, 'go', 0);
    cat.express({ ears: 'forward', tail: 'up', pupil: 0.6 });
  },
  update(cat, sim, dt) {
    const m = cat.memory.treat;
    m.t += dt;
    const ph = m.phase;
    if (ph === 'sniff') {
      const t = m.toy;
      if (!t || t.removed || t.heldBy) {
        m.toy = null;
        setPhase(m, 'go', 0); // somebody else got it
        return false;
      }
      if (m.t < m.dur) return false;
      if (cat.needs.food >= fullAt(cat)) {
        // full: look at you, scrape the floor around it three times, leave it
        m.skip[t.id] = true;
        m.taps = 0;
        cat.look(sim.attention.presence());
        wear(cat, 'content');
        sim.bus.emit('cat:refuse', { cat, token: 'bury', why: 'full' });
        setPhase(m, 'bury', 0.8);
        return false;
      }
      sim.toys.remove(t);
      m.toy = null;
      const dur = cat.rng.range(1.2, 1.8);
      cat.play('eat', { target: t.pos, duration: dur });
      cat.needs.food = Math.min(1, cat.needs.food + TREAT_FOOD);
      sim.addFriendship(cat, 2, 'treat');
      if (t.forCat && t.forCat !== cat && !t.forCat.asleep) sim.moments.trigger('treatThief', cat);
      sim.bus.emit('cat:bite', { cat, what: 'treat', pos: { x: t.pos.x, y: t.pos.y, z: t.pos.z } });
      setPhase(m, 'crunch', dur);
      return false;
    }
    if (ph === 'bury') {
      if (m.t < m.dur || cat.action) return false;
      if (m.taps >= 3) return true;
      m.taps++;
      if (cat.posture !== 'stand') cat.setPosture('stand');
      cat.play('tap', { target: m.at });
      setPhase(m, 'bury', 0.2);
      return false;
    }
    if (ph === 'crunch') {
      if (m.t < m.dur) return false;
      if (cat.posture === 'stand' || cat.posture === 'sit' || cat.posture === 'sphinx') cat.play('lickLips');
      setPhase(m, 'lick', 0.6);
      return false;
    }
    if (ph === 'lick') {
      if (m.t < m.dur) return false;
      if (nearestTreat(cat, sim)) {
        setPhase(m, 'go', 0);
        return false;
      }
      // the expectant upward stare
      if (cat.posture === 'stand' && !cat.moving) cat.setPosture('sit');
      wear(cat, 'asking');
      setPhase(m, 'stare', cat.rng.range(2, 3));
      return false;
    }
    if (ph === 'stare') {
      cat.look(sim.attention.presence());
      if (nearestTreat(cat, sim)) {
        setPhase(m, 'go', 0);
        return false;
      }
      return m.t >= m.dur;
    }

    // go
    if (!m.toy || m.toy.removed) {
      m.toy = nearestTreat(cat, sim);
      m.planAt = 0;
      m.planned = false;
      if (!m.toy) return true;
      m.deadline = sim.time + 8 + cat.distTo(m.toy.pos) * 2;
    }
    const t = m.toy;
    cat.look(t.pos);
    if (cat.distTo(t.pos) < 0.3 && t.pos.y - cat.pos.y < 0.4 && !cat.jumping) {
      cat.stop();
      if (cat.posture !== 'stand' && cat.posture !== 'crouch') cat.setPosture('stand');
      m.at = m.at || { x: 0, y: 0, z: 0 };
      m.at.x = t.pos.x;
      m.at.y = t.pos.y;
      m.at.z = t.pos.z;
      cat.play('sniff', { target: t.pos, duration: 0.4 });
      setPhase(m, 'sniff', 0.4);
      return false;
    }
    const giveUp = () => {
      m.skip[t.id] = true;
      m.toy = null;
      cat.stop();
      return false;
    };
    if (sim.time > m.deadline || (m.planned && cat.stuck)) return giveUp();
    const moved = !m.planned || Math.hypot(t.pos.x - m.px, t.pos.z - m.pz) > 0.2;
    if (!cat.jumping && sim.time >= m.planAt && (!cat.moving || moved)) {
      if (!moved && !t.resting) return false; // let it settle
      if (!moved) return giveUp(); // as near as it can get, and still out of reach
      m.planAt = sim.time + 0.5;
      m.planned = true;
      m.px = t.pos.x;
      m.pz = t.pos.z;
      if (cat.posture !== 'stand' && cat.posture !== 'crouch') cat.setPosture('stand');
      if (!cat.goTo(t.pos, { gait: 'trot', surface: t.resting ? t.surface : null, arrive: 0.15 })) return giveUp();
    }
    return false;
  },
  exit(cat) {
    cat.stop();
    cat.look(null);
    if (cat.action === 'sniff' || cat.action === 'tap') cat.stopAction();
    cat.express({ ears: 'neutral', tail: 'neutral', pupil: 0.45, eyeOpen: 1, arousal: 0.4 });
  },
};
