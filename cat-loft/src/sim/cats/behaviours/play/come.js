// Come: answer the player's call, or the dinner bell (the treat bag rustling) - trot over, sit a little way off,
// look up and wait a few seconds for whatever was promised. Calling is conditioned, not guaranteed: whether a
// cat answers is decided by Attention.call(), and its trust in the call rises when coming was worth it.
// See docs/design/cat-behaviour.md recommendation 14.

import { wear } from './body.js';
import { CALL_WINDOW } from '../../attention.js';

const hasTreat = (sim) => {
  const items = sim.toys.items;
  for (let i = 0; i < items.length; i++) if (items[i].kind === 'treat' && !items[i].removed) return true;
  return false;
};

function reason(cat, sim) {
  const c = cat.memory.call;
  const now = sim.time;
  if (c && c.answer && now >= c.time && now - c.time <= CALL_WINDOW && !cat.asleep) return 'call';
  if (now < cat.attn.bellUntil && !hasTreat(sim) && cat.needs.energy > 0.05) return 'bell';
  return null;
}

/** @type {import('../../brain.js').Behaviour} */
export const come = {
  name: 'come',
  label: (cat) => (cat.memory.come.why === 'bell' ? 'answering the treat bag' : cat.memory.come.phase === 'wait' ? 'waiting to see what you wanted' : 'coming when called'),
  minTime: 1,
  cooldown: 8,
  score(cat, sim) {
    if (cat.brain.current === come) return 0.7;
    const why = reason(cat, sim);
    // the bag is a reflex: it wakes a sleeping foodie. A call she said yes to outranks a hunt in progress
    // (busy already made that yes unlikely), but not a hand on her back or a faceful of catnip.
    return why === 'bell' ? 1.02 : why === 'call' ? 0.9 : 0;
  },
  enter(cat, sim) {
    const m = cat.memory.come;
    const c = cat.memory.call;
    const why = reason(cat, sim) || 'call';
    m.why = why;
    m.phase = 'go';
    m.t = 0;
    m.rewarded = false;
    const target = why === 'bell' || !c ? sim.attention.presenceOnFloor() : c.pos;
    const p = sim.world.randomPoint(cat.rng, { near: target, radius: 0.5 });
    m.to = m.to || { x: 0, z: 0 };
    m.to.x = p.x;
    m.to.z = p.z;
    m.tries = 0;
    m.failed = false;
    if (cat.posture !== 'stand') cat.setPosture('stand');
    m.planned = !cat.jumping && cat.goTo(m.to, { gait: 'trot' }); // mid-jump: set off on landing
    m.quiet = why === 'call' && c && !!c.quiet;
    if (c) c.answer = false;
    cat.attn.bellUntil = 0;
    wear(cat, why === 'bell' ? 'noticing' : 'greeting', { tail: 'up' });
    if (!m.quiet) cat.say('trill', 0.6);
  },
  update(cat, sim, dt) {
    const m = cat.memory.come;
    if (m.failed) return true;
    m.t += dt;
    if (m.phase === 'go') {
      if (!m.planned) {
        if (cat.jumping) return false;
        m.planned = cat.goTo(m.to, { gait: 'trot' });
        if (!m.planned && ++m.tries >= 3) {
          sim.attention.refuse(cat, 'call'); // cannot get there: say so
          return true;
        }
        return false;
      }
      if (cat.moving) return false;
      // arrived: sit and look up for a few seconds
      m.phase = 'wait';
      m.t = 0;
      m.dur = cat.rng.range(3, 5);
      cat.setPosture('sit');
      wear(cat, 'asking');
      sim.bus.emit('cat:greet', { cat });
      sim.addFriendship(cat, 1, 'called');
      return false;
    }
    cat.look(sim.attention.presence());
    const pet = sim.player.petting;
    if (!m.rewarded && (hasTreat(sim) || (pet && pet.cat === cat))) {
      // coming was worth it
      m.rewarded = true;
      cat.attn.callTrust = Math.min(1, cat.attn.callTrust + 0.1);
      return true;
    }
    if (m.t < m.dur) return false;
    if (!m.quiet) cat.say('meow', 0.4); // nothing happened: a short meow, and off it goes
    return true;
  },
  exit(cat) {
    cat.stop();
    cat.look(null);
    cat.express({ tail: 'neutral', ears: 'neutral', eyeOpen: 1, pupil: 0.45, arousal: 0.4 });
  },
};
