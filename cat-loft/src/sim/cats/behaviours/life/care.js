// Body care: groom, eat, drink, scratch the post.
import { sm, itch, mark } from '../../needs.js';
import { K, begin, MOODS } from './common.js';

/** Groom: lick a paw, wash the face. Also where a blep comes from. */
/** @type {import('../../brain.js').Behaviour} */
export const groom = {
  name: 'groom',
  label: (cat) => (cat.life.tongueOut ? 'forgot to put the tongue away' : cat.memory.groom.face ? 'washing the face' : 'grooming'),
  minTime: 4,
  cooldown: 12,
  score(cat) {
    if (cat.brain.current === groom) return 0.35;
    return (0.1 + Math.pow(cat.life.groom, 1.5)) * K;
  },
  enter(cat, sim) {
    const m = cat.memory.groom;
    begin(m, 'wash');
    m.face = sim.time - (cat.life.did.ate ?? -1e9) < 30;
    m.dur = m.face ? cat.rng.range(5, 8) : cat.rng.range(8, 16);
    m.swapAt = cat.rng.range(2, 4);
    m.blepped = false;
    cat.stop();
    if (cat.posture !== 'sphinx' && cat.posture !== 'side') cat.setPosture('sit');
    cat.express(MOODS.content);
    cat.express({ eyeOpen: 0.5, tail: 'tucked' });
    cat.look(null);
    cat.play('groom', { side: 'L' });
  },
  update(cat, sim, dt) {
    const m = cat.memory.groom;
    m.t += dt;
    if (m.phase === 'wash') {
      // (a wash that began mid-jump could not sit down yet)
      if (cat.posture === 'stand' && !cat.jumping) cat.setPosture('sit');
      cat.life.groom = Math.max(0, cat.life.groom - dt / 14);
      if (m.t > m.swapAt) {
        // switch paws
        m.swapAt += cat.rng.range(2, 4);
        cat.play('groom', { side: cat.pose.action && cat.pose.action.side === 'L' ? 'R' : 'L' });
      }
      if (m.t < m.dur && cat.life.groom > 0.02) return false;
      cat.stopAction();
      // 6% of grooms end with the tongue tip left out (pity rule via the Moment)
      if (!sim.moments.roll('blep', cat, 0.06)) return true;
      begin(m, 'blep');
      m.dur = cat.rng.range(5, 15);
      cat.life.tongueOut = true;
      cat.express({ mouthOpen: 0.12, eyeOpen: 0.8 });
      return false;
    }
    if (m.t >= 3 && !m.blepped) {
      m.blepped = true;
      sim.moments.trigger('blep', cat);
    }
    return m.t >= m.dur;
  },
  exit(cat) {
    cat.stopAction();
    cat.life.tongueOut = false;
    cat.express({ mouthOpen: 0, eyeOpen: 1, tail: 'neutral' });
  },
};

/** Eat: trot to the bowl, crunch for 15-22 s, lick the lips. A face wash follows (groom need +0.3). */
/** @type {import('../../brain.js').Behaviour} */
export const eat = {
  name: 'eat',
  label: (cat) => (cat.memory.eat.phase === 'eat' ? 'crunching kibble' : cat.memory.eat.phase === 'lick' ? 'licking the lips' : cat.memory.eat.phase === 'wait' ? 'waiting for a turn at the bowl' : 'heading for the food bowl'),
  minTime: 3,
  cooldown: 25,
  score(cat, sim) {
    if (cat.brain.current === eat) return 0.55; // once started, finishes the meal (or something better comes up)
    if (sim.director.bowl.meals <= 0) return 0;
    const H = 1 - cat.needs.food;
    return Math.min(0.9, 1.6 * sm(H, 0.45, 0.8) * K);
  },
  enter(cat, sim) {
    const m = cat.memory.eat;
    begin(m, 'go');
    m.biteAt = 0;
    m.dur = cat.rng.range(15, 22);
    m.waited = 0;
    m.failed = !cat.goTo(sim.world.spots.food, { gait: 'trot', arrive: 0.1 });
    cat.express({ tail: 'up', ears: 'forward' });
  },
  update(cat, sim, dt) {
    const m = cat.memory.eat;
    if (m.failed) return true;
    m.t += dt;
    const spot = sim.world.spots.food;
    if (m.phase === 'wait') {
      // another cat is at the bowl: sit and watch it, then try again (a few times at most)
      m.waited += dt;
      if (m.t < 2) return false;
      if (m.waited > 14) return true;
      begin(m, 'go');
      cat.look(null);
      if (!cat.goTo(spot, { gait: 'walk', arrive: 0.1 })) begin(m, 'wait');
      return false;
    }
    if (m.phase === 'go') {
      if (cat.moving) return false;
      if (cat.distTo(spot) > 0.5) {
        // could not get there: if that is because someone is eating (or lying) at the bowl, wait for a turn
        let taken = false;
        for (const o of sim.cats) if (o !== cat && o.distTo(spot) < 0.7) taken = true;
        if (!taken || m.waited > 14) return true;
        begin(m, 'wait');
        cat.stop();
        if (!cat.jumping && cat.posture === 'stand') cat.setPosture('sit');
        cat.look({ x: spot.x, y: 0.1, z: spot.z });
        return false;
      }
      if (!sim.director.takeMeal()) return true; // someone emptied it
      begin(m, 'eat');
      m.biteAt = sim.time + 0.6;
      cat.face(spot.yaw);
      cat.setPosture('stand');
      cat.express({ tail: 'neutral' });
      cat.play('eat', { target: { x: spot.x + Math.sin(spot.yaw) * 0.32, y: 0.05, z: spot.z + Math.cos(spot.yaw) * 0.32 } });
      return false;
    }
    if (m.phase === 'eat') {
      cat.needs.food = Math.min(1, cat.needs.food + (dt * 0.75) / 18);
      if (sim.time >= m.biteAt) {
        m.biteAt = sim.time + cat.rng.range(0.5, 0.8);
        sim.bus.emit('cat:bite', { cat, what: 'kibble', pos: { x: cat.pos.x + Math.sin(cat.yaw) * 0.3, y: 0.06, z: cat.pos.z + Math.cos(cat.yaw) * 0.3 } });
      }
      if (cat.needs.food >= 0.97 || m.t >= m.dur) {
        begin(m, 'lick');
        cat.play('lickLips');
        cat.life.groom = Math.min(1, cat.life.groom + 0.3);
        mark(cat, sim, 'ate');
      }
      return false;
    }
    // two lip licks, then sit
    if (m.t > 0.7 && m.t - dt <= 0.7) cat.play('lickLips');
    if (m.t > 1.4) {
      cat.setPosture('sit');
      return true;
    }
    return false;
  },
  exit(cat, sim, interrupted) {
    if (interrupted || cat.action === 'eat') cat.stopAction();
    cat.stop();
    cat.express({ tail: 'neutral', ears: 'neutral' });
  },
};

/** Drink: 6-10 s of quick lapping at the water bowl. */
/** @type {import('../../brain.js').Behaviour} */
export const drink = {
  name: 'drink',
  label: (cat) => (cat.memory.drink.phase === 'lap' ? 'lapping water' : 'going for a drink'),
  minTime: 2,
  cooldown: 30,
  score(cat) {
    if (cat.brain.current === drink) return 0.45;
    return 1.2 * sm(cat.life.thirst, 0.5, 0.85) * K;
  },
  enter(cat, sim) {
    const m = cat.memory.drink;
    begin(m, 'go');
    m.lapAt = 0;
    m.dur = cat.rng.range(6, 10);
    m.failed = !cat.goTo(sim.world.spots.water, { gait: 'walk', arrive: 0.1 });
  },
  update(cat, sim, dt) {
    const m = cat.memory.drink;
    if (m.failed) return true;
    m.t += dt;
    const spot = sim.world.spots.water;
    if (m.phase === 'go') {
      if (cat.moving) return false;
      if (cat.distTo(spot) > 0.5) {
        cat.life.thirst *= 0.6; // could not get there: try again later
        return true;
      }
      begin(m, 'lap');
      cat.face(spot.yaw);
      cat.setPosture('crouch');
      cat.play('drink', { target: { x: spot.x + Math.sin(spot.yaw) * 0.32, y: 0.05, z: spot.z + Math.cos(spot.yaw) * 0.32 } });
      return false;
    }
    cat.life.thirst = Math.max(0, cat.life.thirst - dt / 7);
    if (sim.time >= m.lapAt) {
      m.lapAt = sim.time + 0.27; // about 3.7 laps a second
      sim.bus.emit('cat:lap', { cat, pos: { x: cat.pos.x + Math.sin(cat.yaw) * 0.3, y: 0.06, z: cat.pos.z + Math.cos(cat.yaw) * 0.3 } });
    }
    if (m.t >= m.dur || cat.life.thirst <= 0) {
      cat.stopAction();
      cat.setPosture('stand');
      cat.play('lickLips');
      return true;
    }
    return false;
  },
  exit(cat, sim, interrupted) {
    if (interrupted || cat.action === 'drink') cat.stopAction();
    cat.stop();
    if (cat.posture === 'crouch') cat.setPosture('stand');
  },
};

/** Scratch: up on the hind legs, raking the post. Almost irresistible right after a nap. */
/** @type {import('../../brain.js').Behaviour} */
export const scratch = {
  name: 'scratch',
  label: (cat) => (cat.memory.scratch.phase === 'rake' ? 'sharpening claws on the post' : 'heading for the scratching post'),
  minTime: 2,
  cooldown: 60,
  score(cat, sim) {
    if (cat.brain.current === scratch) return 0.45;
    const woke = sim.time - (cat.life.did.woke ?? -1e9) < 12;
    return (0.12 + (woke ? 0.8 * 0.6 : 0.25 * itch(cat, sim, 'scratch', 150))) * K;
  },
  enter(cat, sim) {
    const m = cat.memory.scratch;
    begin(m, 'go');
    m.rakeAt = 0;
    m.dur = cat.rng.range(4, 7);
    m.failed = !cat.goTo(sim.world.spots.scratch, { gait: 'walk', arrive: 0.1 });
    mark(cat, sim, 'scratch');
  },
  update(cat, sim, dt) {
    const m = cat.memory.scratch;
    if (m.failed) return true;
    m.t += dt;
    const spot = sim.world.spots.scratch;
    if (m.phase === 'go') {
      if (cat.moving) return false;
      if (cat.distTo(spot) > 0.5) return true;
      begin(m, 'rake');
      cat.face(spot.yaw);
      cat.setPosture('rear');
      cat.express({ ears: 'back', tail: 'up', arousal: 0.7 });
      cat.play('scratch', { target: { x: spot.x + Math.sin(spot.yaw) * 0.4, y: 0.5, z: spot.z + Math.cos(spot.yaw) * 0.4 } });
      return false;
    }
    if (sim.time >= m.rakeAt) {
      m.rakeAt = sim.time + 0.38;
      sim.bus.emit('cat:scratch', { cat, pos: { x: cat.pos.x + Math.sin(cat.yaw) * 0.3, y: 0.45, z: cat.pos.z + Math.cos(cat.yaw) * 0.3 } });
    }
    return m.t >= m.dur;
  },
  exit(cat) {
    cat.stopAction();
    cat.stop();
    if (cat.posture === 'rear') cat.setPosture('stand');
    cat.express({ ears: 'neutral', tail: 'neutral', arousal: 0.4 });
  },
};
