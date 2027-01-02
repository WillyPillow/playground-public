// One cat: its state, the commands behaviours use to drive it, and the per-tick update that turns all of that
// into a CatPose for the view. Movement lives in motor.js, decisions in brain.js.

import { ACTIONS, POSTURES, TAIL_MOODS, EAR_MOODS, defaultPose } from '../types.js';
import { clamp, clamp01 } from '../../core/math.js';
import { Motor, MOVABLE_POSTURES } from './motor.js';
import { Brain } from './brain.js';

/** Friendship points needed for each level 0..5 (the one place these live). */
export const FRIENDSHIP_LEVELS = Object.freeze([0, 15, 45, 100, 180, 300]);

/** @returns {{ level: number, progress: number }} */
export function friendshipLevel(points) {
  let level = 0;
  while (level < FRIENDSHIP_LEVELS.length - 1 && points >= FRIENDSHIP_LEVELS[level + 1]) level++;
  if (level >= FRIENDSHIP_LEVELS.length - 1) return { level, progress: 1 };
  const lo = FRIENDSHIP_LEVELS[level];
  return { level, progress: clamp01((points - lo) / (FRIENDSHIP_LEVELS[level + 1] - lo)) };
}

/** Lying postures too big for an enclosed space, and the compact one used there instead. */
const SPRAWL = Object.freeze({ side: 'curl', belly: 'loaf', sphinx: 'loaf' });
const EXPRESS_NUM = ['eyeOpen', 'pupil', 'mouthOpen', 'purr', 'arousal', 'wiggle', 'stalk'];
const VOCAL_GAP = 1.0;
const EMOTE_GAP = 1.5;

export class Cat {
  /**
   * @param {import('../sim.js').Sim} sim
   * @param {import('./roster.js').RosterEntry} entry
   * @param {number} index
   */
  constructor(sim, entry, index = 0) {
    this.sim = sim;
    this.index = index;
    this.genome = entry.genome;
    this.id = entry.genome.id;
    this.name = entry.genome.name;
    /** @type {import('../types.js').Personality & { patient?: number }} */
    this.personality = { playful: 0.5, energy: 0.5, bold: 0.5, cuddly: 0.5, mischief: 0.5, foodie: 0.5, chatty: 0.5, social: 0.5, patient: 0.5, ...entry.personality };
    this.archetype = entry.archetype || 'cat';
    /** [play] how catnip takes this cat: 'mellow' | 'hyper' | 'possessive' | 'immune' (from the roster entry) */
    this.catnipType = entry.catnip || 'mellow';
    this.rng = sim.rng.fork(`cat:${this.id}`);
    /** fixed traits come from here: the seed alone, not today's session stream */
    this.idRng = (sim.idRng || sim.rng).fork(`cat:${this.id}`);
    this.pos = { x: 0, y: 0, z: 0 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.yaw = 0;
    /** @type {import('../types.js').Surface | null} the surface the cat is on (including step-on ones like the cat bed) */
    this.surface = null;
    /** @type {import('../types.js').Posture} */
    this.posture = 'stand';
    /** @type {import('../types.js').CatPose} kept current every tick; the same object for the cat's whole life */
    this.pose = defaultPose();
    this.needs = { energy: 0.75, food: 0.7, fun: 0.5, affection: 0.5 };
    /** @type {'happy'|'playful'|'sleepy'|'hungry'|'grumpy'|'curious'|'scared'|'content'} */
    this.mood = 'content';
    /** A behaviour may set this to force the mood while it runs (it must clear it on exit). */
    this.moodHint = null;
    this.activity = 'looking around';
    this.behaviour = '';
    this.friendship = { points: 0, level: 0, progress: 0 };
    this.asleep = false;
    /** @type {import('../toys/toys.js').Toy | null} */
    this.carrying = null;
    /** Free-form scratch space: behaviours keep their private state in memory[behaviourName]. */
    this.memory = {};
    this.motor = new Motor(this, sim.world, sim.bus);
    this.brain = new Brain(this, sim);
    this._action = { name: null, elapsed: 0, dur: 0, loop: false };
    this._actionPose = { name: 'groom', t: 0, side: 'L', target: null, intensity: 1 };
    this._actionTarget = { x: 0, y: 0, z: 0 };
    this._lookAt = { x: 0, y: 0, z: 0 };
    this._petPose = { zone: 'back', point: { x: 0, y: 0, z: 0 }, pressure: 0.5, liking: 0 };
    this.actionDone = false;
    this._vocalAt = -10;
    this._emoteAt = -10;
    this._wasStalking = false;
    this._prev = { x: 0, y: 0, z: 0 };

    const st = entry.start || { x: (index - 1) * 0.7, z: 0.4, yaw: 0 };
    this.place(st.x, st.z, st.surface ?? null, st.yaw ?? 0);
    if (st.posture && POSTURES.includes(st.posture)) this.posture = st.posture;
    this.pose.posture = this.posture;
  }

  /** Teleports the cat (setup, tests). surface: id | Surface | null. */
  place(x, z, surface = null, yaw = this.yaw) {
    const world = this.sim.world;
    const m = this.motor;
    m.stop();
    m.jump = null;
    m.speed = 0;
    m.standWait = 0;
    m.surface = m._navSurface(surface);
    const p = world.clampToWalkable(x, z, m.surface ? m.surface.id : null);
    this.pos.x = p.x;
    this.pos.z = p.z;
    this.pos.y = m.surface ? m.surface.y : world.floorHeight(p.x, p.z);
    this.yaw = yaw;
    this.surface = m.surface || world.stepSurfaceAt(p.x, p.z);
    this._prev.x = this.pos.x;
    this._prev.y = this.pos.y;
    this._prev.z = this.pos.z;
  }

  // ------------------------------------------------------------------------------------------- motor commands

  /**
   * Walks (and jumps) to a point. target is { x, z } or a Spot; opts.surface names the surface the point is on
   * (id or Surface; default: the spot's own surface, else the floor).
   * @param {{ x: number, z: number }} target
   * opts.fit is the posture the cat will take there ('stand' by default; 'curl' for a nap): a target inside or
   * against another cat's body or goal moves to the nearest free point, facing the original one.
   * @param {{ gait?: 'stalk'|'walk'|'trot'|'run', surface?: string|object|null, arrive?: number, fit?: string }} [opts]
   * @returns {boolean} false when there is no route
   */
  goTo(target, opts) {
    const ok = this.motor.goTo(target, opts);
    if (ok && this.motor.moving) this.stopAction();
    return ok;
  }

  /** Changes the gait of the current goTo. */
  setGait(gait) {
    this.motor.setGait(gait);
  }

  /** Cancels the current goTo (a jump in progress still completes). */
  stop() {
    this.motor.stop();
  }

  get moving() {
    return this.motor.moving || this.motor.jump !== null;
  }

  /** The last goTo finished successfully. */
  get arrived() {
    return this.motor.arrived;
  }

  /** The last goTo gave up (no progress for about 1.5 s). */
  get stuck() {
    return this.motor.stuck;
  }

  get jumping() {
    return this.motor.jump !== null;
  }

  /** Turns on the spot toward a heading (up to about 6 rad/s). Ignored while a goTo is running. */
  face(yaw) {
    this.motor.face(yaw);
  }

  faceToward(point) {
    this.motor.faceToward(point);
  }

  /**
   * In a snug space (the box, the cubby): the heading along its long axis nearest to where the cat faces, the only
   * way a standing body fits in it. Null anywhere else.
   * @returns {number|null}
   */
  snugYaw() {
    const room = this.surface && this.surface.enclosed ? this.surface : null;
    if (!room) return null;
    const along = room.maxX - room.minX > room.maxZ - room.minZ ? Math.PI / 2 : 0;
    return Math.cos(this.yaw - along) >= 0 ? along : along + Math.PI;
  }

  /** Names the target posture. Sitting or lying down stops any goTo. */
  setPosture(posture) {
    if (!POSTURES.includes(posture)) return;
    if (this.motor.jump) return;
    if (!MOVABLE_POSTURES[posture]) this.motor.stop();
    const snug = this.snugYaw();
    if (snug !== null && !MOVABLE_POSTURES[posture]) {
      // the cubby and the box are snug: compact postures only, along the long axis
      if (SPRAWL[posture]) posture = SPRAWL[posture];
      this.motor.face(snug);
    }
    this.posture = posture;
  }

  /**
   * Starts an overlay action from ACTIONS. One-shots finish by themselves; loops run for `duration` seconds
   * (or until stopAction()).
   * @param {import('../types.js').ActionName} action
   * @param {{ side?: 'L'|'R', target?: {x:number,y:number,z:number}, intensity?: number, duration?: number }} [opts]
   * @returns {boolean}
   */
  play(action, { side, target, intensity = 1, duration } = {}) {
    const def = ACTIONS[action];
    if (!def) return false;
    const a = this._action;
    a.name = action;
    a.elapsed = 0;
    a.loop = !!def.loop;
    a.dur = def.loop ? (duration ?? Infinity) : (duration ?? def.dur);
    const p = this._actionPose;
    p.name = action;
    p.t = 0;
    p.side = side || (this.rng.chance(0.5) ? 'L' : 'R');
    p.intensity = clamp01(intensity);
    if (target) {
      this._actionTarget.x = target.x;
      this._actionTarget.y = target.y || 0;
      this._actionTarget.z = target.z;
      p.target = this._actionTarget;
    } else {
      p.target = null;
    }
    this.actionDone = false;
    return true;
  }

  stopAction() {
    if (this._action.name) {
      this._action.name = null;
      this.actionDone = true;
    }
  }

  /** Name of the action in progress, or null. */
  get action() {
    return this._action.name;
  }

  /**
   * Jumps along a ballistic arc to a point on the floor or on `surface` (id or Surface).
   * @returns {boolean} false when it is out of a cat's reach or the cat is already in the air
   */
  jumpTo(point, opts) {
    const ok = this.motor.jumpTo(point, opts);
    if (ok) this.stopAction();
    return ok;
  }

  /** A short flat jump (0.3 - 1.5 m) ending on the point. @returns {boolean} */
  pounceAt(point) {
    const ok = this.motor.pounceAt(point);
    if (ok) this.stopAction();
    return ok;
  }

  /** Sets pose.lookAt (null = look ahead). The point is copied. */
  look(point) {
    if (!point) {
      this.pose.lookAt = null;
      return;
    }
    this._lookAt.x = point.x;
    this._lookAt.y = point.y || 0;
    this._lookAt.z = point.z;
    this.pose.lookAt = this._lookAt;
  }

  /**
   * Sets any of the expressive pose fields; values persist until changed.
   * @param {{ tail?: string, ears?: string, eyeOpen?: number, pupil?: number, mouthOpen?: number, purr?: number, arousal?: number, wiggle?: number, lean?: number, stalk?: number }} e
   */
  express(e) {
    const pose = this.pose;
    if (e.tail !== undefined && TAIL_MOODS.includes(e.tail)) pose.tail = e.tail;
    if (e.ears !== undefined && EAR_MOODS.includes(e.ears)) pose.ears = e.ears;
    for (let i = 0; i < EXPRESS_NUM.length; i++) {
      const k = EXPRESS_NUM[i];
      if (e[k] !== undefined && Number.isFinite(e[k])) pose[k] = clamp01(e[k]);
    }
    if (e.lean !== undefined && Number.isFinite(e.lean)) pose.lean = clamp(e.lean, -1, 1);
  }

  /** Back to a neutral face and tail. */
  relax() {
    this.express({ tail: 'neutral', ears: 'neutral', eyeOpen: 1, pupil: 0.45, mouthOpen: 0, purr: 0, arousal: 0.4, wiggle: 0, lean: 0, stalk: 0 });
  }

  /** Emits cat:vocal, at most about once a second per cat. @returns {boolean} whether it was emitted */
  say(kind, intensity = 0.6) {
    const sim = this.sim;
    if (sim.time - this._vocalAt < VOCAL_GAP) return false;
    if (sim.director && !sim.director.mayVocalise(this, kind)) return false; // [life] room-wide voice discipline
    this._vocalAt = sim.time;
    sim.bus.emit('cat:vocal', { cat: this, kind, intensity: clamp01(intensity), pos: { x: this.pos.x, y: this.pos.y + 0.3, z: this.pos.z } });
    if (kind === 'meow' && !this._action.name && !this.moving && ACTIONS.meow.postures.includes(this.posture)) this.play('meow');
    return true;
  }

  /** Emits cat:emote, rate-limited. @returns {boolean} */
  emote(kind) {
    const sim = this.sim;
    if (sim.time - this._emoteAt < EMOTE_GAP) return false;
    this._emoteAt = sim.time;
    sim.bus.emit('cat:emote', { cat: this, emote: kind, pos: { x: this.pos.x, y: this.pos.y + 0.5, z: this.pos.z } });
    return true;
  }

  /** Ground distance to a point. */
  distTo(point) {
    return Math.hypot(point.x - this.pos.x, point.z - this.pos.z);
  }

  /** Takes a toy in the mouth. */
  pickUp(toy) {
    if (!toy || toy.heldBy || toy.removed) return false;
    if (this.carrying) this.drop();
    toy.heldBy = this;
    toy.resting = false;
    this.carrying = toy;
    return true;
  }

  /** Lets go of the carried toy. */
  drop() {
    const toy = this.carrying;
    if (!toy) return;
    this.carrying = null;
    toy.heldBy = null;
    toy.resting = false;
    toy.vel.x = toy.vel.y = toy.vel.z = 0;
  }

  // ------------------------------------------------------------------------------------------- update

  update(dt) {
    const sim = this.sim;
    const pose = this.pose;
    const motor = this.motor;
    this._prev.x = this.pos.x;
    this._prev.y = this.pos.y;
    this._prev.z = this.pos.z;

    this._updateNeeds(dt);
    this.brain.update(dt);

    // action clock
    const a = this._action;
    if (a.name) {
      a.elapsed += dt;
      if (a.elapsed >= a.dur) {
        a.name = null;
        this.actionDone = true;
      }
    }

    motor.update(dt);
    this.surface = motor.surface || (motor.jump ? null : sim.world.stepSurfaceAt(this.pos.x, this.pos.z));

    if (this.carrying) {
      const t = this.carrying;
      if (t.removed || t.heldBy !== this) this.carrying = null;
      else {
        t.pos.x = this.pos.x + Math.sin(this.yaw) * 0.3;
        t.pos.y = this.pos.y + 0.24;
        t.pos.z = this.pos.z + Math.cos(this.yaw) * 0.3;
        // [play] a toy carried nose-first into a corner stays inside the room
        const room = sim.world.room;
        t.pos.x = clamp(t.pos.x, -room.width / 2 + t.radius, room.width / 2 - t.radius);
        t.pos.z = clamp(t.pos.z, -room.depth / 2 + t.radius, room.depth / 2 - t.radius);
      }
    }

    // velocity and pose
    if (dt > 0) {
      this.vel.x = (this.pos.x - this._prev.x) / dt;
      this.vel.y = (this.pos.y - this._prev.y) / dt;
      this.vel.z = (this.pos.z - this._prev.z) / dt;
    }
    const ground = Math.hypot(this.vel.x, this.vel.z);
    if (!motor.jump) motor.distance += ground * dt;
    pose.posture = this.posture;
    pose.speed = ground < 1e-4 ? 0 : Math.min(ground, 8);
    pose.turnRate = motor.turnRate;
    pose.jump = motor.jump && motor.jump.wait <= 0 ? motor.jumpPose : null;
    if (motor.moving && motor.gait === 'stalk') pose.stalk = 1;
    else if (this._wasStalking) pose.stalk = 0;
    this._wasStalking = motor.moving && motor.gait === 'stalk';
    if (a.name) {
      const ap = this._actionPose;
      ap.t = a.loop ? a.elapsed : clamp01(a.elapsed / a.dur);
      pose.action = ap;
    } else {
      pose.action = null;
    }
    pose.carrying = this.carrying !== null;
    pose.asleep = this.asleep;
    if (this.asleep) pose.eyeOpen = 0;
    this._updateMood();
  }

  _updateNeeds(dt) {
    const n = this.needs;
    const p = this.personality;
    if (this.asleep) {
      n.energy = clamp01(n.energy + dt / (140 * (0.7 + 0.6 * (1 - p.energy))));
      n.food = clamp01(n.food - dt / 1080);
    } else {
      const sp = this.pose.speed;
      const activity = sp > 0.9 ? 2.5 : sp > 0.05 ? 1.0 : MOVABLE_POSTURES[this.posture] ? 0.6 : 0.4;
      n.energy = clamp01(n.energy - (dt * activity * (1.6 - 1.2 * p.energy)) / 300);
      n.food = clamp01(n.food - dt / 540);
    }
    n.fun = clamp01(n.fun - (dt * (0.25 + p.playful)) / 210);
    n.affection = clamp01(n.affection - (dt * (0.5 + p.cuddly)) / 400);
  }

  _updateMood() {
    const n = this.needs;
    if (this.moodHint) this.mood = this.moodHint;
    else if (this.asleep || n.energy < 0.2) this.mood = 'sleepy';
    else if (n.food < 0.2) this.mood = 'hungry';
    else if (this.pose.petted && this.pose.petted.liking > 0) this.mood = 'happy';
    else if (n.affection < 0.12 && n.fun < 0.12) this.mood = 'grumpy';
    else if (n.fun < 0.3) this.mood = 'curious';
    else this.mood = 'content';
  }
}
