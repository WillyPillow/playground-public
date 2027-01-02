// Favourite places: a high perch, the window (and the bird), the cardboard box.
import { itch, mark, shy, curious, addFun, FUN_CAP } from '../../needs.js';
import { K, begin, taken, MOODS } from './common.js';

const mid = (s) => ({ x: (s.minX + s.maxX) / 2, z: (s.minZ + s.maxZ) / 2 });

/** Perch: up somewhere high, tail hanging, surveying the room. Shy cats seek height too. */
/** @type {import('../../brain.js').Behaviour} */
export const perch = {
  name: 'perch',
  label: (cat) => (cat.memory.perch.phase === 'go' ? 'climbing to a perch' : 'surveying the room from above'),
  minTime: 3,
  cooldown: 30,
  score(cat, sim) {
    if (cat.brain.current === perch) return 0.42;
    if (cat.needs.energy < 0.25) return 0; // no big leaps on short legs
    const b = Math.max(cat.personality.bold, shy(cat));
    return 0.4 * (0.5 + 0.5 * cat.needs.energy) * (0.5 + 0.5 * b) * itch(cat, sim, 'perch', 90) * K * sim.director.quietMod(cat, 'perch');
  },
  enter(cat, sim) {
    const m = cat.memory.perch;
    begin(m, 'go');
    m.dur = cat.rng.range(14, 35);
    m.nextAt = 0;
    m.failed = true;
    mark(cat, sim, 'perch');
    // the highest free surface it can reach, with a little taste
    let best = null;
    let bs = -1;
    for (const s of sim.world.surfaces) {
      if (s.y < 0.9 || s.enclosed || taken(cat, sim, s)) continue;
      const sc = s.y + cat.rng.range(0, 0.8);
      if (sc > bs) {
        bs = sc;
        best = s;
      }
    }
    if (!best) return;
    cat.memory._claim = best.id;
    m.failed = !cat.goTo(mid(best), { gait: 'walk', surface: best.id });
    cat.express(MOODS.curious);
  },
  update(cat, sim, dt) {
    const m = cat.memory.perch;
    if (m.failed) return true;
    m.t += dt;
    if (m.phase === 'go') {
      if (cat.moving) return m.t > 20;
      if (!cat.motor.surface || cat.motor.surface.y < 0.9) return true; // did not make it
      begin(m, 'sit');
      cat.setPosture(cat.rng.chance(0.5) ? 'sit' : cat.rng.chance(0.5) ? 'sphinx' : 'loaf');
      cat.express(MOODS.content);
      cat.express({ tail: 'neutral', ears: 'forward' });
      return false;
    }
    if (sim.time >= m.nextAt) {
      m.nextAt = sim.time + cat.rng.range(2.5, 6);
      const r = cat.rng.next();
      if (r < 0.45) cat.look(sim.director.presence);
      else if (r < 0.8) {
        const p = sim.world.randomPoint(cat.rng);
        cat.look({ x: p.x, y: 0, z: p.z });
      } else if (cat.posture !== 'loaf') cat.play('slowBlink');
      cat.express({ tail: r < 0.3 ? 'twitch' : 'neutral' });
    }
    return m.t >= m.dur || sim.director.cutShort(cat);
  },
  exit(cat) {
    cat.memory._claim = null;
    cat.stopAction();
    cat.look(null);
    cat.relax();
  },
};

/** Watch: the window. When the bird lands: tail-tip twitch, ears locked, chattering in 2-4 s bursts. */
/** @type {import('../../brain.js').Behaviour} */
export const watch = {
  name: 'watch',
  label(cat, sim) {
    const m = cat.memory.watch;
    return m.phase === 'go' ? 'heading for the window' : cat.action === 'chatter' ? 'chattering at the bird' : sim.bird.present ? 'watching the bird' : 'watching the world go by';
  },
  minTime: 3,
  cooldown: 20,
  score(cat, sim) {
    const bird = sim.bird.present;
    if (cat.brain.current === watch) return bird ? 0.55 : 0.4;
    const base = 0.24 * itch(cat, sim, 'watch', 60) + (bird ? 0.7 * (0.4 + cat.personality.playful) : 0);
    return base * K * sim.director.quietMod(cat, 'watch');
  },
  enter(cat, sim) {
    const m = cat.memory.watch;
    begin(m, 'go');
    m.dur = cat.rng.range(9, 22);
    m.chatterAt = 0;
    m.chattered = 0;
    m.gone = -1;
    mark(cat, sim, 'watch');
    const spot = sim.world.spots.windowWatch;
    const s = spot.surface ? sim.world.surfaceById(spot.surface) : null;
    // someone already has the best seat: watch from where it stands
    m.far = !!s && taken(cat, sim, s);
    if (m.far) {
      begin(m, 'look');
      cat.stop();
      cat.setPosture('sit');
    } else {
      cat.memory._claim = s ? s.id : null;
      if (!cat.goTo(spot, { gait: sim.bird.present ? 'trot' : 'walk' })) {
        m.far = true;
        begin(m, 'look');
        cat.setPosture('sit');
      }
    }
    cat.express(MOODS.watching);
  },
  update(cat, sim, dt) {
    const m = cat.memory.watch;
    m.t += dt;
    const bird = sim.bird;
    if (m.phase === 'go') {
      if (cat.moving) return m.t > 15;
      begin(m, 'look');
      cat.setPosture('sit');
      return false;
    }
    const w = sim.world.layout.window;
    if (bird.present) {
      m.gone = -1;
      cat.look(bird.pos);
      addFun(cat, dt * 0.02, FUN_CAP.solo); // bird television
      if (!m.far) cat.faceToward(bird.pos);
      cat.express({ tail: 'twitch', ears: 'forward', pupil: 0.8, arousal: 0.7 });
      if (cat.action === 'chatter') {
        m.chattered += dt;
        if (m.chattered >= 2) sim.moments.trigger('ekEkEk', cat);
      } else if (sim.time >= m.chatterAt) {
        m.chatterAt = sim.time + cat.rng.range(5, 9);
        cat.play('chatter', { duration: cat.rng.range(2, 4), target: bird.pos });
        cat.say('chatter', 0.6);
      }
      return m.t > 60;
    }
    // it flew off: everyone stares after it for 3 s
    if (m.chattered > 0 && m.gone < 0) {
      m.gone = sim.time;
      cat.stopAction();
    }
    cat.express({ tail: 'neutral', pupil: 0.5, arousal: 0.4 });
    if (w) cat.look({ x: w.x, y: w.sill + 0.3, z: -sim.world.room.depth / 2 });
    if (m.gone >= 0) return sim.time - m.gone > 3;
    return m.t >= m.dur || sim.director.cutShort(cat);
  },
  exit(cat) {
    cat.memory._claim = null;
    cat.stopAction();
    cat.look(null);
    cat.relax();
  },
};

/** Box: if I fits, I sits. Also where a nervous cat goes to feel better. */
/** @type {import('../../brain.js').Behaviour} */
export const box = {
  name: 'box',
  label: (cat) => (cat.memory.box.phase === 'go' ? 'eyeing the box' : cat.memory.box.phase === 'sniff' ? 'inspecting the box' : 'sitting in the box'),
  minTime: 3,
  cooldown: 40,
  score(cat, sim) {
    if (cat.brain.current === box) return 0.42;
    const spot = sim.world.spots.box;
    const s = spot && spot.surface ? sim.world.surfaceById(spot.surface) : null;
    if (!s || taken(cat, sim, s)) return 0;
    return (0.3 * itch(cat, sim, 'box', 120) * (0.6 + 0.4 * curious(cat) + 0.4 * shy(cat)) + (cat.life.fear > 0.3 ? 0.4 : 0)) * K * sim.director.quietMod(cat, 'box');
  },
  enter(cat, sim) {
    const m = cat.memory.box;
    begin(m, 'go');
    m.dur = cat.rng.range(10, 40);
    m.nextAt = 0;
    m.announced = false;
    mark(cat, sim, 'box');
    const spot = sim.world.spots.box;
    cat.memory._claim = spot.surface;
    m.failed = cat.surface && cat.surface.id === spot.surface ? false : !cat.goTo(spot, { gait: 'walk' });
    cat.express(MOODS.curious);
  },
  update(cat, sim, dt) {
    const m = cat.memory.box;
    if (m.failed) return true;
    m.t += dt;
    const spot = sim.world.spots.box;
    if (m.phase === 'go') {
      if (cat.moving) return m.t > 15;
      if (!cat.surface || cat.surface.id !== spot.surface) return true;
      begin(m, 'sniff');
      cat.play('sniff', { duration: 1, target: { x: cat.pos.x + Math.sin(cat.yaw) * 0.2, y: cat.pos.y, z: cat.pos.z + Math.cos(cat.yaw) * 0.2 } });
      return false;
    }
    if (m.phase === 'sniff') {
      if (m.t < 1) return false;
      begin(m, 'sit');
      cat.setPosture(cat.rng.chance(0.6) ? 'sit' : 'loaf');
      cat.express(MOODS.content);
      cat.express({ ears: 'forward', tail: 'tucked', eyeOpen: 0.9 });
      return false;
    }
    if (!m.announced && m.t >= 1) {
      m.announced = true;
      sim.bus.emit('cat:box', { cat });
    }
    if (m.t >= 5) sim.moments.trigger('boxCat', cat);
    if (sim.time >= m.nextAt) {
      m.nextAt = sim.time + cat.rng.range(3, 7);
      // only ears and eyes above the rim, following whatever the player is doing
      cat.look(cat.rng.chance(0.7) ? sim.director.presence : null);
    }
    return m.t >= m.dur || sim.director.cutShort(cat);
  },
  exit(cat) {
    cat.memory._claim = null;
    cat.stopAction();
    cat.look(null);
    cat.relax();
  },
};
