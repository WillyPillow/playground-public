// Petted: the conversation between the hand and the cat. The numbers (zones, stroke quality, the bliss and
// overstimulation ladders) are kept on cat.pet by sim/petting.js; this behaviour turns them into body language
// (pose.petted, purr, tail, ears, eyes, lean, posture, actions) and events (cat:pet, cat:swat, vocals).
// Phases: pet -> after (the hand left: lean after it, ask for more) | trap (belly) | bap -> leave (walk off, groom).
// See docs/design/cat-behaviour.md recommendations 3 and 12, appendix F.

import { clamp, clamp01 } from '../../../../core/math.js';
import { petTouch, PET_ZONES, bellyPrivilege } from '../../../petting.js';
import { wear } from './body.js';

/** Kept for callers of the first skeleton: like values per zone (see PET_ZONES in sim/petting.js). */
export const ZONE_LIKING = Object.freeze(Object.fromEntries(Object.entries(PET_ZONES).map(([k, v]) => [k, v.like])));
export const PET_EVENT_GAP = 0.25;
export const BAP_SULK = 8;
export const WAKE_AFTER = 3;
const POSE_ZONES = { head: 1, chin: 1, cheek: 1, back: 1, rump: 1, belly: 1, tail: 1, paw: 1 };
const AWAY = { x: 0, y: 0, z: 0 };
const copy = (p) => ({ x: p.x, y: p.y, z: p.z });
const lying = (cat) => cat.posture === 'side' || cat.posture === 'belly';
const mine = (cat, sim) => sim.player.petting && sim.player.petting.cat === cat;

function setPhase(m, phase, dur = 0) {
  m.phase = phase;
  m.t = 0;
  m.dur = dur;
  m.seen[phase] = true;
}

/** Which side of the cat the point is on: +1 its left (local +X), -1 its right. */
function sideOf(cat, p) {
  const lx = (p.x - cat.pos.x) * Math.cos(cat.yaw) - (p.z - cat.pos.z) * Math.sin(cat.yaw);
  return lx >= 0 ? 1 : -1;
}

/** @type {import('../../brain.js').Behaviour} */
export const petted = {
  name: 'petted',
  label(cat) {
    const m = cat.memory.petted;
    if (m.phase === 'leave') return 'had enough, grooming it off';
    if (m.phase === 'trap') return 'springing the belly trap';
    if (m.phase === 'after') return 'asking for more';
    const p = cat.pet;
    return p.stage >= 2 ? 'getting twitchy' : p.like < 0 ? 'putting up with it' : p.rung >= 5 ? 'melting' : p.rung >= 2 ? 'purring' : 'being petted';
  },
  inertia: 0.1,
  score(cat, sim) {
    const p = cat.pet;
    if (cat.brain.current === petted && cat.memory.petted.phase !== 'pet') return 0.9;
    if (!mine(cat, sim) || sim.time < p.refuseUntil) return 0;
    if (cat.asleep && p.sleepPet < WAKE_AFTER) return 0; // the sleepy refusal: see Attention
    return 1.2;
  },
  enter(cat, sim) {
    const m = cat.memory.petted;
    const p = cat.pet;
    m.seen = m.seen || {};
    m.eventAt = sim.time - PET_EVENT_GAP;
    m.purrAt = -10;
    m.asked = false;
    m.kneading = false;
    setPhase(m, 'pet');
    cat.stop();
    if (cat.posture === 'crouch' || cat.posture === 'rear') cat.setPosture('stand');
    if (cat.posture === 'curl') cat.setPosture('loaf');
    if (cat.action) cat.stopAction();
    if (sim.time - p.askedAt < 6) {
      // it asked for more and got it
      p.askedAt = -99;
      sim.addFriendship(cat, 3, 'askMore', { initiated: true });
      sim.moments.trigger('askedNicely', cat);
    }
  },
  update(cat, sim, dt) {
    const m = cat.memory.petted;
    const p = cat.pet;
    const now = sim.time;
    const pose = cat.pose;
    m.t += dt;

    if (m.phase === 'trap') {
      // all four paws clamp the hand, hind legs kick; then the innocent stare and a lick of the paw
      if (m.t < m.dur) return false;
      if (!m.released) {
        m.released = true;
        cat.stopAction();
        cat.setPosture('sphinx');
        wear(cat, 'smug');
        cat.look(sim.attention.camera);
        m.dur += 1.6;
        return false;
      }
      cat.play('groom', { duration: 1.2 });
      pose.petted = null;
      p.refuseUntil = now + 1.5;
      return true;
    }
    if (m.phase === 'bap') {
      if (m.t < 0.3) return false;
      // hop 0.8 - 1.2 m away from the hand, sit with its back to you, groom the spot
      pose.petted = null;
      const pt = m.hand;
      let dx = cat.pos.x - pt.x;
      let dz = cat.pos.z - pt.z;
      let d = Math.hypot(dx, dz);
      if (d < 0.05) {
        dx = -Math.sin(cat.yaw);
        dz = -Math.cos(cat.yaw);
        d = 1;
      }
      const r = cat.rng.range(0.8, 1.2);
      AWAY.x = cat.pos.x + (dx / d) * r;
      AWAY.z = cat.pos.z + (dz / d) * r;
      if (cat.posture !== 'stand') cat.setPosture('stand');
      wear(cat, 'sulking', { tail: 'lash' });
      const spot = sim.world.randomPoint(cat.rng, { near: AWAY, radius: 0.25, surfaceId: cat.motor.surface ? cat.motor.surface.id : null });
      cat.goTo(spot, { gait: 'trot', surface: cat.motor.surface });
      setPhase(m, 'leave', cat.rng.range(3, 5));
      m.sat = false;
      return false;
    }
    if (m.phase === 'leave') {
      if (!m.sat) {
        if (cat.moving && m.t < 4) return false;
        m.sat = true;
        m.t = 0;
        cat.stop();
        cat.face(Math.atan2(cat.pos.x - m.hand.x, cat.pos.z - m.hand.z)); // back to the hand
        cat.setPosture('sit');
        wear(cat, 'sulking');
        cat.play('groom', { duration: m.dur });
        return false;
      }
      return m.t >= m.dur;
    }
    if (m.phase === 'after') {
      // the hand has gone: lean after it for a moment, let the purr run down, maybe ask for more
      if (mine(cat, sim) && now >= p.refuseUntil) {
        if (now - p.askedAt < 6) {
          p.askedAt = -99;
          sim.addFriendship(cat, 3, 'askMore', { initiated: true });
          sim.moments.trigger('askedNicely', cat);
        }
        setPhase(m, 'pet');
        return false;
      }
      pose.petted = null;
      const purr = clamp01((p.bliss - 0.3) / 0.4);
      cat.express({ purr, lean: m.t < 0.4 ? m.side * 0.5 : 0, eyeOpen: 0.7, tail: p.bliss > 0.3 ? 'up' : 'neutral' });
      const hand = sim.player.hand;
      if (!m.asked && p.bliss > 0.5 && p.stage < 2 && hand && m.t >= m.askAt && cat.distTo(hand) < 0.9 && (cat.posture === 'stand' || cat.posture === 'sit') && !cat.action) {
        m.asked = true;
        p.askedAt = now;
        cat.play('headbutt', { target: hand });
        cat.say('trill', 0.4);
        cat.look(hand);
      }
      return m.t > 6 || (m.t > 0.6 && p.bliss < 0.25 && !cat.action);
    }

    // ---- being stroked
    const pet = sim.player.petting;
    if (!pet || pet.cat !== cat) {
      setPhase(m, 'after');
      m.asked = false;
      m.askAt = cat.rng.range(1, 4);
      if (m.kneading) cat.stopAction();
      m.kneading = false;
      if (pose.ears !== 'neutral') cat.express({ ears: 'neutral' });
      cat.look(null);
      return false;
    }
    const out = petTouch(cat, sim, pet, dt);
    const side = sideOf(cat, pet.point);
    m.side = side;
    const pp = cat._petPose;
    pp.zone = POSE_ZONES[pet.zone] ? pet.zone : pet.zone === 'neck' ? 'head' : 'back';
    pp.point.x = pet.point.x;
    pp.point.y = pet.point.y;
    pp.point.z = pet.point.z;
    pp.pressure = clamp01(0.35 + 0.45 * p.quality);
    pp.liking = out.liking;
    pose.petted = pp;

    if (out.trap && cat.friendship.level >= 2) {
      // the belly trap: announced by the flop, sprung by the dwell. No XP either way.
      m.released = false;
      cat.setPosture('belly');
      cat.play('kick', { duration: 1.6 });
      wear(cat, 'wired', { tail: 'lash', ears: 'back' });
      cat.look(pet.point);
      sim.bus.emit('cat:bellytrap', { cat, pos: copy(pet.point) });
      setPhase(m, 'trap', cat.rng.range(1, 1.5));
      return false;
    }
    if (out.newStage && out.stage === 4) {
      // three warnings have played: a soft bap with sheathed claws, then it walks off
      m.hand = m.hand || { x: 0, y: 0, z: 0 };
      m.hand.x = pet.point.x;
      m.hand.y = pet.point.y;
      m.hand.z = pet.point.z;
      if (m.kneading) cat.stopAction();
      m.kneading = false;
      if (lying(cat) || cat.posture === 'loaf' || cat.posture === 'curl') cat.setPosture('sphinx');
      cat.play('bat', { target: pet.point, intensity: 0.5, side: side > 0 ? 'L' : 'R' });
      wear(cat, 'twitchy3');
      cat.express({ purr: 0, lean: -side * 0.5 });
      cat.look(pet.point);
      sim.bus.emit('cat:swat', { cat, pos: copy(pet.point) });
      p.leanAwayUntil = now + BAP_SULK;
      p.refuseUntil = now + BAP_SULK;
      p.bliss *= 0.5;
      setPhase(m, 'bap');
      return false;
    }

    // body language: the overstimulation ladder outranks the bliss ladder
    const purr = clamp01((p.bliss - 0.3) / 0.4);
    if (out.stage === 3) {
      wear(cat, 'twitchy3');
      cat.express({ purr: 0, lean: -side * 0.3 });
      cat.look(pet.point); // the head whips round to the hand
      if (lying(cat)) cat.setPosture('sphinx');
    } else if (out.stage === 2) {
      wear(cat, 'twitchy2');
      cat.express({ purr: purr * (Math.floor(now * 3) % 2 ? 0.2 : 0.7), lean: 0 }); // the purr stutters
      cat.look(null);
    } else if (out.stage === 1) {
      wear(cat, 'twitchy1');
      cat.express({ purr, lean: side * 0.2 * p.bliss });
      cat.look(null);
    } else if (p.like < 0) {
      wear(cat, 'enduring');
      cat.express({ purr: purr * 0.5, lean: -side * 0.35 });
      cat.look(pet.point);
    } else {
      wear(cat, out.rung >= 5 ? 'melting' : out.rung >= 1 ? 'leaning' : 'content');
      cat.express({ purr, lean: out.rung >= 1 ? side * (0.25 + 0.35 * p.bliss) : 0 });
      cat.look(null);
    }
    if (out.newStage && out.stage === 2 && cat.rng.chance(0.3 + 0.4 * cat.personality.chatty)) cat.say('mrrp', 0.4);

    // kneading from 0.6, the flop from 0.8
    const calm = out.stage < 2 && p.like > 0;
    if (calm && out.rung >= 4 && !lying(cat)) {
      if (m.kneading) cat.stopAction();
      m.kneading = false;
      cat.setPosture(cat.friendship.level >= 2 && (bellyPrivilege(cat) || cat.rng.chance(0.5)) ? 'belly' : 'side');
    } else if (calm && out.rung === 3 && !m.kneading && !cat.action && (cat.posture === 'stand' || cat.posture === 'sit' || cat.posture === 'sphinx')) {
      m.kneading = true;
      cat.play('knead');
    } else if (m.kneading && (!calm || out.rung < 3)) {
      m.kneading = false;
      if (cat.action === 'knead') cat.stopAction();
    }
    // the melt: a slow blink at the camera, a heart, +3 XP, once a minute
    if (out.rung >= 5 && now - p.meltAt >= 60 && calm) {
      p.meltAt = now;
      if (m.kneading) m.kneading = false;
      if (cat.posture === 'belly') cat.setPosture('side');
      cat.play('slowBlink');
      cat.look(sim.attention.camera);
      cat.emote('heart');
      sim.addFriendship(cat, 3, 'pet');
      sim.bus.emit('cat:melt', { cat, zone: pet.zone });
    }

    if (out.liking > 0) cat.needs.affection = Math.min(1, cat.needs.affection + dt * 0.12 * out.liking);
    if (out.xp > 0) sim.addFriendship(cat, out.xp, 'pet');
    if (now - m.eventAt >= PET_EVENT_GAP) {
      m.eventAt = now;
      sim.bus.emit('cat:pet', { cat, zone: pet.zone, liking: clamp(out.liking, -1, 1), pos: copy(pet.point) });
      if (purr > 0.5 && out.stage < 2 && now - m.purrAt > 3 && cat.say('purr', purr)) m.purrAt = now;
    }
    return false;
  },
  exit(cat) {
    const m = cat.memory.petted;
    cat.pose.petted = null;
    if (cat.action === 'knead' || cat.action === 'kick') cat.stopAction();
    if (cat.posture === 'belly') cat.setPosture('side');
    cat.look(null);
    cat.express({ purr: 0, lean: 0, eyeOpen: 1, pupil: 0.45, arousal: 0.4, tail: 'neutral', ears: 'neutral' });
    m.kneading = false;
  },
};
