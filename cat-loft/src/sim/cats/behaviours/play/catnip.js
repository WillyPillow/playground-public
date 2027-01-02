// Catnip: approach and sniff -> lick and chew -> chin rub -> flop and roll -> a phase that depends on the cat's
// type (mellow, hyper, possessive) -> 60 s afterglow -> 180 s refractory in which a pile gets one sniff and
// nothing else. One cat in the roster may be immune: it sniffs, looks at you, and walks away.
// See docs/design/cat-behaviour.md recommendation 21.

import { embolden } from '../life/shy.js';
import { wear } from './body.js';

export const CATNIP_SMELL = 2.5;
export const AFTERGLOW = 60;
export const REFRACTORY = 180;
export const CATNIP_PHASES = Object.freeze(['approach', 'sniff', 'chew', 'rub', 'roll', 'mellow', 'hyper', 'zoom', 'possessive', 'shrug']);

function nearestPile(cat, sim) {
  const piles = sim.toys.catnip;
  const done = cat.nip.sniffed;
  let best = null;
  let bestD = CATNIP_SMELL + 2 * cat.personality.bold;
  for (let i = 0; i < piles.length; i++) {
    const c = piles[i];
    if (done[c.id] || c.strength < 0.15) continue;
    const d = cat.distTo(c.pos);
    if (d < bestD) {
      bestD = d;
      best = c;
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
export const catnip = {
  name: 'catnip',
  label(cat) {
    const ph = cat.memory.catnip.phase;
    return ph === 'approach' || ph === 'sniff' ? 'sniffing the catnip' : ph === 'shrug' ? 'unimpressed by the catnip' : ph === 'zoom' ? 'zooming on catnip' : ph === 'possessive' ? 'guarding the catnip' : 'blissed out on catnip';
  },
  minTime: 2,
  score(cat, sim) {
    if (cat.brain.current === catnip) return 0.8;
    if (cat.asleep || !sim.toys.catnip.length) return 0;
    return nearestPile(cat, sim) ? 0.58 + 0.15 * cat.personality.playful : 0;
  },
  enter(cat, sim) {
    const m = cat.memory.catnip;
    m.seen = m.seen || {};
    const pile = nearestPile(cat, sim);
    m.pos = m.pos || { x: 0, y: 0, z: 0 };
    m.id = pile ? pile.id : null;
    if (pile) {
      m.pos.x = pile.pos.x;
      m.pos.y = pile.pos.y;
      m.pos.z = pile.pos.z;
    }
    m.ok = !!pile && cat.goTo(m.pos, { gait: 'walk', arrive: 0.25 });
    m.flip = 0;
    m.zoomAt = 0;
    setPhase(m, 'approach', 8);
    wear(cat, 'curious');
  },
  update(cat, sim, dt) {
    const m = cat.memory.catnip;
    const nip = cat.nip;
    const now = sim.time;
    if (!m.id) return true;
    m.t += dt;
    const ph = m.phase;
    if (ph === 'approach') {
      cat.look(m.pos);
      if (cat.moving && m.t < m.dur) return false;
      nip.sniffed[m.id] = true;
      if (!m.ok || cat.distTo(m.pos) > 0.6) return true;
      cat.faceToward(m.pos);
      const brief = cat.catnipType === 'immune' || now < nip.refractoryUntil;
      cat.play('sniff', { target: m.pos, duration: brief ? 1.5 : 2 });
      setPhase(m, 'sniff', brief ? 1.5 : 2);
      m.brief = brief;
      return false;
    }
    if (ph === 'sniff') {
      if (m.t < m.dur) return false;
      if (m.brief) {
        // immune (or still in the refractory period): one sniff, a look at the camera, and away
        wear(cat, 'content');
        cat.look(sim.attention.camera);
        if (cat.catnipType === 'immune') sim.bus.emit('cat:catnip', { cat, type: 'immune', pos: { ...m.pos } });
        setPhase(m, 'shrug', 1.3);
        return false;
      }
      cat.play('eat', { target: m.pos, duration: 2.5 });
      wear(cat, 'blissed', { ears: 'forward' });
      setPhase(m, 'chew', cat.rng.range(2, 3));
      return false;
    }
    if (ph === 'shrug') return m.t >= m.dur;
    if (ph === 'chew') {
      if (m.t < m.dur) return false;
      cat.stopAction();
      wear(cat, 'blissed');
      setPhase(m, 'rub', cat.rng.range(3, 5));
      return false;
    }
    if (ph === 'rub') {
      // chin and cheek on the spot
      if (!cat.action && m.t < m.dur - 0.3 && (cat.posture === 'stand' || cat.posture === 'sit')) cat.play('headbutt', { target: m.pos });
      cat.express({ purr: 0.5 });
      if (m.t < m.dur) return false;
      cat.stopAction();
      cat.setPosture('side');
      setPhase(m, 'roll', cat.rng.range(5, 10));
      return false;
    }
    if (ph === 'roll') {
      // flop and roll from side to side
      m.flip += dt;
      if (m.flip > 1.3) {
        m.flip = 0;
        cat.setPosture(cat.posture === 'side' ? 'belly' : 'side');
      }
      wear(cat, 'blissed');
      cat.express({ purr: 0.7 });
      if (m.t < m.dur) return false;
      const type = cat.catnipType || 'mellow';
      sim.bus.emit('cat:catnip', { cat, type, pos: { ...m.pos } });
      if (type === 'hyper') {
        wear(cat, 'wired');
        cat.setPosture('side');
        cat.play('kick', { duration: 3 });
        setPhase(m, 'hyper', 3);
      } else if (type === 'possessive') {
        cat.setPosture('sit');
        wear(cat, 'smug', { pupil: 0.9 });
        setPhase(m, 'possessive', cat.rng.range(12, 18));
      } else {
        cat.setPosture('belly');
        setPhase(m, 'mellow', cat.rng.range(15, 25));
      }
      return false;
    }
    if (ph === 'mellow') {
      // sprawled belly-up, loud purr, glazed stare
      wear(cat, 'blissed', { eyeOpen: 0.45 });
      cat.express({ purr: 1 });
      cat.look(null);
      return m.t >= m.dur && finish(cat, sim);
    }
    if (ph === 'hyper') {
      if (m.t < m.dur) return false;
      cat.stopAction();
      cat.setPosture('stand');
      wear(cat, 'wired');
      sim.bus.emit('cat:zoomies', { cat });
      setPhase(m, 'zoom', cat.rng.range(8, 12));
      return false;
    }
    if (ph === 'zoom') {
      wear(cat, 'wired');
      if (m.t >= m.dur) {
        if (cat.jumping) return false;
        cat.stop();
        cat.setPosture('sit'); // the sudden sit
        return finish(cat, sim);
      }
      if (!cat.jumping && (!cat.moving || now >= m.zoomAt)) {
        m.zoomAt = now + cat.rng.range(0.8, 1.6);
        cat.goTo(sim.world.randomPoint(cat.rng), { gait: 'run' });
      }
      return false;
    }
    if (ph === 'possessive') {
      // sits on the pile and soft-baps any cat that comes within 0.6 m
      wear(cat, 'smug', { pupil: 0.9 });
      cat.express({ purr: 0.4 });
      if (!cat.action) {
        for (const o of sim.cats) {
          if (o === cat || o.asleep || Math.abs(o.pos.y - cat.pos.y) > 0.3 || cat.distTo(o.pos) > 0.6) continue;
          cat.faceToward(o.pos);
          cat.play('bat', { target: o.pos, intensity: 0.4 });
          sim.bus.emit('cat:bat', { cat, toy: null, pos: { x: o.pos.x, y: o.pos.y + 0.2, z: o.pos.z }, power: 0.2 });
          // the victim's "no thank you" is shown once per pile, not on every bat (cat:bat says the rest)
          m.told = m.told || {};
          if (m.told[o.id] !== m.id) {
            m.told[o.id] = m.id;
            sim.attention.refuse(o, 'catnip');
          }
          break;
        }
      }
      return m.t >= m.dur && finish(cat, sim);
    }
    return true;
  },
  exit(cat) {
    const m = cat.memory.catnip;
    m.id = null;
    cat.stop();
    if (cat.action) cat.stopAction();
    if (cat.posture === 'belly' || cat.posture === 'side') cat.setPosture('sphinx');
    cat.look(null);
    cat.relax();
  },
};

function finish(cat, sim) {
  const nip = cat.nip;
  nip.afterglowUntil = sim.time + AFTERGLOW;
  nip.refractoryUntil = sim.time + AFTERGLOW + REFRACTORY;
  if (cat.archetype === 'wallflower') {
    nip.braveUntil = sim.time + AFTERGLOW;
    embolden(cat, sim, 0.4, AFTERGLOW); // the fear model and the visit behaviour read this
  }
  cat.needs.fun = Math.min(1, cat.needs.fun + 0.3);
  return true;
}
