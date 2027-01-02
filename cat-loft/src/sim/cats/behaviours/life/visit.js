// Friendship shown through behaviour (recommendations 8, 20, 22): the cat chooses to come to the hand, sniff it,
// bunt it, follow it, bring it a toy, ask to be fed, or fall asleep against it. Each gate is a friendship level
// (LEVEL in friendship.js); everything the cat starts itself pays double.

import { clamp01 } from '../../../../core/math.js';
import { sm, curious, mark, itch } from '../../needs.js';
import { LEVEL } from '../../../friendship.js';
import { K, begin, nearHand, nearPoint, MOODS } from './common.js';
import { greenLight, redLight, FEAR } from './shy.js';

const handNear = (cat, sim, r) => sim.director.hand.present && Math.hypot(sim.director.hand.pos.x - cat.pos.x, sim.director.hand.pos.z - cat.pos.z) < r;

/** Seconds the hand must have been slow before this cat will walk up to it. */
export function patienceNeeded(cat) {
  const lvl = cat.friendship.level;
  const shyness = 1 - cat.personality.bold;
  if (lvl >= LEVEL.bunt) return 1.5;
  // level 1: a hand held still for 4 s. Strangers: bold cats 4 s, the wallflower needs about 12.
  return lvl >= 1 ? 4 : 4 + 9 * Math.max(0, shyness - 0.3);
}

/**
 * Visit: approach the hand (green-light rule for wary cats), sniff it (the feline handshake), and from level 3
 * bunt it, follow it for up to 12 s, then sit a metre off.
 * @type {import('../../brain.js').Behaviour}
 */
export const visit = {
  name: 'visit',
  label(cat) {
    const p = cat.memory.visit.phase;
    return p === 'go' ? 'coming over to say hello' : p === 'sniff' ? 'sniffing your fingers' : p === 'bunt' ? 'head-bunting your hand' : p === 'follow' ? 'following your hand' : 'sitting near you';
  },
  minTime: 1.5,
  cooldown: 25,
  score(cat, sim) {
    if (cat.brain.current === visit) return 0.6;
    const h = sim.director.hand;
    if (!h.present || cat.asleep || sim.player.petting || cat.life.fear >= FEAR.freeze || cat.life.comfort < 0.6) return 0;
    if (h.slowFor < patienceNeeded(cat) || !nearHand(cat, sim)) return 0;
    if (cat.distTo(h.pos) > 3.5 + cat.friendship.level * 0.4) return 0;
    const A = 1 - cat.needs.affection;
    const raw = (0.25 + A) * (0.4 + cat.personality.cuddly) + 0.3 * curious(cat) + 0.08 * cat.friendship.level;
    return Math.min(0.85, raw * K);
  },
  enter(cat, sim) {
    const m = cat.memory.visit;
    begin(m, 'go');
    m.wait = 0;
    m.followFor = 0;
    m.wary = cat.personality.bold < 0.4 && cat.friendship.level < LEVEL.bunt;
    const p = nearHand(cat, sim);
    m.failed = !p || !cat.goTo(p, { gait: m.wary ? 'stalk' : 'walk', arrive: 0.1 });
    cat.express(cat.friendship.level >= LEVEL.tailUp ? MOODS.greeting : MOODS.curious);
    if (m.wary) cat.express({ tail: 'low', pupil: 0.7 });
    cat.look(sim.director.hand.pos);
  },
  update(cat, sim, dt) {
    const m = cat.memory.visit;
    const h = sim.director.hand;
    if (m.failed || !h.present) return true;
    m.t += dt;
    cat.look(h.pos);
    const d = cat.distTo(h.pos);
    switch (m.phase) {
      case 'go': {
        if (m.wary) {
          // red light: freeze mid-step; green light: carry on
          if (redLight(cat, sim)) {
            cat.stop();
            cat.express({ ears: 'side' });
            m.wait = 0;
          } else if (!cat.moving && d > 0.55) {
            m.wait += dt;
            if (m.wait > 6) return true;
            if (greenLight(cat, sim)) {
              const p = nearHand(cat, sim);
              if (!p || !cat.goTo(p, { gait: 'stalk', arrive: 0.1 })) return true;
              cat.express({ ears: 'forward' });
            }
          }
        } else if (!cat.moving && d > 0.6) {
          const p = nearHand(cat, sim);
          if (!p || m.t > 10 || !cat.goTo(p, { gait: 'walk', arrive: 0.1 })) return true;
        }
        if (!cat.moving && d <= 0.6) {
          begin(m, 'sniff');
          m.dur = cat.rng.range(1, 1.5);
          cat.faceToward(h.pos);
          cat.play('sniff', { duration: m.dur, target: h.pos });
        }
        return m.t > 20;
      }
      case 'sniff':
        if (h.speed > RED_HAND || d > 0.75) return true; // the hand left: no handshake
        if (m.t < m.dur) return false;
        sim.addFriendship(cat, 2, 'sniff', { initiated: true });
        sim.moments.trigger('helloYou', cat);
        cat.needs.affection = clamp01(cat.needs.affection + 0.1);
        if (cat.friendship.level < LEVEL.bunt && !(sim.director.opening.active && sim.director.opening.roles.host === cat)) {
          begin(m, 'sit');
          m.dur = cat.rng.range(3, 6);
          cat.setPosture('sit');
          return false;
        }
        begin(m, 'bunt');
        cat.play('headbutt', { target: h.pos });
        cat.express({ purr: 0.5, eyeOpen: 0.5, tail: 'up', lean: cat.rng.chance(0.5) ? 0.5 : -0.5 });
        if (cat.rng.chance(0.3 + 0.5 * cat.personality.chatty)) cat.say('trill', 0.5);
        return false;
      case 'bunt':
        if (m.t < 1.1) return false;
        sim.addFriendship(cat, 1, 'bunt', { initiated: true });
        if (cat.personality.bold <= 0.2) sim.moments.trigger('outOfBox', cat);
        cat.needs.affection = clamp01(cat.needs.affection + 0.15);
        cat.express({ lean: 0, eyeOpen: 0.8 });
        begin(m, 'follow');
        m.followFor = cat.rng.range(6, 12);
        return false;
      case 'follow':
        if (d > 0.7 && !cat.moving) {
          const p = nearHand(cat, sim, 0.45);
          if (p) cat.goTo(p, { gait: d > 1.6 ? 'trot' : 'walk', arrive: 0.12 });
        }
        if (m.t < m.followFor) return false;
        begin(m, 'sit');
        m.dur = cat.rng.range(4, 8);
        {
          // sits a metre off, still facing you
          const p = nearPoint(cat, sim, h.pos, 1);
          cat.goTo(p, { gait: 'walk' });
        }
        return false;
      default:
        if (cat.moving) return m.t > 6;
        if (cat.posture !== 'sit') {
          cat.setPosture('sit');
          cat.faceToward(h.pos);
          cat.express({ purr: 0, tail: 'tucked' });
          if (cat.friendship.level >= LEVEL.blinkFirst) cat.play('slowBlink');
        }
        return m.t >= m.dur;
    }
  },
  exit(cat) {
    cat.stopAction();
    cat.stop();
    cat.look(null);
    cat.relax();
  },
};
const RED_HAND = 0.9;

/**
 * Greet: tail up with a hooked tip, a trill, a trot straight to the player. Friends (level 3+) do it at the start
 * of a session; on a first run the host does it at the player's first gesture.
 * @type {import('../../brain.js').Behaviour}
 */
export const greet = {
  name: 'greet',
  label: 'trotting over to greet you',
  minTime: 2,
  score(cat, sim) {
    if (cat.brain.current === greet) return 0.9;
    const dir = sim.director;
    if (cat.life.greeted || cat.asleep) return 0;
    const o = dir.opening;
    if (o.active && o.roles.host === cat) return o.gestureAt >= 0 ? 0.95 : 0;
    if (dir.firstRun || cat.friendship.level < LEVEL.greet) return 0;
    const since = sim.time - dir.startedAt;
    // the level-5 wallflower is the first to greet you; the others follow a beat later
    const delay = cat.friendship.level >= LEVEL.bonded && cat.archetype === 'wallflower' ? 0.3 : 1 + cat.index * 0.8;
    return since > delay && since < 25 ? 0.9 : 0;
  },
  enter(cat, sim) {
    const m = cat.memory.greet;
    begin(m, 'go');
    cat.life.greeted = true;
    m.host = sim.director.opening.active;
    cat.setPosture('stand');
    cat.express(MOODS.greeting);
    cat.say('trill', 0.7);
    const dir = sim.director;
    const target = nearHand(cat, sim) || nearPoint(cat, sim, { x: dir.presence.x * 0.55, z: dir.presence.z * 0.55 }, 0.2);
    m.failed = !cat.goTo(target, { gait: 'trot', arrive: 0.12 });
    cat.look(dir.presence);
  },
  update(cat, sim, dt) {
    const m = cat.memory.greet;
    const dir = sim.director;
    m.t += dt;
    cat.look(dir.presence);
    if (m.phase === 'go') {
      if (cat.moving && m.t < 6 && !m.failed) return false;
      begin(m, 'hello');
      sim.bus.emit('cat:greet', { cat });
      const h = dir.hand;
      if (h.present && cat.distTo(h.pos) < 0.7) {
        cat.faceToward(h.pos);
        cat.play('headbutt', { target: h.pos });
        cat.express({ purr: 0.5, lean: 0.4 });
        m.bunt = true;
      } else {
        cat.setPosture('sit');
        cat.say('mew', 0.5);
      }
      return false;
    }
    if (m.t < 1.4) return false;
    sim.addFriendship(cat, 1.5, 'greet', { initiated: true });
    if (!m.host && cat.friendship.level >= LEVEL.greet) sim.moments.trigger('welcomeHome', cat);
    if (m.bunt && cat.personality.bold <= 0.2) sim.moments.trigger('outOfBox', cat);
    cat.needs.affection = clamp01(cat.needs.affection + 0.1);
    return true;
  },
  exit(cat) {
    cat.stopAction();
    cat.stop();
    cat.express({ purr: 0, lean: 0, tail: 'up' });
  },
};

/** a fussy cat complains while the bowl holds no more than this share of its meals */
const FUSSY_BELOW = 2 / 3;

/**
 * AskFood: hunger is a request. Comes to you, meows with eye contact, walks toward the bowl looking back.
 * Up to three loops of about 8 s; refilling the bowl (sim.director.refillBowl()) pays +5.
 * @type {import('../../brain.js').Behaviour}
 */
export const askFood = {
  name: 'askFood',
  label: (cat) => (cat.memory.askFood.phase === 'lead' ? 'leading you to the food bowl' : cat.memory.askFood.phase === 'wait' ? 'waiting by the empty bowl' : 'asking for dinner'),
  minTime: 3,
  cooldown: 60,
  score(cat, sim) {
    if (cat.brain.current === askFood) return 0.6;
    const b = sim.director.bowl;
    const H = 1 - cat.needs.food;
    // some cats have opinions about bowl levels: a bowl that is not nearly full is an emergency for the truly
    // food-driven (up to two thirds, so that 'Starving (allegedly)', which needs 40% or more, has room to happen)
    const fussy = cat.personality.foodie >= 0.85 && b.meals > 0 && b.meals <= FUSSY_BELOW * b.max && H > 0.5 && itch(cat, sim, 'fuss', 240) >= 1;
    if (b.meals > 0 && !fussy) return 0;
    if (b.requestedBy && b.requestedBy !== cat) return 0; // one petitioner at a time
    return Math.min(0.8, 1.4 * sm(H, 0.5, 0.8) * (0.6 + 0.4 * cat.personality.foodie) * K + (fussy ? 0.3 : 0));
  },
  enter(cat, sim) {
    const m = cat.memory.askFood;
    begin(m, 'come');
    m.loops = 0;
    m.fussy = sim.director.bowl.meals > 0;
    // the one thing the bowl never told anyone: it can be filled (said once, the first time it is empty and asked for)
    if (!m.fussy && !sim.director.hints.bowl) {
      sim.director.hints.bowl = true;
      sim.bus.emit('toast', { text: 'The bowl is empty. With the Hand, tap it to fill it.', kind: 'tip' });
    }
    mark(cat, sim, 'fuss');
    sim.director.bowl.requestedBy = cat;
    cat.moodHint = 'hungry';
    cat.setPosture('stand');
    cat.express(MOODS.asking);
    const dir = sim.director;
    const p = nearHand(cat, sim, 0.5) || nearPoint(cat, sim, { x: dir.presence.x * 0.5, z: dir.presence.z * 0.5 }, 0.2);
    cat.goTo(p, { gait: 'trot' });
  },
  update(cat, sim, dt) {
    const m = cat.memory.askFood;
    const dir = sim.director;
    const bowl = sim.world.spots.food;
    m.t += dt;
    if (dir.bowl.meals > 0 && !m.fussy) return true; // answered: eat takes over
    if (m.fussy && dir.bowl.meals >= dir.bowl.max) return true;
    if (m.phase === 'come') {
      cat.look(dir.presence);
      if (cat.moving && m.t < 6) return false;
      begin(m, 'meow');
      cat.stop();
      cat.setPosture('sit');
      cat.faceToward(dir.presence);
      return false;
    }
    if (m.phase === 'meow') {
      cat.look(dir.presence);
      if (m.t > 0.4 && m.t - dt <= 0.4) {
        cat.say('meow', 0.7 + 0.1 * m.loops);
        if (m.loops === 0) cat.emote('hungry'); // one of the few bubbles that stay: it asks for an action
      }
      if (m.t < 2) return false;
      begin(m, 'lead');
      cat.setPosture('stand');
      cat.express({ tail: 'up' });
      cat.goTo(bowl, { gait: 'walk' });
      return false;
    }
    if (m.phase === 'lead') {
      // walks a few steps, looks back to check you are coming
      cat.look(dir.presence);
      if (cat.moving && m.t < 8) return false;
      begin(m, 'wait');
      cat.setPosture('sit');
      cat.faceToward(dir.presence);
      if (cat.distTo(bowl) < 0.6) {
        cat.say('meow', 0.8);
        if (m.fussy && dir.bowl.meals >= 0.4 * dir.bowl.max) sim.moments.trigger('starving', cat);
      }
      return false;
    }
    // wait by the bowl: looks from it to you
    cat.look(m.t % 3 < 1.5 ? dir.presence : { x: bowl.x, y: 0.05, z: bowl.z });
    if (m.t < 3.5) return false;
    m.loops++;
    if (m.loops >= 3) return true;
    begin(m, 'meow');
    return false;
  },
  exit(cat, sim) {
    if (sim.director.bowl.requestedBy === cat && sim.director.bowl.meals > 0) sim.director.bowl.requestedBy = null;
    cat.moodHint = null;
    cat.stopAction();
    cat.stop();
    cat.look(null);
    cat.relax();
  },
};

/**
 * Gift: a friend picks up the toy mouse (or the yarn), carries it over with a muffled mrrow and drops it at your
 * fingers. The level-5 gremlin brings the thing it knocked off the table instead.
 * @type {import('../../brain.js').Behaviour}
 */
export const gift = {
  name: 'gift',
  label: (cat) => (cat.carrying ? 'bringing you a present' : 'fetching something for you'),
  minTime: 2,
  cooldown: 90,
  score(cat, sim) {
    if (cat.brain.current === gift) return 0.6;
    if (cat.friendship.level < LEVEL.gift || !sim.director.hand.present || sim.player.petting || cat.needs.energy < 0.25 || cat.life.fear > 0.2) return 0;
    if (sim.time - sim.director.preyAt < 10 || !nearHand(cat, sim) || !findGift(cat, sim)) return 0;
    const P = 1 - cat.needs.fun;
    return 0.9 * sm(P, 0.4, 0.8) * (0.4 + 0.6 * cat.personality.playful) * itch(cat, sim, 'gift', 120) * K;
  },
  enter(cat, sim) {
    const m = cat.memory.gift;
    begin(m, 'fetch');
    m.toy = findGift(cat, sim);
    mark(cat, sim, 'gift');
    m.failed = !m.toy || !cat.goTo(m.toy.pos, { gait: 'trot', arrive: 0.25 });
    cat.express(MOODS.playful);
  },
  update(cat, sim, dt) {
    const m = cat.memory.gift;
    const h = sim.director.hand;
    if (m.failed) return true;
    m.t += dt;
    if (m.phase === 'fetch') {
      const toy = m.toy;
      if (!toy || toy.removed || toy.heldBy || !toy.resting) return true;
      if (cat.moving) return m.t > 10;
      if (cat.distTo(toy.pos) > 0.45 || !cat.pickUp(toy)) return true;
      begin(m, 'carry');
      cat.express({ tail: 'up', ears: 'forward' });
      cat.say('mrrp', 0.5); // muffled: mouth full
      const p = nearHand(cat, sim, 0.45);
      if (!p || !cat.goTo(p, { gait: 'trot', arrive: 0.12 })) return true;
      return false;
    }
    if (m.phase === 'carry') {
      cat.look(h.present ? h.pos : sim.director.presence);
      if (!cat.carrying) return true;
      if (cat.moving) return m.t > 12;
      const toy = cat.carrying;
      cat.drop();
      if (h.present && Math.hypot(toy.pos.x - h.pos.x, toy.pos.z - h.pos.z) <= 0.6) {
        sim.bus.emit('cat:gift', { cat, toy });
        sim.addFriendship(cat, 2, 'bunt', { initiated: true });
      }
      begin(m, 'proud');
      cat.setPosture('sit');
      return false;
    }
    cat.look(sim.director.presence);
    return m.t > 2.5;
  },
  exit(cat) {
    if (cat.carrying) cat.drop();
    cat.memory.gift.toy = null;
    cat.stop();
    cat.look(null);
    cat.relax();
  },
};

function findGift(cat, sim) {
  const items = sim.toys.items;
  let best = null;
  let bd = 6;
  const wantsProp = cat.archetype === 'gremlin' && cat.friendship.level >= LEVEL.bonded;
  for (let i = 0; i < items.length; i++) {
    const t = items[i];
    if (t.removed || t.heldBy || !t.resting || t.surface) continue;
    const ok = t.kind === 'mouse' || t.kind === 'yarn' || (wantsProp && t.kind === 'prop' && t.fallen && t.lastTouchedBy === cat);
    if (!ok) continue;
    const d = cat.distTo(t.pos) - (t.kind === 'mouse' ? 1 : 0) - (t.kind === 'prop' ? 2 : 0);
    if (d < bd) {
      bd = d;
      best = t;
    }
  }
  return best;
}

/**
 * HandNap: a drowsy friend comes to a hand that has been still for 5 s, lies down against it and falls asleep.
 * It sleeps until the hand is withdrawn. +1 friendship per 5 s; "Can't move, cat asleep" at 20 s.
 * @type {import('../../brain.js').Behaviour}
 */
export const handNap = {
  name: 'handNap',
  label: (cat) => (cat.asleep ? 'asleep on your hand' : cat.memory.handNap.phase === 'go' ? 'coming to curl up by your hand' : 'settling against your hand'),
  minTime: 3,
  inertia: 0.3,
  cooldown: 45,
  score(cat, sim) {
    if (cat.brain.current === handNap) return 0.7;
    const h = sim.director.hand;
    const need = cat.archetype === 'cuddlebug' || cat.archetype === 'loaf' ? 2 : LEVEL.handNap;
    if (!h.present || cat.friendship.level < need || h.parkedBy || sim.player.petting) return 0;
    const fast = cat.archetype === 'loaf' && cat.friendship.level >= LEVEL.bonded;
    if (h.stillFor < (fast ? 1 : 5) || cat.needs.energy >= 0.5 || cat.distTo(h.pos) > 2 || h.pos.y > 0.6 || cat.life.fear > 0.2) return 0;
    return (0.6 + 0.3 * cat.personality.cuddly) * (1 - cat.needs.energy) * 1.6 * K + 0.25;
  },
  enter(cat, sim) {
    const m = cat.memory.handNap;
    begin(m, 'go');
    m.paid = 0;
    m.slept = 0;
    sim.director.hand.parkedBy = cat;
    const p = nearHand(cat, sim, 0.22);
    m.failed = !p || !cat.goTo(p, { gait: 'walk', arrive: 0.08 });
    cat.express(MOODS.sleepy);
    cat.express({ eyeOpen: 0.5, tail: 'neutral' });
  },
  update(cat, sim, dt) {
    const m = cat.memory.handNap;
    const h = sim.director.hand;
    if (m.failed) return true;
    m.t += dt;
    // the hand left: wake (if asleep) and get up
    if (!h.present || h.stillFor < 0.05 || cat.distTo(h.pos) > (m.phase === 'go' ? 3 : 0.6)) return true;
    if (m.phase === 'go') {
      if (cat.moving) return m.t > 8;
      begin(m, 'settle');
      cat.faceToward(h.pos);
      cat.setPosture('side');
      cat.express({ purr: 0.5, eyeOpen: 0.35, lean: 0.3, tail: 'neutral', arousal: 0.15 });
      return false;
    }
    if (m.phase === 'settle') {
      cat.express({ eyeOpen: Math.max(0.05, 0.35 - m.t * 0.07) });
      if (m.t < 4) return false;
      begin(m, 'asleep');
      cat.asleep = true;
      cat.express({ eyeOpen: 0, purr: 0.25, arousal: 0.05 });
      sim.bus.emit('cat:sleep', { cat });
      return false;
    }
    m.slept += dt;
    if (m.slept - m.paid >= 5) {
      m.paid += 5;
      sim.addFriendship(cat, 1, 'handNap');
    }
    if (m.slept >= 20) sim.moments.trigger('cantMove', cat);
    return cat.needs.energy >= 0.95;
  },
  exit(cat, sim) {
    const h = sim.director.hand;
    if (h.parkedBy === cat) h.parkedBy = null;
    cat.stop();
    if (cat.asleep) {
      cat.asleep = false;
      cat.life.wokeAt = sim.time;
      cat.life.wakeChain = true;
      sim.bus.emit('cat:wake', { cat });
    }
    cat.relax();
    if (cat.posture === 'side') cat.setPosture('sphinx');
  },
};
