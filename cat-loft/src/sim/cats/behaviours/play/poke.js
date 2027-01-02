// Poke: anything new and motionless gets the approach every cat owner knows - neck stretched, weight on the
// hind legs, one forepaw taps it two or three times and snatches back, then a sniff. The Attention layer hands
// each new still thing to one cat (cat.attn.pokeTarget), so at least one cat inspects it.
// See docs/design/cat-behaviour.md recommendation 18.

import { wear } from './body.js';

const valid = (t) => t && !t.removed && !t.heldBy && t.resting && !t.poked;

/** @type {import('../../brain.js').Behaviour} */
export const poke = {
  name: 'poke',
  label: (cat) => `inspecting ${cat.memory.poke.what || 'something new'}`,
  minTime: 0.5,
  cooldown: 3,
  score(cat) {
    if (cat.brain.current === poke) return 0.6;
    if (cat.asleep || cat.needs.energy < 0.12 || !valid(cat.attn.pokeTarget)) return 0;
    return 0.45 + 0.2 * cat.personality.bold + 0.1 * cat.personality.playful;
  },
  enter(cat, sim) {
    const m = cat.memory.poke;
    const t = cat.attn.pokeTarget;
    m.toy = t;
    m.what = t ? (t.kind === 'prop' ? 'the fallen ' + (t.propKind || 'thing') : 'the ' + (t.kind === 'mouse' ? 'toy mouse' : t.kind)) : null;
    m.phase = 'approach';
    m.t = 0;
    m.taps = 0;
    m.want = cat.rng.int(2, 3);
    m.planned = false;
    m.deadline = sim.time + 12;
    wear(cat, 'curious');
  },
  update(cat, sim, dt) {
    const m = cat.memory.poke;
    const t = m.toy;
    if (!valid(t) || sim.time > m.deadline) return true;
    m.t += dt;
    cat.look(t.pos);
    const d = cat.distTo(t.pos);
    if (m.phase === 'approach') {
      if (d < 0.45 && Math.abs(t.pos.y - cat.pos.y) < 0.4 && !cat.jumping) {
        cat.stop();
        cat.setPosture('crouch'); // weight back, neck stretched
        wear(cat, 'wary', { ears: 'forward' });
        m.phase = 'stretch';
        m.t = 0;
      } else if (!m.planned) {
        m.planned = true;
        if (!cat.goTo(t.pos, { gait: 'walk', surface: t.surface, arrive: 0.38 })) return true;
      } else if (!cat.moving) return true; // as near as it can get
      else if (d < 1 && cat.motor.gait !== 'stalk') cat.setGait('stalk');
      return false;
    }
    cat.faceToward(t.pos);
    if (m.phase === 'stretch') {
      if (m.t > 0.6) {
        m.phase = 'tap';
        m.t = 0;
        if (cat.posture !== 'stand') cat.setPosture('stand');
      }
      return false;
    }
    if (m.phase === 'tap') {
      if (!cat.action && m.t > 0.25) {
        if (m.taps >= m.want) {
          m.phase = 'sniff';
          m.t = 0;
          cat.play('sniff', { target: t.pos, duration: 1.1 });
          wear(cat, 'curious');
          return false;
        }
        m.taps++;
        m.t = 0;
        cat.play('tap', { target: t.pos });
        sim.bus.emit('cat:bat', { cat, toy: t, pos: { x: t.pos.x, y: t.pos.y, z: t.pos.z }, power: 0.1 });
      }
      return false;
    }
    // sniff
    if (m.t < 1.1) return false;
    t.poked = true;
    cat.needs.fun = Math.min(1, cat.needs.fun + 0.04);
    sim.bus.emit('cat:inspect', { cat, toy: t });
    return true;
  },
  exit(cat) {
    const m = cat.memory.poke;
    if (m.toy && m.toy.pokeClaim === cat) m.toy.pokeClaim = null;
    if (cat.attn.pokeTarget === m.toy) cat.attn.pokeTarget = null;
    m.toy = null;
    cat.stop();
    if (cat.action === 'sniff' || cat.action === 'tap') cat.stopAction();
    if (cat.posture === 'crouch') cat.setPosture('stand');
    cat.look(null);
    cat.relax();
  },
};
