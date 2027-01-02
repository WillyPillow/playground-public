// Protest: the laser has no body. After enough pounces on a bare dot the cat sits down, thumps its tail, stares
// at the player, gives one long complaint and ignores the dot for a while. At most once per three minutes per cat.
// See docs/design/cat-behaviour.md recommendation 10.

import { wear } from './body.js';

export const PROTEST_IGNORE = 12;
export const PROTEST_EVERY = 180;
export const LASER_TIP = "Red dots can't be caught. End the hunt on something real.";

/** @type {import('../../brain.js').Behaviour} */
export const protest = {
  name: 'protest',
  label: 'complaining about the red dot',
  minTime: 4,
  score: (cat) => (cat.brain.current === protest ? 1.05 : cat.hunt.protestDue && !cat.asleep && !cat.jumping ? 1.05 : 0),
  enter(cat, sim) {
    const m = cat.memory.protest;
    const h = cat.hunt;
    m.t = 0;
    m.said = false;
    m.dur = cat.rng.range(4, 5);
    h.protestDue = false;
    h.protestAt = sim.time;
    h.ignoreLaserUntil = sim.time + PROTEST_IGNORE;
    cat.stop();
    cat.setPosture('sit');
    cat.faceToward(sim.attention.camera);
    wear(cat, 'frustrated', { tail: 'swish', ears: 'side', pupil: 0.6 }); // the tail thumps
    cat.moodHint = 'grumpy';
    sim.bus.emit('cat:protest', { cat });
    const flags = sim.director.hints; // one-off hints live with the room, which saves them
    if (!flags.laserTip) {
      flags.laserTip = true;
      sim.bus.emit('toast', { text: LASER_TIP, kind: 'tip' });
    }
  },
  update(cat, sim, dt) {
    const m = cat.memory.protest;
    m.t += dt;
    cat.look(sim.attention.camera);
    if (!cat.moving) cat.faceToward(sim.attention.camera);
    if (!m.said && m.t > 0.9) {
      m.said = true;
      cat._vocalAt = -10; // the one long complaint is never swallowed by the vocal gap
      cat.say('yowl', 0.8);
      if (!cat.action) cat.play('meow', { duration: 1.2 });
    }
    return m.t >= m.dur;
  },
  exit(cat) {
    cat.hunt.frustration = Math.min(cat.hunt.frustration, 0.4);
    cat.hunt.misses = 0;
    cat.moodHint = null;
    cat.look(null);
    cat.relax();
  },
};
