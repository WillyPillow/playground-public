// The hunt: notice -> fixate -> stalk or chase -> wiggle -> pounce -> result -> reset, earned by prey-like motion.
// The bookkeeping (which lure, how much interest it has earned) lives on cat.hunt and is kept by
// toys/prey.js whether or not the cat is hunting; this behaviour starts once the interest passes the cat's
// commit threshold and plays the sequence, including what each toy does when it is caught.
// See docs/design/cat-behaviour.md recommendations 2, 10, 13, 18 and appendix E.

import { clamp } from '../../../../core/math.js';
import { POUNCE_MAX } from '../../motor.js';
import { targetLure, commitThreshold, maxReach, pounceTime, wiggleTime, fixateTime, huntSkill, bumpNovelty, CATCH_RADIUS, BORED_AFTER, TOY_NAMES } from '../../../toys/prey.js';
import { wear } from './body.js';

export const HUNT_PHASES = Object.freeze(['notice', 'fixate', 'stalk', 'chase', 'wiggle', 'pounce', 'reset', 'ambush', 'watch', 'hold', 'carry', 'lazy', 'lost']);
/** forepaws land this far ahead of the root */
export const PAW_REACH = 0.18;
export const ROOM_GAP = 1.8;
export const PERSONAL_LOCKOUT = 2.5;
/** a fetched toy counts as a gift when it is put down this close to the hand (metres) */
export const GIFT_RANGE = 0.6;
/** Air cat: the rear-up clap reaches a feather this far above the cat's feet (it rears below 0.95 m) */
export const AIR_CAT_HEIGHT = 0.75;
/** Paw from the void: this many bats from inside cover within this many seconds */
export const VOID_BATS = 3;
export const VOID_WINDOW = 10;
export const FRUSTRATION_PER_POUNCE = 0.14;
/** the feather and the last of its string count as one soft target this wide (tunes the wand's catch rate toward one in three) */
export const FEATHER_SIZE = 0.21;
/** when the room has not seen a pounce for this long, the first cat to answer fixates for a fraction of the usual time */
export const FIRST_ANSWER_QUIET = 6;
export const FIRST_ANSWER_SCALE = 0.6;
const BAT_RANGE = 0.42;
const PREP = 0.22; // the motor's pounce wind-up
const AIM = { x: 0, y: 0, z: 0 };
const PHASE_LABEL = { notice: 'noticing', fixate: 'staring at', stalk: 'stalking', chase: 'chasing', wiggle: 'about to pounce on', pounce: 'pouncing on', reset: 'looking for', ambush: 'lying in wait for', watch: 'watching', hold: 'holding', carry: 'carrying', lazy: 'lazily batting at', lost: 'looking for' };

function setPhase(cat, sim, phase, dur = 0) {
  const m = cat.memory.chase;
  m.phase = phase;
  m.t = 0;
  m.first = true;
  m.dur = dur;
  m.seen[phase] = true;
}

function releaseToken(cat, sim, gap) {
  const tok = sim.attention.token;
  if (tok.cat === cat) {
    tok.cat = null;
    if (gap) tok.freeAt = sim.time + gap;
  }
  cat.hunt.lock = false;
}

function takeToken(cat, sim) {
  const tok = sim.attention.token;
  const h = cat.hunt;
  if (sim.time - h.lastPounceAt < PERSONAL_LOCKOUT) return false;
  if (tok.cat && tok.cat !== cat) {
    // the gremlin may steal the token when her interest leads by 0.3
    const o = tok.cat;
    if (!(cat.archetype === 'gremlin' && o.memory.chase && o.memory.chase.phase === 'wiggle' && h.interest > o.hunt.interest + 0.3)) return false;
    o.hunt.lock = false;
    o.express({ wiggle: 0 });
    setPhase(o, sim, 'fixate', 0.6);
  } else if (sim.time < tok.freeAt) return false;
  tok.cat = cat;
  h.lock = true;
  return true;
}

function reward(cat, sim, fun, xp, key) {
  const fav = key && key === cat.hunt.favourite ? 1.5 : 1;
  cat.needs.fun = Math.min(1, cat.needs.fun + fun);
  sim.addFriendship(cat, xp * fav, 'play');
}

const copy = (p) => ({ x: p.x, y: p.y, z: p.z });

function swat(cat, sim, l, lo, hi) {
  const power = cat.rng.range(lo, hi);
  cat.play('bat', { target: l.pos });
  if (l.toy) {
    l.toy.poked = true; // played with: no longer a new thing to inspect
    const a = cat.yaw + cat.rng.jitter(0.7);
    sim.toys.kick(l.toy, Math.sin(a) * 2.4 * power, 0.7 * power, Math.cos(a) * 2.4 * power, cat);
  }
  sim.bus.emit('cat:bat', { cat, toy: l.toy, pos: copy(l.pos), power });
  // Paw from the void: a cat that will not come out of cover, batting at what the player dangles past it
  if (cat.surface && cat.surface.enclosed) {
    const m = cat.memory.chase;
    const now = sim.time;
    m.voidBats = (m.voidBats || []).filter((t) => now - t < VOID_WINDOW);
    m.voidBats.push(now);
    if (m.voidBats.length >= VOID_BATS) sim.moments.trigger('pawFromVoid', cat);
  }
}

/** What is at the cat's paws that is real (a treat or a toy), for the laser's "clean kill". */
function realThingNear(sim, x, z, r) {
  const items = sim.toys.items;
  for (let i = 0; i < items.length; i++) {
    const t = items[i];
    if (t.removed || t.heldBy || t.kind === 'prop') continue;
    if (Math.hypot(t.pos.x - x, t.pos.z - z) < r && t.pos.y < 0.4) return t;
  }
  return null;
}

/** The landing: did the paws come down on it, and what happens next. */
function resolvePounce(cat, sim, l) {
  const m = cat.memory.chase;
  const h = cat.hunt;
  const now = sim.time;
  const px = cat.pos.x + Math.sin(cat.yaw) * PAW_REACH;
  const pz = cat.pos.z + Math.cos(cat.yaw) * PAW_REACH;
  const radius = (CATCH_RADIUS + (l.toy ? l.toy.radius : l.kind === 'feather' ? FEATHER_SIZE : 0.03)) * (h.misses >= 3 ? 1.6 : 1);
  const near = Math.hypot(l.pos.x - px, l.pos.z - pz) < radius && Math.abs(l.pos.y - cat.pos.y) < 0.5;
  const pos = copy(cat.pos);
  h.lastPounceAt = now;
  h.pounces++;
  cat.needs.energy = Math.max(0, cat.needs.energy - 0.008);
  cat.express({ wiggle: 0 });
  releaseToken(cat, sim, ROOM_GAP);
  m.resetScale = 1;
  m.fished = false;
  m.blocked = 0;

  if (l.kind === 'laser') {
    h.lastLaserPounceAt = now;
    const real = realThingNear(sim, l.pos.x, l.pos.z, 0.15) || realThingNear(sim, px, pz, 0.15);
    if (real) {
      // the clean kill: the hunt ended on something real
      h.frustration = 0;
      h.misses = 0;
      h.catches++;
      reward(cat, sim, 0.2, 4, 'laser');
      sim.bus.emit('cat:catch', { cat, toy: real, pos, clean: true });
      if (real.kind === 'treat') {
        sim.toys.remove(real);
        cat.play('eat', { target: real.pos, duration: 1.1 });
        cat.needs.food = Math.min(1, cat.needs.food + 0.12);
        sim.bus.emit('cat:bite', { cat, what: 'treat', pos: copy(real.pos) });
      } else swat(cat, sim, { toy: real, pos: real.pos }, 0.3, 0.6);
      return setPhase(cat, sim, 'reset', cat.rng.range(1.2, 1.8));
    }
    h.frustration = Math.min(1, h.frustration + FRUSTRATION_PER_POUNCE);
    h.misses++;
    reward(cat, sim, 0.07, 0.5, 'laser');
    // the dot was on somebody else
    for (const o of sim.cats) if (o !== cat && o.behaviour !== 'chase' && Math.hypot(o.pos.x - l.pos.x, o.pos.z - l.pos.z) < 0.2 && Math.abs(o.pos.y - cat.pos.y) < 0.3) sim.moments.trigger('friendlyFire', cat);
    sim.bus.emit('cat:miss', { cat, toy: null, pos });
    if (h.frustration >= 1 && now - h.protestAt > 180) h.protestDue = true;
    return setPhase(cat, sim, 'reset', cat.rng.range(0.6, 1.4));
  }
  if (!near || !l.catchable || (l.heldBy && l.heldBy !== cat)) {
    h.misses++;
    reward(cat, sim, 0.07, 0.5, l.kind);
    sim.bus.emit('cat:miss', { cat, toy: l.toy, pos });
    return setPhase(cat, sim, 'reset', cat.rng.range(0.6, 1.4));
  }
  // caught
  h.misses = 0;
  h.catches++;
  h.frustration = Math.max(0, h.frustration - 0.3);
  reward(cat, sim, 0.22, 1.5, l.kind);
  sim.bus.emit('cat:catch', { cat, toy: l.toy, pos });
  if (!h.favouriteShown && l.kind === h.favourite && h.catches >= 3) {
    h.favouriteShown = true;
    sim.bus.emit('cat:favourite', { cat, toy: l.kind, name: TOY_NAMES[l.kind] });
    sim.bus.emit('toast', { text: `${cat.name} loves ${TOY_NAMES[l.kind]}`, kind: 'info' });
  }
  if (l.kind === 'feather') {
    // pinned under the paws, then taken in the mouth: the string's end follows the cat
    sim.toys.wand.heldBy = cat;
    h.lock = true;
    m.taut = 0;
    m.slack = 0;
    m.slip = 0;
    m.tug = false;
    m.won = 0;
    wear(cat, 'proud');
    return setPhase(cat, sim, 'hold', cat.rng.range(1.2, 3));
  }
  const toy = l.toy;
  toy.poked = true;
  if (toy.kind === 'mouse') {
    sim.bus.emit('toy:squeak', { toy, pos: copy(toy.pos) });
    if (cat.pickUp(toy)) {
      h.lock = true;
      wear(cat, 'proud');
      cat.say('mrrp', 0.5); // the muffled mrrow through a full mouth
      const fetch = cat.friendship.level >= 3 || cat.archetype === 'hunter';
      m.carryPlan = fetch ? 'fetch' : cat.rng.chance(0.35) ? 'flick' : 'stash';
      m.carryGo = false;
      return setPhase(cat, sim, 'carry', 9);
    }
  } else if (toy.kind === 'yarn') {
    if (cat.pickUp(toy)) {
      // grab and bunny-kick, lying on one side
      h.lock = true;
      cat.setPosture('side');
      cat.play('kick', { duration: cat.rng.range(1.6, 2.8) });
      wear(cat, 'lazy', { arousal: 0.8 });
      m.carryPlan = 'kick';
      return setPhase(cat, sim, 'carry', 3.2);
    }
  }
  // the bell ball (and anything that could not be grabbed): bat it away, the game goes on by itself
  swat(cat, sim, l, 0.4, 1);
  m.resetScale = 0.5;
  return setPhase(cat, sim, 'reset', cat.rng.range(0.4, 0.8));
}

/** @type {import('../../brain.js').Behaviour} */
export const chase = {
  name: 'chase',
  label: (cat) => `${PHASE_LABEL[cat.memory.chase.phase] || 'chasing'} ${TOY_NAMES[cat.memory.chase.kind] || 'something'}`,
  minTime: 1,
  inertia: 0.25,
  score(cat, sim) {
    const h = cat.hunt;
    if (cat.brain.current === chase) return 0.62;
    if (!h.key || cat.asleep || cat.needs.energy < 0.1) return 0;
    if (cat.life.fear >= 0.5) return 0; // a frightened cat does not hunt
    if (h.interest < commitThreshold(cat) * h.commitScale * (cat.life.eagerUntil > sim.time ? 0.5 : 1)) return 0;
    return Math.min(0.95, 0.5 + 0.3 * h.interest + 0.15 * (1 - cat.needs.fun));
  },
  enter(cat, sim) {
    const m = cat.memory.chase;
    const h = cat.hunt;
    m.seen = m.seen || {};
    m.kind = h.key;
    m.planAt = 0;
    m.burstUntil = 0;
    m.pauseUntil = 0;
    m.stalkFor = 0;
    m.batAt = 0;
    m.resetScale = 1;
    m.chatterAt = 0;
    m.noPounceUntil = 0;
    m.fished = false;
    m.stuckFor = 0;
    m.gx = m.gz = 1e9;
    m.wx = cat.pos.x;
    m.wz = cat.pos.z;
    m.noProgress = 0;
    m.blocked = 0;
    m.ax = m.az = 0;
    h.engaged = true;
    h.boredFor = 0;
    cat.moodHint = 'playful';
    if (cat.action) cat.stopAction();
    if (cat.posture === 'loaf' || cat.posture === 'curl' || cat.posture === 'side' || cat.posture === 'belly') cat.setPosture('sphinx'); // head up, paws free
    wear(cat, 'noticing');
    setPhase(cat, sim, cat.needs.energy < 0.25 ? 'lazy' : 'notice', cat.rng.range(0.1, 0.3));
    if (cat.rng.chance(0.2 + 0.4 * cat.personality.chatty)) cat.say('chirp', 0.6);
  },
  update(cat, sim, dt) {
    const m = cat.memory.chase;
    const h = cat.hunt;
    const now = sim.time;
    const l = targetLure(cat, sim);
    const first = m.first;
    m.first = false;
    m.t += dt;
    const phase = m.phase;

    if (phase === 'lost') {
      // the dot went out under its paws: lift the paw, look under it, look at you
      if (m.t < 0.9) {
        if (!cat.action) cat.play('sniff', { duration: 0.9 });
      } else cat.look(sim.attention.presence());
      return m.t >= m.dur;
    }
    if (phase === 'carry') return carryToy(cat, sim, dt); // the toy in its mouth is no longer a lure
    if (!l) {
      if (m.kind === 'laser' && !sim.toys.laser.on && now - h.lastLaserPounceAt < 0.6 + PREP && !cat.jumping) {
        releaseToken(cat, sim, 0);
        wear(cat, 'curious');
        if (cat.posture === 'crouch') cat.setPosture('stand');
        setPhase(cat, sim, 'lost', 2);
        sim.moments.trigger('whereDidItGo', cat);
        return false;
      }
      return !cat.jumping;
    }
    m.kind = l.kind;
    if (phase !== 'reset' || m.t > m.dur * 0.5) cat.look(l.pos);

    if (phase === 'pounce') {
      // judged at touchdown: the motor's landing recovery (0.16 s) is not flight, and a feather at wand speed
      // has left the catch radius by the end of it
      const j = cat.motor.jump;
      if (!cat.jumping || (j && j.phase === 'land')) resolvePounce(cat, sim, l);
      return false;
    }
    if (phase === 'hold') return holdFeather(cat, sim, l, dt);
    if (cat.needs.energy < 0.06) return true;
    // watchdog: a route that goes nowhere for 2 s is dropped; the third time the cat gives the hunt up
    if (cat.moving && !cat.jumping && Math.hypot(cat.pos.x - m.wx, cat.pos.z - m.wz) < 0.05) {
      m.noProgress += dt;
      if (m.noProgress > 2) {
        m.noProgress = 0;
        cat.stop();
        m.planAt = now + 0.8;
        m.pauseUntil = now + 0.8;
        m.gx = 1e9;
        if (++m.blocked >= 3) {
          if (l.toy) {
            h.ignoreToy = l.toy;
            h.ignoreToyUntil = now + 20;
          }
          h.interest = -0.3;
          sim.attention.refuse(cat, 'stuck');
          return true;
        }
      }
    } else {
      m.noProgress = 0;
      m.wx = cat.pos.x;
      m.wz = cat.pos.z;
    }
    if (h.boredFor > BORED_AFTER && !cat.jumping) {
      // bored: leave, groom a shoulder
      if (cat.posture === 'crouch' || cat.posture === 'stand') cat.setPosture('sit');
      cat.play('groom', { duration: 2 });
      return true;
    }
    if (phase === 'reset') {
      if (first) {
        wear(cat, 'reset');
        if (cat.posture === 'crouch') cat.setPosture('stand');
      }
      if (h.protestDue) return true; // the protest behaviour takes over
      if (m.t >= m.dur) setPhase(cat, sim, 'fixate', fixateTime(cat, cat.rng) * m.resetScale);
      return false;
    }
    if (phase === 'notice') {
      // the first answer to fresh play is quick: nobody has pounced for a while, so the stare is short
      if (m.t >= m.dur) setPhase(cat, sim, 'fixate', fixateTime(cat, cat.rng) * (now - sim.attention.token.freeAt > FIRST_ANSWER_QUIET ? FIRST_ANSWER_SCALE : 1));
      return false;
    }

    const world = sim.world;
    const surf = l.surface ? world.surfaceById(l.surface) : null;
    const ground = surf ? surf.y : world.floorHeight(l.pos.x, l.pos.z);
    const d = cat.distTo(l.pos);
    const above = l.pos.y - Math.max(ground, cat.pos.y);
    const high = above > 0.7; // out of reach above (a feather held up, the dot on a wall)
    const sameLevel = Math.abs(ground - cat.pos.y) < 0.2 && !cat.jumping;
    const tired = cat.needs.energy < 0.5;
    const reach = Math.min(POUNCE_MAX - 0.05, tired ? Math.min(0.6, maxReach(cat)) : maxReach(cat));
    const frustrated = l.kind === 'laser' && h.frustration >= 0.6;

    if (phase === 'lazy') {
      // flop play: too tired to hunt, never too tired to bat at what comes within reach
      wear(cat, 'lazy');
      if (cat.needs.energy >= 0.3) setPhase(cat, sim, 'fixate', 0.5);
      else if (d < 0.5 && !high && now >= m.batAt && !cat.action && !cat.moving) {
        m.batAt = now + cat.rng.range(0.8, 1.6);
        swat(cat, sim, l, 0.2, 0.5);
        cat.needs.fun = Math.min(1, cat.needs.fun + 0.03);
      } else if (m.t > 12 && d > 1) return true;
      return false;
    }
    if (phase === 'fixate') {
      // frozen: only the tail tip moves
      if (first) {
        cat.stop();
        if (cat.posture === 'stand' || cat.posture === 'rear') cat.setPosture('crouch');
      }
      wear(cat, frustrated ? 'frustrated' : 'hunting');
      if (frustrated && now >= m.chatterAt && !cat.jumping) {
        m.chatterAt = now + 4;
        cat.play('chatter', { duration: 1 });
        cat.say('chatter', 0.6);
      }
      if (!cat.moving) cat.faceToward(l.pos);
      if (m.t < m.dur) return false;
      if (!h.visible) setPhase(cat, sim, 'ambush', 5);
      else if (high) setPhase(cat, sim, 'watch', 0);
      else if (d > 2 || (l.speed > 1.2 && d > reach)) setPhase(cat, sim, 'chase', 0);
      else {
        m.stalkFor = cat.rng.range(1.5, 4) * (tired ? 0.6 : 1);
        setPhase(cat, sim, 'stalk', 0);
      }
      return false;
    }
    if (phase === 'wiggle') {
      if (first) {
        cat.stop();
        cat.setPosture('crouch');
        m.ax = l.pos.x;
        m.az = l.pos.z;
      }
      wear(cat, 'wiggle', { wiggle: Math.min(1, m.t / 0.25) });
      cat.faceToward(l.pos);
      if (Math.hypot(l.pos.x - m.ax, l.pos.z - m.az) > 0.35) {
        // it moved: re-aim and resume with 60% of the time left
        m.ax = l.pos.x;
        m.az = l.pos.z;
        m.dur = m.t + (m.dur - m.t) * 0.6;
        if (d > reach + 0.4 || !sameLevel || high) {
          cat.express({ wiggle: 0 });
          releaseToken(cat, sim, 0);
          m.stalkFor = 2;
          setPhase(cat, sim, d > 2 ? 'chase' : 'stalk', 0);
          return false;
        }
      }
      if (m.t < m.dur) return false;
      // launch: ballistic, led by skill, with an error that grows with arousal
      const T = pounceTime(d) + PREP;
      const skill = huntSkill(cat);
      const sigma = 0.04 + 0.06 * cat.pose.arousal + (frustrated ? 0.05 : 0);
      const tx = l.pos.x + l.vel.x * T * skill + cat.rng.gauss() * sigma;
      const tz = l.pos.z + l.vel.z * T * skill + cat.rng.gauss() * sigma;
      const dx = tx - cat.pos.x;
      const dz = tz - cat.pos.z;
      const dd = Math.hypot(dx, dz) || 1;
      const land = clamp(dd - PAW_REACH, 0.12, reach); // the root lands short so the paws come down on it
      AIM.x = cat.pos.x + (dx / dd) * land;
      AIM.z = cat.pos.z + (dz / dd) * land;
      cat.express({ wiggle: 0 });
      if (cat.pounceAt(AIM)) {
        wear(cat, 'launch');
        setPhase(cat, sim, 'pounce', 0);
        sim.bus.emit('cat:pounce', { cat, target: l.toy, pos: copy(cat.pos) });
      } else {
        // no clear line to leap along: walk up to it and use a paw instead
        releaseToken(cat, sim, 0);
        cat.setPosture('stand');
        m.stalkFor = 1.5;
        m.noPounceUntil = now + 4;
        setPhase(cat, sim, 'chase', 0);
      }
      return false;
    }
    if (phase === 'ambush') {
      // it slipped behind something: go to the edge, wait there for up to five seconds
      wear(cat, 'hunting');
      if (h.visible) {
        cat.stop();
        m.stalkFor = 1;
        setPhase(cat, sim, 'stalk', 0);
      } else if (m.t >= m.dur) {
        if (l.toy && !m.fished) {
          // it is not coming out: go and fish for it with a paw
          m.fished = true;
          m.noPounceUntil = now + 6;
          if (cat.posture !== 'stand') cat.setPosture('stand');
          setPhase(cat, sim, 'chase', 0);
        } else {
          h.interest = Math.min(h.interest, 0);
          setPhase(cat, sim, 'reset', 1);
        }
      } else if (now >= m.planAt && !cat.jumping && d > 0.7) {
        m.planAt = now + 0.5;
        if (cat.posture !== 'crouch') cat.setPosture('crouch');
        cat.goTo(l.pos, { gait: 'stalk', surface: l.surface, arrive: 0.6 });
      }
      return false;
    }
    if (phase === 'watch') {
      // out of reach overhead: sit underneath (or stand up the wall) and stare, tail tip going
      wear(cat, frustrated ? 'frustrated' : 'hunting');
      if (!high) setPhase(cat, sim, 'fixate', 0.4);
      else if (d > 0.6) {
        if (now >= m.planAt && !cat.jumping) {
          m.planAt = now + 0.5;
          if (cat.posture !== 'stand') cat.setPosture('stand');
          if (!cat.goTo(l.pos, { gait: 'trot', surface: l.surface, arrive: 0.45 })) h.boredFor += 0.6;
        }
      } else if (!cat.moving) {
        cat.faceToward(l.pos);
        const want = above < 0.95 && d < 0.45 ? 'rear' : 'sit';
        if (cat.posture !== want) {
          cat.setPosture(want);
          if (cat.action === 'chatter') cat.stopAction();
        }
        if (want === 'rear' && now >= m.batAt && !cat.action) {
          m.batAt = now + cat.rng.range(0.7, 1.3);
          swat(cat, sim, l, 0.2, 0.5); // both paws clap at the bug
          // Air cat: up on her hind legs, forepaws at a feather held high (a pounce cannot reach that height)
          if (l.kind === 'feather' && above >= AIR_CAT_HEIGHT) sim.moments.trigger('airCat', cat);
        } else if (want === 'sit' && m.t > 2 && now >= m.chatterAt) {
          m.chatterAt = now + cat.rng.range(4, 7);
          cat.play('chatter', { duration: 1.2 });
          cat.say('chatter', 0.5);
        }
      }
      return false;
    }

    // stalk or chase: both end in the wiggle
    const inRange = sameLevel && !high && d >= 0.35 && d <= reach;
    if (sameLevel && !high && d < BAT_RANGE && (l.speed < 0.6 || phase === 'stalk')) {
      // right on top of it: pat, pat, paw on it
      cat.stop();
      cat.faceToward(l.pos);
      if (now >= m.batAt && !cat.action) {
        m.batAt = now + cat.rng.range(0.6, 1.1);
        if (l.kind === 'laser' && l.still > 2) {
          if (cat.posture === 'crouch') cat.setPosture('stand');
          cat.play('tap', { target: l.pos });
        } else swat(cat, sim, l, 0.3, 0.9);
        cat.needs.fun = Math.min(1, cat.needs.fun + 0.03);
        if (l.kind === 'laser') h.frustration = Math.min(1, h.frustration + 0.03);
      }
      return false;
    }
    if (inRange && now >= m.noPounceUntil && (l.speed < 0.6 || phase === 'chase' || m.t > m.stalkFor) && l.speed < 3.5 && takeToken(cat, sim)) {
      const w = wiggleTime(cat, cat.rng);
      setPhase(cat, sim, 'wiggle', phase === 'chase' && l.speed > 0.6 ? w * 0.4 : w);
      return false;
    }
    if (!h.visible && phase !== 'chase') {
      setPhase(cat, sim, 'ambush', 5);
      return false;
    }
    if (high && d < 0.7) {
      setPhase(cat, sim, 'watch', 0);
      return false;
    }
    if (phase === 'stalk') {
      wear(cat, 'stalking');
      if (cat.posture !== 'crouch' && !cat.jumping) cat.setPosture('crouch');
      if (d > 2.4 || (l.speed > 1.2 && d > reach + 0.3) || m.t > m.stalkFor + 2.5) {
        setPhase(cat, sim, 'chase', 0);
        return false;
      }
      if (now < m.noPounceUntil) {
        setPhase(cat, sim, 'chase', 0);
        return false;
      }
      if (inRange) {
        // close enough, waiting for the moment (or for the token): frozen, eyes locked
        cat.stop();
        cat.faceToward(l.pos);
        cat.express({ tail: 'twitch' });
        return false;
      }
      // creep in bursts of 0.4 - 0.8 s; freeze when the target has been still for 0.3 s
      if (now >= m.burstUntil && now >= m.pauseUntil) {
        if (cat.moving && m.burstUntil > 0) {
          cat.stop();
          m.pauseUntil = now + cat.rng.range(0.3, 0.6) * (l.still >= 0.3 ? 1.6 : 1);
          m.burstUntil = 0;
        } else if (!cat.jumping) {
          m.burstUntil = now + cat.rng.range(0.4, 0.8);
          if (!cat.goTo(l.pos, { gait: 'stalk', surface: l.surface, arrive: Math.max(0.4, reach * 0.7) })) h.boredFor += 0.5;
        }
      }
      return false;
    }
    // chase
    // cannot get any nearer (under the sofa, behind the plant): stare a little, then give it up and look at the player
    m.stuckFor = cat.moving || d < BAT_RANGE ? 0 : m.stuckFor + dt;
    if (m.stuckFor > 1.5) {
      m.stuckFor = 0;
      if (!l.toy) {
        setPhase(cat, sim, 'fixate', 1.5);
        return false;
      }
      h.ignoreToy = l.toy;
      h.ignoreToyUntil = now + 20;
      h.interest = 0;
      cat.setPosture('sit');
      cat.look(sim.attention.presence());
      sim.attention.refuse(cat, 'stuck');
      return true;
    }
    wear(cat, 'chasing');
    if (cat.posture !== 'stand' && !cat.jumping) cat.setPosture('stand');
    // re-plan when the target has moved on; from up on furniture (a jump down is pending) only for a big move
    const shift = Math.hypot(l.pos.x - m.gx, l.pos.z - m.gz);
    if (now >= m.planAt && !cat.jumping && (!cat.moving || shift > (cat.motor.surface ? 0.9 : 0.25))) {
      m.planAt = now + (cat.motor.surface ? 1.2 : 0.25);
      m.gx = l.pos.x;
      m.gz = l.pos.z;
      const gait = !tired && (d > 2 || l.speed > 1.5) ? 'run' : 'trot';
      if (!cat.goTo(l.pos, { gait, surface: l.surface, arrive: 0.3 })) h.boredFor += 0.6;
    }
    if (d < 1.2 && l.speed < 0.3 && sameLevel && m.t > 0.4 && now >= m.noPounceUntil) {
      m.stalkFor = 0.8;
      setPhase(cat, sim, 'stalk', 0);
    }
    return false;
  },
  exit(cat, sim) {
    const h = cat.hunt;
    const w = sim.toys.wand;
    if (w.heldBy === cat) w.heldBy = null;
    if (cat.carrying) cat.drop();
    releaseToken(cat, sim, 0);
    h.engaged = false;
    h.lock = false;
    h.interest = Math.min(h.interest, 0.1);
    cat.stop();
    cat.moodHint = null;
    cat.look(null);
    const groom = cat.action === 'groom';
    cat.relax();
    if (cat.posture === 'crouch' || cat.posture === 'rear') cat.setPosture('stand');
    if (cat.action && !groom) cat.stopAction();
  },
};

/** The feather is in its mouth: hold, tug if the string is pulled, win if the player gives slack. */
function holdFeather(cat, sim, l, dt) {
  const m = cat.memory.chase;
  const h = cat.hunt;
  const w = sim.toys.wand;
  if (w.heldBy !== cat) {
    h.lock = false;
    setPhase(cat, sim, 'reset', 0.8);
    return false;
  }
  if (m.won > 0) {
    // it won: on its side, bunny kicks, then it lets go and looks at you
    m.won -= dt;
    if (m.won <= 0) {
      w.heldBy = null;
      h.lock = false;
      cat.stopAction();
      cat.setPosture('sphinx');
      cat.look(sim.attention.presence());
      h.interest = 0;
      return true;
    }
    return false;
  }
  const stretch = w.stretch;
  m.taut = stretch > 1.05 ? m.taut + dt : 0;
  m.slack = stretch < 0.95 ? m.slack + dt : 0;
  m.slip = stretch > 1.25 ? m.slip + dt : 0;
  if (m.slip >= 0.6) {
    // pulled out of its mouth: it lunges again
    w.heldBy = null;
    h.lock = false;
    h.lastPounceAt = sim.time - 1.5;
    if (cat.action) cat.stopAction();
    setPhase(cat, sim, 'fixate', 0.3);
    return false;
  }
  if (m.taut >= 0.4) {
    if (!m.tug) {
      m.tug = true;
      cat.say('growl', 0.4); // the low play-growl
      sim.bus.emit('wand:tug', { cat, pos: copy(l.pos) });
    }
    if (cat.posture !== 'stand') cat.setPosture('stand');
    if (!cat.action) cat.play('shake', { duration: 0.5 });
    wear(cat, 'launch', { tail: 'lash' });
    cat.faceToward(w.handle);
    m.dur = Math.max(m.dur, m.t + 0.5);
  } else if (m.tug && stretch < 1.02) m.tug = false;
  if (m.slack >= 1.5 || (m.t >= m.dur && !m.tug)) {
    // slack: the cat wins
    m.won = cat.rng.range(1.4, 2.2);
    cat.setPosture('side');
    cat.play('kick', { duration: m.won });
    wear(cat, 'lazy', { arousal: 0.8 });
    h.frustration = 0;
    reward(cat, sim, 0.2, 4, 'feather');
    bumpNovelty(cat, 'feather', 0.1);
    sim.bus.emit('cat:win', { cat, what: 'feather', pos: copy(cat.pos) });
  }
  return false;
}

/** A toy is in its mouth (or under its paws): fetch it, stash it, flick it, or bunny-kick it. */
function carryToy(cat, sim, dt) {
  const m = cat.memory.chase;
  const h = cat.hunt;
  const toy = cat.carrying;
  const done = (next, dur) => {
    if (cat.carrying) cat.drop();
    h.lock = false;
    if (cat.action === 'kick') cat.stopAction();
    if (cat.posture !== 'stand' && cat.posture !== 'sit') cat.setPosture('stand');
    setPhase(cat, sim, next, dur);
    return false;
  };
  if (!toy) return done('reset', 0.8);
  const plan = m.carryPlan;
  if (plan === 'kick') {
    if (!cat.action || m.t >= m.dur) {
      done('reset', 1);
      sim.toys.kick(toy, Math.sin(cat.yaw) * 0.8, 0.4, Math.cos(cat.yaw) * 0.8, cat);
    }
    return false;
  }
  if (plan === 'flick') {
    if (m.t > 0.9) {
      // flicked into the air with a paw, to be caught again
      done('fixate', 0.4);
      const a = cat.yaw + cat.rng.jitter(1.2);
      sim.toys.kick(toy, Math.sin(a) * 1.1, 2.4, Math.cos(a) * 1.1, cat);
      cat.play('bat', { target: toy.pos });
      sim.bus.emit('cat:bat', { cat, toy, pos: copy(toy.pos), power: 0.6 });
    }
    return false;
  }
  // fetch (drop it at the player's hand) or stash (bed or box): head high, tail up
  wear(cat, 'proud');
  if (!m.carryGo) {
    if (cat.jumping) return false; // still landing from the pounce that caught it: no route can start yet
    m.carryGo = true;
    let ok;
    if (plan === 'fetch') ok = cat.goTo(sim.world.randomPoint(cat.rng, { near: sim.attention.presenceOnFloor(), radius: 0.35 }), { gait: 'trot' });
    else {
      const first = cat.rng.chance(0.5) ? 'bed' : 'box';
      const spot = sim.world.spots[first];
      ok = cat.goTo(spot, { gait: 'walk', surface: spot.surface || null, arrive: 0.3 });
      if (!ok) {
        // no room there (someone is in it): the other hiding place
        const other = sim.world.spots[first === 'bed' ? 'box' : 'bed'];
        ok = cat.goTo(other, { gait: 'walk', surface: other.surface || null, arrive: 0.3 });
      }
    }
    if (!ok) return done('reset', 1);
    return false;
  }
  if (cat.moving && m.t < m.dur) return false;
  if (plan === 'fetch') {
    cat.look(sim.attention.presence());
    // a gift is a toy put down at the player's hand; one dropped where the camera is (no hand in the room, or
    // she gave up waiting) is just a dropped toy
    const hand = sim.director.hand;
    if (hand.present && !cat.moving && Math.hypot(toy.pos.x - hand.pos.x, toy.pos.z - hand.pos.z) <= GIFT_RANGE) {
      sim.bus.emit('cat:gift', { cat, toy });
      sim.addFriendship(cat, 2, 'bunt', { initiated: true });
    }
  }
  h.interest = 0;
  done('reset', 1.2);
  return true;
}
