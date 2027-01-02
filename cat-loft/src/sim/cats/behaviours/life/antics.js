// The loud ones and the sociable ones: mischief (the slow, deliberate push off the table edge), zoomies, and
// cat-to-cat life from the affinity matrix (nose touch, sitting together, a wash, keeping a polite distance).
// Mischief and zoomies share the director's loud slot. There are no real fights.

import { sm, itch, mark, addFun, spend, FUN_CAP } from '../../needs.js';
import { affinityOf, bond } from '../../../director.js';
import { K, begin, MOODS, nearPoint } from './common.js';

function findProp(cat, sim) {
  const items = sim.toys.items;
  let best = null;
  let bd = Infinity;
  for (let i = 0; i < items.length; i++) {
    const t = items[i];
    if (t.kind !== 'prop' || t.fallen || t.heldBy || !t.surface || !t.resting) continue;
    const s = sim.world.surfaceById(t.surface);
    if (!s) continue;
    let busy = false;
    for (const o of sim.cats) if (o !== cat && o.surface === s) busy = true;
    if (busy) continue;
    const d = cat.distTo(t.pos) + cat.rng.range(0, 1.5);
    if (d < bd) {
      bd = d;
      best = t;
    }
  }
  return best;
}

/** Direction (unit x,z) from the prop to the nearest edge of its surface that drops to the floor. */
function edgeDir(s, p, out) {
  const dl = p.x - s.minX;
  const dr = s.maxX - p.x;
  const df = s.maxZ - p.z;
  // never toward the back wall; prefer the front edge when it is about as close (the player can see it)
  out.x = 0;
  out.z = 1;
  out.d = df;
  if (dl < out.d - 0.1) {
    out.x = -1;
    out.z = 0;
    out.d = dl;
  }
  if (dr < out.d - 0.1) {
    out.x = 1;
    out.z = 0;
    out.d = dr;
  }
  return out;
}
const EDGE = { x: 0, z: 1, d: 0 };

/**
 * Mischief = boredom + comic timing: walk to the object, sit, LOOK AT THE PLAYER, tap, look again, tap, pause,
 * push it over the edge, peer down after it. The eye contact is the joke; the pause is the player's chance to answer.
 * @type {import('../../brain.js').Behaviour}
 */
export const mischief = {
  name: 'mischief',
  label(cat) {
    const p = cat.memory.mischief.phase;
    return p === 'go' ? 'up to something' : p === 'peer' ? 'admiring the result' : p === 'stare' || p === 'stare2' ? 'looking right at you' : 'testing gravity';
  },
  minTime: 3,
  cooldown: 45,
  score(cat, sim) {
    if (cat.brain.current === mischief) return 0.65;
    if (cat.needs.energy < 0.25) return 0;
    const P = 1 - cat.needs.fun;
    const raw = 1.5 * sm(P, 0.4, 0.75) * (0.05 + 1.2 * cat.personality.mischief) * (0.3 + cat.needs.energy) * itch(cat, sim, 'mischief', 80) * Math.pow(itch(cat, sim, 'mischief', 200), 3);
    return Math.min(0.75, raw * K) * sim.director.loudMod(cat);
  },
  enter(cat, sim) {
    const m = cat.memory.mischief;
    begin(m, 'go');
    m.prop = findProp(cat, sim);
    m.taps = 0;
    m.failed = !m.prop || !sim.director.claimLoud(cat);
    if (m.failed) return;
    mark(cat, sim, 'mischief');
    const s = sim.world.surfaceById(m.prop.surface);
    // stand on the far side of the prop from the edge it is going over
    const e = edgeDir(s, m.prop.pos, EDGE);
    const x = Math.max(s.minX + 0.08, Math.min(s.maxX - 0.08, m.prop.pos.x - e.x * 0.3));
    const z = Math.max(s.minZ + 0.08, Math.min(s.maxZ - 0.08, m.prop.pos.z - e.z * 0.3));
    m.failed = !cat.goTo({ x, z }, { gait: 'walk', surface: s.id, arrive: 0.08 });
    cat.express(MOODS.plotting);
  },
  update(cat, sim, dt) {
    const m = cat.memory.mischief;
    const prop = m.prop;
    if (m.failed || !prop || prop.removed) return true;
    m.t += dt;
    const dir = sim.director;
    const gone = prop.fallen || prop.heldBy;
    switch (m.phase) {
      case 'go':
        if (cat.moving) return m.t > 14;
        if (gone || !cat.motor.surface || cat.motor.surface.id !== prop.surface || cat.distTo(prop.pos) > 0.6) return true;
        begin(m, 'stare');
        cat.setPosture('sit');
        cat.faceToward(prop.pos);
        return false;
      case 'stare': // eye contact first: "are you watching?"
        cat.look(dir.presence);
        cat.express({ tail: 'swish', ears: 'forward', eyeOpen: 0.7 });
        if (m.t >= 1.3) begin(m, 'tap');
        return gone;
      case 'tap': {
        if (gone) return true;
        if (m.t === dt) {
          cat.look(prop.pos);
          cat.play('tap', { target: prop.pos });
        }
        if (m.t >= 0.45 && m.t - dt < 0.45) {
          // the paw lands: the thing slides a few centimetres toward the edge
          const s = sim.world.surfaceById(prop.surface);
          const e = edgeDir(s, prop.pos, EDGE);
          const step = Math.max(0, Math.min(0.06, e.d - 0.05));
          sim.toys.slide(prop, e.x * step, e.z * step, cat);
          sim.bus.emit('prop:nudge', { prop, cat, pos: { x: prop.pos.x, y: prop.pos.y, z: prop.pos.z } });
        }
        if (m.t < 0.9) return false;
        m.taps++;
        begin(m, m.taps >= 2 ? 'stare2' : 'stare');
        return false;
      }
      case 'stare2': // the long look: the player may answer (a toy, a call, a pet) and the brain will switch
        cat.look(dir.presence);
        cat.express({ tail: 'twitch', eyeOpen: 0.6 });
        if (m.t >= 1.6) begin(m, 'push');
        return gone;
      case 'push': {
        if (m.t === dt) {
          if (gone) return true;
          cat.look(prop.pos);
          cat.play('tap', { target: prop.pos, duration: 1.0 });
        }
        if (m.t >= 0.7 && m.t - dt < 0.7 && !gone) {
          const s = sim.world.surfaceById(prop.surface);
          const e = edgeDir(s, prop.pos, EDGE);
          sim.toys.kick(prop, e.x * (0.9 + e.d * 1.6), 0.25, e.z * (0.9 + e.d * 1.6), cat);
          sim.bus.emit('cat:bat', { cat, toy: prop, pos: { x: prop.pos.x, y: prop.pos.y, z: prop.pos.z }, power: 0.2 });
          addFun(cat, 0.25, FUN_CAP.mischief);
        }
        if (m.t >= 1.1) begin(m, 'peer');
        return false;
      }
      default: // peer over the edge, then the smug look
        if (m.t < 1.6) cat.look(prop.pos);
        else {
          cat.look(dir.presence);
          cat.express(MOODS.smug);
          if (m.t - dt < 1.6 && cat.posture === 'sit') cat.play('slowBlink');
        }
        return m.t > 3.4;
    }
  },
  exit(cat, sim) {
    sim.director.releaseLoud(cat);
    cat.memory.mischief.prop = null;
    cat.stopAction();
    cat.look(null);
    cat.relax();
  },
};

/**
 * Zoomies: a 2 s tell (pupils blow, ears sideways, tail lash), then a mad dash round the room with one furniture
 * bounce, ending in a sudden sit and a paw lick as if nothing happened.
 * @type {import('../../brain.js').Behaviour}
 */
export const zoomies = {
  name: 'zoomies',
  label: (cat) => (cat.memory.zoomies.phase === 'tell' ? 'getting a wild look' : cat.memory.zoomies.phase === 'dash' ? 'ZOOMIES' : 'acting as if nothing happened'),
  minTime: 4,
  cooldown: 120,
  score(cat, sim) {
    if (cat.brain.current === zoomies) return 0.7;
    const dir = sim.director;
    const P = 1 - cat.needs.fun;
    const since = Math.min(1, (sim.time - dir.zoomiesAt) / 360);
    const raw = 1.7 * (0.4 + 0.6 * sm(P, 0.3, 0.7)) * sm(cat.needs.energy, 0.5, 0.85) * (0.1 + 1.1 * cat.personality.playful) * since * since * since;
    return Math.min(0.8, raw * K) * dir.loudMod(cat);
  },
  enter(cat, sim) {
    const m = cat.memory.zoomies;
    begin(m, 'tell');
    m.dur = cat.rng.range(8, 15);
    m.legs = 0;
    m.bounced = false;
    m.ran = 0;
    m.failed = !sim.director.claimLoud(cat);
    if (m.failed) return;
    sim.director.zoomiesAt = sim.time;
    cat.setPosture('crouch');
    cat.express({ tail: 'lash', ears: 'side', pupil: 1, eyeOpen: 1, arousal: 1 });
    cat.moodHint = 'playful';
  },
  update(cat, sim, dt) {
    const m = cat.memory.zoomies;
    if (m.failed) return true;
    m.t += dt;
    if (m.phase === 'tell') {
      if (m.t < 2) return false;
      begin(m, 'dash');
      sim.bus.emit('cat:zoomies', { cat });
      cat.setPosture('stand');
      cat.express(MOODS.zooming);
      return false;
    }
    if (m.phase === 'dash') {
      m.ran += dt;
      spend(cat, dt, 1.5); // on top of the running cost: about 4x in total
      addFun(cat, dt * 0.04, FUN_CAP.zoomies);
      if (m.ran >= 6) sim.moments.trigger('zoomies', cat);
      if (!cat.moving) {
        if (m.ran >= m.dur || cat.needs.energy < 0.2) {
          begin(m, 'after');
          cat.stop();
          cat.setPosture('sit');
          cat.relax();
          cat.play('groom', { duration: 2.2 });
          return false;
        }
        m.legs++;
        let ok = false;
        if (!m.bounced && m.legs >= 2 && cat.rng.chance(0.6)) {
          // one furniture bounce
          const s = cat.rng.pick(sim.world.surfaces);
          if (s.y <= 0.6 && !s.enclosed) ok = cat.goTo(sim.world.randomPoint(cat.rng, { surfaceId: s.id }), { gait: 'run', surface: s.id });
          m.bounced = ok;
        }
        if (!ok) {
          // far legs: pick the farther of two random points
          const a = sim.world.randomPoint(cat.rng);
          const b = sim.world.randomPoint(cat.rng);
          ok = cat.goTo(cat.distTo(a) > cat.distTo(b) ? a : b, { gait: 'run' });
        }
        if (!ok && m.legs > 12) return true;
      }
      return m.ran > 20;
    }
    return m.t > 2.4;
  },
  exit(cat, sim) {
    sim.director.releaseLoud(cat);
    cat.moodHint = null;
    cat.stop();
    cat.stopAction();
    cat.relax();
    if (cat.posture === 'crouch') cat.setPosture('stand');
  },
};

/**
 * Social: cat-to-cat life from the affinity matrix. Friends touch noses, then sit together or wash each other's
 * ears; lukewarm pairs sniff and sit a metre apart; a cool pair gets a look and a wide berth. No fights.
 * @type {import('../../brain.js').Behaviour}
 */
export const social = {
  name: 'social',
  label(cat) {
    const m = cat.memory.social;
    const n = m.other ? m.other.name : 'a friend';
    return m.phase === 'go' ? `going to see ${n}` : m.phase === 'nose' ? `touching noses with ${n}` : m.kind === 'wash' ? `washing ${n}'s ears` : m.kind === 'sit' ? `sitting with ${n}` : `keeping an eye on ${n}`;
  },
  minTime: 3,
  cooldown: 25,
  score(cat, sim) {
    if (cat.brain.current === social) return 0.4;
    if (cat.life.fear > 0.3) return 0;
    const o = partner(cat, sim);
    if (!o) return 0;
    return 0.75 * sm(cat.life.social, 0.3, 0.8) * (0.3 + 0.7 * cat.personality.bold) * (0.4 + affinityOf(cat, o)) * K;
  },
  enter(cat, sim) {
    const m = cat.memory.social;
    begin(m, 'go');
    m.other = partner(cat, sim);
    m.dur = cat.rng.range(6, 14);
    m.kind = 'sit';
    m.failed = !m.other;
    if (m.failed) return;
    const a = affinityOf(cat, m.other);
    m.kind = a >= 0.55 ? (cat.rng.chance(0.45) ? 'wash' : 'sit') : a >= 0.4 ? 'sit' : 'eye';
    const p = nearPoint(cat, sim, m.other.pos, a >= 0.55 ? 0.36 : a >= 0.4 ? 0.6 : 1.1);
    m.failed = !cat.goTo(p, { gait: 'walk', arrive: 0.1 });
    cat.express(a >= 0.4 ? MOODS.greeting : MOODS.curious);
    cat.look(m.other.pos);
  },
  update(cat, sim, dt) {
    const m = cat.memory.social;
    const o = m.other;
    if (m.failed || !o) return true;
    m.t += dt;
    if (o.motor.surface || o.moving) return m.phase !== 'go' || m.t > 1; // they left: no chasing
    cat.look(o.pos);
    if (m.phase === 'go') {
      if (cat.moving) return m.t > 10;
      cat.faceToward(o.pos);
      if (m.kind === 'eye') {
        begin(m, 'stay');
        cat.setPosture('sit');
        cat.express({ tail: 'twitch', ears: 'forward' });
        return false;
      }
      begin(m, 'nose');
      cat.play('sniff', { duration: 1.4, target: { x: o.pos.x, y: o.pos.y + 0.25, z: o.pos.z } });
      if (!o.asleep && !o.action && (o.behaviour === 'idle' || o.behaviour === 'loaf')) o.look(cat.pos);
      return false;
    }
    if (m.phase === 'nose') {
      if (m.t < 1.4) return false;
      begin(m, 'stay');
      cat.setPosture('sit');
      cat.express(MOODS.content);
      if (m.kind === 'wash') cat.play('groom', { duration: m.dur, target: { x: o.pos.x, y: o.pos.y + 0.3, z: o.pos.z } });
      if (cat.rng.chance(0.3 * cat.personality.chatty + 0.1)) cat.say('trill', 0.4);
      return false;
    }
    cat.life.social = Math.max(0, cat.life.social - dt / 10);
    // company takes the edge off, but only the player fills the affection need
    if (cat.needs.affection < 0.45) cat.needs.affection += dt * 0.03;
    o.life.social = Math.max(0, o.life.social - dt / 20);
    if (m.t < m.dur) return false;
    if (m.kind !== 'eye') bond(cat, o);
    return true;
  },
  exit(cat) {
    cat.memory.social.other = null;
    cat.stopAction();
    cat.look(null);
    cat.relax();
  },
};

/** The awake, grounded, unoccupied cat this one would most like to visit. */
function partner(cat, sim) {
  let best = null;
  let bs = 0.3;
  for (const o of sim.cats) {
    if (o === cat || o.asleep || o.motor.surface || o.jumping || !o.life || o.life.fear > 0.3) continue;
    const b = o.behaviour;
    if (b !== 'idle' && b !== 'loaf' && b !== 'groom' && b !== 'wander') continue;
    const s = affinityOf(cat, o) - 0.05 * cat.distTo(o.pos);
    if (s > bs) {
      bs = s;
      best = o;
    }
  }
  return cat.motor.surface ? null : best;
}

/**
 * SoloPlay: bat a toy that is lying about (or the thing that fell off the table), or failing that chase the tail.
 * It can only take the edge off the play need (fun stops at 0.7): the player always matters.
 * @type {import('../../brain.js').Behaviour}
 */
export const soloPlay = {
  name: 'soloPlay',
  label: (cat) => (cat.memory.soloPlay.toy ? 'batting a toy about' : 'chasing its own tail'),
  minTime: 3,
  cooldown: 30,
  score(cat, sim) {
    if (cat.brain.current === soloPlay) return 0.45;
    if (cat.motor.surface || cat.life.fear > 0.3) return 0;
    const P = 1 - cat.needs.fun;
    const e = cat.needs.energy;
    return Math.min(0.6, 1.1 * sm(P, 0.35, 0.7) * (0.4 + e) * (0.15 + 1.1 * cat.personality.playful) * (0.5 + 0.5 * itch(cat, sim, 'solo', 40)) * K) * (e < 0.25 ? 0.3 : 1);
  },
  enter(cat, sim) {
    const m = cat.memory.soloPlay;
    begin(m, 'go');
    m.dur = cat.rng.range(10, 24);
    m.nextAt = 0;
    m.spin = 0;
    m.toy = null;
    mark(cat, sim, 'solo');
    let bd = 3.5;
    const items = sim.toys.items;
    for (let i = 0; i < items.length; i++) {
      const t = items[i];
      if (t.removed || t.heldBy || !t.resting || t.surface || t.kind === 'treat' || (t.kind === 'prop' && !t.fallen) || t.pos.y > t.radius + 0.05) continue;
      const d = cat.distTo(t.pos);
      if (d < bd) {
        bd = d;
        m.toy = t;
      }
    }
    cat.setPosture('stand');
    cat.express(MOODS.playful);
    if (m.toy && !cat.goTo(nearPoint(cat, sim, m.toy.pos, 0.3), { gait: 'trot', arrive: 0.1 })) m.toy = null;
  },
  update(cat, sim, dt) {
    const m = cat.memory.soloPlay;
    m.t += dt;
    spend(cat, dt, 1.2);
    const t = m.toy;
    if (t && (t.removed || t.heldBy)) return true;
    if (!t) {
      // tail chase: a few fast turns, a pause to glare at it, again
      if (sim.time >= m.nextAt) {
        m.nextAt = sim.time + cat.rng.range(2.2, 3.6);
        m.spin = cat.rng.range(1.2, 1.8);
        m.dir = cat.rng.chance(0.5) ? 1 : -1;
        cat.express({ tail: 'swish', pupil: 0.9 });
      }
      if (m.spin > 0) {
        m.spin -= dt;
        cat.face(cat.yaw + m.dir * 1.5);
        addFun(cat, dt * 0.03, FUN_CAP.solo);
      } else cat.express({ tail: 'twitch' });
      return m.t >= Math.min(m.dur, 12);
    }
    if (cat.moving) return m.t > m.dur + 6;
    if (!t.resting) return m.t > m.dur + 6; // watching it roll
    cat.look(t.pos);
    if (cat.distTo(t.pos) > 0.45) {
      if (m.t >= m.dur || !cat.goTo(nearPoint(cat, sim, t.pos, 0.3), { gait: 'trot', arrive: 0.1 })) return true;
      return false;
    }
    if (sim.time >= m.nextAt && !cat.action) {
      m.nextAt = sim.time + cat.rng.range(0.9, 2);
      if (m.t >= m.dur) return true;
      cat.faceToward(t.pos);
      cat.play('bat', { target: t.pos });
      const a = Math.atan2(t.pos.x - cat.pos.x, t.pos.z - cat.pos.z) + cat.rng.range(-0.6, 0.6);
      const v = cat.rng.range(0.8, 1.8);
      sim.toys.kick(t, Math.sin(a) * v, cat.rng.range(0.1, 0.8), Math.cos(a) * v, cat);
      sim.bus.emit('cat:bat', { cat, toy: t, pos: { x: t.pos.x, y: t.pos.y, z: t.pos.z }, power: v / 3 });
      addFun(cat, 0.05, FUN_CAP.solo);
    }
    return false;
  },
  exit(cat) {
    cat.memory.soloPlay.toy = null;
    cat.stopAction();
    cat.stop();
    cat.look(null);
    cat.relax();
  },
};
