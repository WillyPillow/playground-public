// Rest: loaf (a quiet sit-down), sleep (settle chain -> asleep -> until rested) and wake (the wake chain).
// Sleep is compressed: naps of a minute or two, in the sun patch, the bed, the box, a high perch or beside a friend.
// The room director's awake floor makes a cat reluctant to be the last one to nod off.

import { sm, lazy, shy, mark } from '../../needs.js';
import { affinityOf, bond } from '../../../director.js';
import { K, begin, soft, MOODS } from './common.js';

const area = (s) => (s.maxX - s.minX) * (s.maxZ - s.minZ);

/** Chooses where to nap. @returns {{ x: number, z: number, surface: string|null, friend: object|null }} */
export function pickNapSpot(cat, sim) {
  const world = sim.world;
  let best = { x: cat.pos.x, z: cat.pos.z, surface: cat.motor.surface ? cat.motor.surface.id : null, friend: null };
  let bestScore = (cat.surface ? cat.surface.comfort * 0.6 : 0.1) + 0.2; // staying put is always an option
  const consider = (x, z, surface, score, friend) => {
    score += cat.rng.range(0, 0.35) - 0.08 * Math.hypot(x - cat.pos.x, z - cat.pos.z);
    // cats that are not friends keep a metre apart
    for (const o of sim.cats) if (o !== cat && o !== friend && o.asleep && affinityOf(cat, o) < 0.4 && Math.hypot(o.pos.x - x, o.pos.z - z) < 1) score -= 0.5;
    if (score > bestScore) {
      bestScore = score;
      best = { x, z, surface, friend };
    }
  };
  for (const s of world.surfaces) {
    let busy = false;
    for (const o of sim.cats) if (o !== cat && o.surface === s && area(s) < 0.6) busy = true;
    if (busy) continue;
    let score = s.comfort * 0.6;
    if (s.kind === 'bed') score += 0.2;
    if (s.y >= 1.2) score += 0.15;
    if (s.enclosed) score += 0.1 + 0.3 * shy(cat);
    const p = world.randomPoint(cat.rng, { surfaceId: s.id });
    consider((s.minX + s.maxX + p.x * 2) / 4, (s.minZ + s.maxZ + p.z * 2) / 4, s.id, score, null);
  }
  const sun = world.sunPatch(sim.env.mode);
  if (sun) {
    const a = cat.rng.range(0, Math.PI * 2);
    const r = cat.rng.range(0, sun.radius * 0.6);
    const p = world.clampToWalkable(sun.x + Math.sin(a) * r, sun.z + Math.cos(a) * r, null);
    consider(p.x, p.z, null, 0.15 + 0.3 * sun.strength, null);
  }
  for (const o of sim.cats) {
    if (o === cat || !o.asleep || affinityOf(cat, o) < 0.4) continue;
    const s = o.motor.surface;
    if (s && area(s) < 0.6) continue;
    const a = cat.rng.range(0, Math.PI * 2);
    let x = o.pos.x + Math.sin(a) * 0.34;
    let z = o.pos.z + Math.cos(a) * 0.34;
    if (s) {
      x = Math.max(s.minX + 0.05, Math.min(s.maxX - 0.05, x));
      z = Math.max(s.minZ + 0.05, Math.min(s.maxZ - 0.05, z));
    } else {
      const p = world.clampToWalkable(x, z, null);
      x = p.x;
      z = p.z;
    }
    consider(x, z, s ? s.id : null, (o.surface ? o.surface.comfort * 0.6 : 0.1) + 0.3 + 0.2 * affinityOf(cat, o), o);
  }
  return best;
}

/** @type {import('../../brain.js').Behaviour} */
export const sleep = {
  name: 'sleep',
  label(cat) {
    const m = cat.memory.sleep;
    if (cat.asleep) return m.sun ? 'napping in the sun' : m.friend ? `asleep beside ${m.friend}` : cat.surface ? (cat.surface.id === 'box.floor' ? 'asleep in the box' : 'fast asleep') : 'asleep on the floor';
    return m.phase === 'go' ? 'looking for a place to nap' : m.phase === 'knead' ? 'making biscuits' : 'settling down';
  },
  minTime: 6,
  inertia: 0.3,
  cooldown: 30,
  score(cat, sim) {
    if (cat.brain.current === sleep) return 0.6; // keeps going until rested
    const S = 1 - cat.needs.energy;
    const raw = 1.5 * sm(S, 0.5, 0.85) * (0.6 + 0.8 * lazy(cat));
    return Math.min(0.95, raw * K * sim.director.sleepMod(cat));
  },
  enter(cat, sim) {
    const m = cat.memory.sleep;
    begin(m, 'go');
    m.wakeAt = cat.rng.range(0.78, 0.95);
    m.spent = cat.needs.energy < 0.1;
    m.knead = cat.rng.range(3, 8);
    m.loaf = cat.rng.range(10, 20);
    m.turns = cat.rng.chance(0.5) ? 1 : 2;
    m.turned = 0;
    m.dreamAt = 0;
    m.sun = false;
    m.friend = null;
    m.friendCat = null;
    m.kneaded = 0;
    // worn out by the player: a 45-60 s power nap, so the playmate is back while the player still cares
    m.power = sim.time - sim.director.preyAt < 30 ? cat.rng.range(45, 60) : 0;
    cat.life.wakeNow = false;
    cat.relax();
    cat.express(MOODS.sleepy);
    cat.express({ eyeOpen: 0.5, tail: 'neutral' });
    cat.look(null);
    const spot = pickNapSpot(cat, sim);
    m.friendCat = spot.friend;
    m.friend = spot.friend ? spot.friend.name : null;
    if (Math.hypot(spot.x - cat.pos.x, spot.z - cat.pos.z) < 0.15 || !cat.goTo(spot, { gait: 'walk', surface: spot.surface, fit: spot.friend ? 'curl' : 'stand' })) begin(m, 'sniff');
  },
  update(cat, sim, dt) {
    const m = cat.memory.sleep;
    m.t += dt;
    switch (m.phase) {
      case 'go':
        if (!cat.moving) begin(m, 'sniff');
        break;
      case 'sniff': // sniff the spot, with a yawn
        if (m.t === dt) {
          cat.stop();
          cat.setPosture('stand');
          // in the box or the cubby a standing cat only fits along the long side: it lines up, and does not circle
          const snug = cat.snugYaw();
          if (snug !== null) cat.face(snug);
          if (m.spent) {
            cat.play('yawn', { duration: 1.2 });
            cat.say('yawn', 0.3);
          } else cat.play('sniff', { duration: 0.8, target: { x: cat.pos.x + Math.sin(cat.yaw) * 0.2, y: cat.pos.y, z: cat.pos.z + Math.cos(cat.yaw) * 0.2 } });
        }
        if (m.t > (m.spent ? 1.2 : 0.8) && !cat.jumping) begin(m, !m.spent && soft(cat.surface) ? 'knead' : m.spent || cat.snugYaw() !== null ? 'down' : 'circle');
        break;
      case 'knead': // only on soft things
        if (m.t === dt) {
          cat.play('knead', { duration: m.knead });
          cat.express({ purr: 0.35, eyeOpen: 0.45 });
        }
        if (m.t >= 4 && !m.kneaded) {
          m.kneaded = 1;
          sim.moments.trigger('biscuits', cat);
        }
        if (m.t >= m.knead) {
          cat.stopAction();
          begin(m, cat.snugYaw() !== null ? 'down' : 'circle');
        }
        break;
      case 'circle': // one or two turns on the spot
        if (m.t === dt) m.yaw0 = cat.yaw;
        cat.face(m.yaw0 + m.t * 3.2);
        if (m.t >= (m.turns * Math.PI * 2) / 3.2) begin(m, 'down');
        break;
      case 'down': // rear down, then front: a loaf with heavy eyes
        if (m.t === dt) {
          cat.setPosture('loaf');
          cat.express({ purr: 0, tail: 'tucked', arousal: 0.12 });
          if (!m.spent && cat.rng.chance(0.5)) {
            cat.play('yawn');
            cat.say('yawn', 0.3);
          }
        }
        cat.express({ eyeOpen: Math.max(0.08, 0.45 - m.t * 0.14) });
        if (m.t > 3) {
          begin(m, 'asleep');
          cat.asleep = true;
          const sun = sim.world.sunPatch(sim.env.mode);
          m.sun = !!sun && !cat.motor.surface && Math.hypot(cat.pos.x - sun.x, cat.pos.z - sun.z) < sun.radius;
          cat.express({ eyeOpen: 0, arousal: 0.05, tail: 'tucked', ears: 'neutral' });
          sim.bus.emit('cat:sleep', { cat });
          cat.emote('sleep');
          m.dreamAt = sim.time + cat.rng.range(20, 40);
          if (m.friendCat && m.friendCat.asleep) bond(cat, m.friendCat);
        }
        break;
      default: // asleep
        if (m.t > m.loaf && cat.posture === 'loaf') {
          // after a while the loaf melts into a curl, or a side-lie where it is warm
          const small = cat.surface && (cat.surface.maxX - cat.surface.minX < 0.45 || cat.surface.maxZ - cat.surface.minZ < 0.45);
          cat.setPosture(small ? 'curl' : m.sun ? 'side' : cat.rng.chance(0.75) ? 'curl' : 'side');
        }
        if (sim.time >= m.dreamAt) {
          // dreaming: the tail tip twitches for a second or two, with a muffled mrp
          if (cat.pose.tail !== 'twitch') {
            cat.express({ tail: 'twitch' });
            m.dreamAt = sim.time + cat.rng.range(1, 2);
            if (cat.rng.chance(0.3)) cat.say('mrrp', 0.15);
          } else {
            cat.express({ tail: 'tucked' });
            m.dreamAt = sim.time + cat.rng.range(20, 40);
          }
        }
        if (m.power) cat.needs.energy = Math.min(1, cat.needs.energy + dt * 0.007);
        if (cat.needs.energy >= m.wakeAt || cat.life.wakeNow || (m.power && m.t >= m.power && cat.needs.energy >= 0.55)) {
          cat.life.wakeChain = true;
          return true;
        }
    }
    return false;
  },
  exit(cat, sim, interrupted) {
    cat.stop();
    cat.stopAction();
    cat.life.wakeNow = false;
    if (cat.asleep) {
      cat.asleep = false;
      cat.life.wokeAt = sim.time;
      sim.bus.emit('cat:wake', { cat });
      if (interrupted) cat.say('mrrp', 0.4);
    }
    cat.relax();
    if (cat.posture === 'curl' || cat.posture === 'side') cat.setPosture('sphinx');
  },
};

/** Wake chain: eyes a third open, yawn, the long stretch, two slow steps. Then the scratching post calls. */
/** @type {import('../../brain.js').Behaviour} */
export const wake = {
  name: 'wake',
  label: (cat) => (cat.action === 'stretch' ? 'having a good stretch' : 'waking up'),
  minTime: 2,
  inertia: 0.2,
  score: (cat, sim) => (cat.brain.current === wake ? 0.7 : cat.life.wakeChain && sim.time - cat.life.wokeAt < 1.5 ? 0.9 : 0),
  enter(cat) {
    const m = cat.memory.wake;
    begin(m, 'eyes');
    cat.life.wakeChain = false;
    cat.express({ eyeOpen: 0.3, arousal: 0.15, tail: 'neutral', ears: 'neutral' });
  },
  update(cat, sim, dt) {
    const m = cat.memory.wake;
    m.t += dt;
    if (m.phase === 'eyes') {
      if (m.t > 0.6) {
        begin(m, 'yawn');
        cat.play('yawn', { duration: 1.2 });
        cat.express({ ears: 'back' });
        cat.say('yawn', 0.4);
      }
    } else if (m.phase === 'yawn') {
      if (m.t > 1.2) {
        begin(m, 'stretch');
        cat.express({ ears: 'neutral', eyeOpen: 0.7, arousal: 0.3 });
        cat.setPosture('stand');
      }
    } else if (m.phase === 'stretch') {
      if (m.t > 0.5 && m.t - dt <= 0.5) cat.play('stretch');
      if (m.t > 0.6 && !cat.action) {
        begin(m, 'steps');
        cat.express({ eyeOpen: 1, arousal: 0.4 });
        // two slow steps
        const p = sim.world.randomPoint(cat.rng, { near: cat.pos, radius: 0.45, surfaceId: cat.motor.surface ? cat.motor.surface.id : null });
        cat.goTo(p, { gait: 'stalk', surface: cat.motor.surface ? cat.motor.surface.id : null });
      }
    } else if (!cat.moving || m.t > 3) {
      return true;
    }
    return false;
  },
  exit(cat, sim) {
    cat.stop();
    cat.express({ eyeOpen: 1, ears: 'neutral', arousal: 0.4, stalk: 0 });
    mark(cat, sim, 'woke');
  },
};

/** Loaf: paws tucked, half-closed eyes, the occasional slow blink at the player. Quiet. */
/** @type {import('../../brain.js').Behaviour} */
export const loaf = {
  name: 'loaf',
  label: (cat) => (cat.posture === 'sphinx' ? 'lying down, watching' : 'being a loaf'),
  minTime: 3,
  inertia: 0.12,
  cooldown: 25,
  score(cat, sim) {
    const S = 1 - cat.needs.energy;
    return (0.12 + 0.65 * sm(S, 0.3, 0.7) + 0.15 * lazy(cat)) * K * sim.director.quietMod(cat, 'loaf');
  },
  enter(cat, sim) {
    const m = cat.memory.loaf;
    m.until = sim.time + cat.rng.range(18, 40);
    m.nextAt = sim.time + cat.rng.range(3, 8);
    cat.stop();
    cat.setPosture(cat.rng.chance(0.7) ? 'loaf' : 'sphinx');
    cat.express(MOODS.content);
    cat.express({ tail: 'tucked', eyeOpen: 0.6, arousal: 0.2 });
  },
  update(cat, sim) {
    const m = cat.memory.loaf;
    if (sim.time >= m.nextAt) {
      m.nextAt = sim.time + cat.rng.range(5, 11);
      const r = cat.rng.next();
      if (r < 0.45) {
        cat.look(sim.director.presence);
        // friends blink first
        if (cat.friendship.level >= 3 || r < 0.15) {
          cat.play('slowBlink');
          mark(cat, sim, 'blink');
        }
      } else if (r < 0.6 && cat.needs.energy < 0.5) {
        cat.play('yawn');
      } else cat.look(null);
      // sleepy loaf: the head sinks
      cat.express({ eyeOpen: cat.needs.energy < 0.35 ? 0.3 : 0.6 });
    }
    return sim.time >= m.until || sim.director.cutShort(cat);
  },
  exit(cat) {
    cat.stopAction();
    cat.look(null);
    cat.relax();
  },
};
