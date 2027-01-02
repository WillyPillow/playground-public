// The first sixty seconds of a first run (recommendation 4). The Director fixes the cast and placement; this
// behaviour holds each cat in its opening pose and plays its beat. It outscores a cat's own pastimes (0.62) but not
// anything the player does - a toy, a treat, a stroke take over at once, and once real prey has appeared it drops
// to 0.3: every beat yields.
//   host     sits mid-rug facing the player, tail wrapped; greets at the first gesture (see greet in visit.js);
//            at about 45 s flops belly-up beside the hand
//   gremlin  bats the thing she has already knocked off the table
//   shy      stays in the box, only ears and eyes above the rim, watching

import { begin, MOODS, nearHand } from './common.js';

const roleOf = (cat, o) => (o.roles.host === cat ? 'host' : o.roles.gremlin === cat ? 'gremlin' : o.roles.shy === cat ? 'shy' : null);

/** @type {import('../../brain.js').Behaviour} */
export const opening = {
  name: 'opening',
  label(cat) {
    const m = cat.memory.opening;
    return m.role === 'gremlin' ? 'batting something she knocked off the table' : m.role === 'shy' ? 'watching from the box' : m.phase === 'flop' ? 'showing you the belly' : 'watching you';
  },
  inertia: 0.05,
  score(cat, sim) {
    const dir = sim.director;
    const o = dir.opening;
    if (!o.active || cat.life.openingDone) return 0;
    const role = roleOf(cat, o);
    if (!role) return 0;
    if (role === 'host' && o.gestureAt >= 0) {
      // after the greeting: the belly flop at about 45 s, once, if the hand is still about
      const t = sim.time - dir.startedAt;
      return !cat.life.flopped && t >= 45 && dir.hand.present && nearHand(cat, sim) && !sim.player.petting ? 0.5 : 0;
    }
    // held firmly until the player does something; after that anything may take over
    return dir.preyAt > dir.startedAt ? 0.3 : dir.firstInputAt < 0 || role !== 'host' ? 0.62 : 0.45;
  },
  enter(cat, sim) {
    const m = cat.memory.opening;
    const dir = sim.director;
    m.role = roleOf(cat, dir.opening);
    begin(m, 'hold');
    m.nextAt = sim.time + cat.rng.range(1.2, 2.2);
    cat.look(dir.presence);
    if (m.role === 'host') {
      if (dir.opening.gestureAt >= 0) {
        begin(m, 'toHand');
        cat.life.flopped = true;
        cat.setPosture('stand');
        cat.express(MOODS.greeting);
        const p = nearHand(cat, sim, 0.3);
        if (!p || !cat.goTo(p, { gait: 'walk' })) begin(m, 'flop');
      } else {
        cat.setPosture('sit');
        cat.express(MOODS.content);
        cat.express({ tail: 'tucked', ears: 'forward', eyeOpen: 0.85 });
      }
    } else if (m.role === 'gremlin') {
      cat.setPosture('sit');
      cat.express(MOODS.playful);
    } else {
      if (cat.posture === 'stand') cat.setPosture('loaf');
      cat.express({ tail: 'tucked', ears: 'forward', eyeOpen: 1, pupil: 0.65, arousal: 0.5 });
    }
  },
  update(cat, sim, dt) {
    const m = cat.memory.opening;
    const dir = sim.director;
    const o = dir.opening;
    m.t += dt;
    if (!o.active) return true;
    if (m.phase === 'toHand') {
      cat.look(dir.hand.present ? dir.hand.pos : dir.presence);
      if (cat.moving && m.t < 6) return false;
      begin(m, 'flop');
    }
    if (m.phase === 'flop') {
      if (m.t === dt || cat.posture !== 'belly') {
        cat.stop();
        cat.setPosture('belly');
        cat.express({ tail: 'neutral', ears: 'neutral', eyeOpen: 0.3, pupil: 0.35, purr: 0.4, arousal: 0.25 });
      }
      return m.t > 9;
    }
    // all three heads track the player from the first frame
    if (m.role !== 'gremlin' || sim.time < m.nextAt - 0.8) cat.look(dir.presence);
    if (m.role === 'host') return o.gestureAt >= 0; // hands over to greet
    if (m.role === 'shy') {
      if (sim.time >= m.nextAt) {
        m.nextAt = sim.time + cat.rng.range(4, 8);
        cat.express({ ears: cat.rng.chance(0.3) ? 'side' : 'forward' });
      }
      return false;
    }
    // gremlin: a bat every couple of seconds; stops as soon as there is real prey or the thing gets away
    const prop = o.prop;
    if (!prop || prop.removed || prop.heldBy || dir.preyAt > dir.startedAt || m.t > 30) {
      cat.life.openingDone = true;
      return true;
    }
    if (sim.time >= m.nextAt && prop.resting && !cat.moving) {
      const d = cat.distTo(prop.pos);
      if (d > 0.5) {
        cat.setPosture('stand');
        const a = Math.atan2(cat.pos.x - prop.pos.x, cat.pos.z - prop.pos.z);
        const p = sim.world.clampToWalkable(prop.pos.x + Math.sin(a) * 0.32, prop.pos.z + Math.cos(a) * 0.32, null);
        if (!cat.goTo(p, { gait: 'walk', arrive: 0.08 })) cat.life.openingDone = true;
        m.nextAt = sim.time + 0.4;
        return cat.life.openingDone === true;
      }
      m.nextAt = sim.time + cat.rng.range(1.6, 3);
      cat.setPosture('sit');
      cat.faceToward(prop.pos);
      cat.look(prop.pos);
      cat.play('bat', { target: prop.pos });
      const a = Math.atan2(prop.pos.x - cat.pos.x, prop.pos.z - cat.pos.z) + cat.rng.range(-0.5, 0.5);
      // keep it on the rug: bat it back toward the middle when it strays
      const home = Math.hypot(prop.pos.x, prop.pos.z) > 1.3 ? Math.atan2(-prop.pos.x, -prop.pos.z) : a;
      sim.toys.kick(prop, Math.sin(home) * 0.7, 0.15, Math.cos(home) * 0.7, cat);
      sim.bus.emit('cat:bat', { cat, toy: prop, pos: { x: prop.pos.x, y: prop.pos.y, z: prop.pos.z }, power: 0.25 });
    }
    return false;
  },
  exit(cat) {
    cat.stopAction();
    cat.stop();
    cat.look(null);
    cat.relax();
    if (cat.posture === 'belly') cat.setPosture('sphinx');
  },
};
