// Everything the player plays with: the laser dot, the feather wand, throwables, treats, loose props and catnip.
// Owns their physics (fixed 1/120 s sub-steps) and answers "what could a cat hunt right now?" with lures().

import { clamp01, damp } from '../../core/math.js';
import { FIXED_DT, TOY_PARAMS, makeContact, makePairContact, collideSpheres, stepSphere, rollQuat, stepString } from './physics.js';
import { catCapsule, makeCapsule, pointSegDistSq } from '../cats/shape.js';

export const MAX_THROWABLES = 6;
export const MAX_TREATS = 8;
export const CATNIP_LIFE = 90;
export const MAX_CATNIP = 2;
/** A treat nobody has eaten disappears after this many seconds. */
export const TREAT_LIFE = 180;
const WAND_NODES = 9;
const WAND_SEGMENT = 0.085;
const REST_SPEED = 0.05;
/** Impacts harder than this (m/s) are reported as toy:bounce. */
const BOUNCE_EVENT = 0.7;
/** A cat's body is soft: toys bounce off it with this restitution and lose this share of their sliding speed. */
const CAT_RESTITUTION = 0.15;
const CAT_FRICTION = 0.3;
/** Toys are pushed this far clear of a cat's torso, so the next frame's step of the cat does not land inside them. */
const CAT_SKIN = 0.004;
/** A point of a cat's body faster than this (m/s) between two frames was teleported or changed posture: no velocity. */
const CAT_MAX_SPEED = 4;
/** How fast (m/s of overlap undone) a prop pinned at a shelf's edge is eased out from under a cat lying on it. */
const PROP_EASE = 0.25;

/**
 * @typedef {Object} Toy
 * @property {string} id
 * @property {'ball'|'yarn'|'mouse'|'treat'|'prop'} kind
 * @property {string} [propKind]   mug / cup / pot ... (props only)
 * @property {number} [height]     props only
 * @property {string} [color]      props only
 * @property {{x:number,y:number,z:number}} pos   centre of the collision sphere
 * @property {{x:number,y:number,z:number}} vel
 * @property {number} radius
 * @property {{x:number,y:number,z:number,w:number}} rot   advanced as it rolls
 * @property {boolean} resting
 * @property {string|null} surface  id of the surface it rests on
 * @property {object|'hand'|null} heldBy
 * @property {number} age
 * @property {number} lastMovedAt   sim time
 * @property {number} thrill        0..1, see lures()
 * @property {boolean} fallen       props: it has left the surface it started on
 * @property {object|null} lastTouchedBy  the cat that last pushed it
 *
 * @typedef {Object} Lure
 * @property {'laser'|'feather'|'ball'|'yarn'|'mouse'|'treat'|'prop'} kind
 * @property {{x:number,y:number,z:number}} pos   LIVE reference, do not mutate
 * @property {{x:number,y:number,z:number}} vel   LIVE reference
 * @property {number} speed
 * @property {number} thrill      0..1
 * @property {number} still       seconds it has been motionless
 * @property {number} stopGoAt    sim time it last resumed after a 0.3 - 1.2 s pause
 * @property {object|null} heldBy the cat holding the feather (feather lure only)
 * @property {Toy|null} toy
 * @property {boolean} catchable
 * @property {string|null} surface
 */

const ZERO = Object.freeze({ x: 0, y: 0, z: 0 });

function makeTracker() {
  // stopGoAt: sim time at which the thing last resumed moving after a 0.3 - 1.2 s pause (the stop-and-go of prey)
  return { thrill: 0, still: 0, lvx: 0, lvy: 0, lvz: 0, wasStill: true, stopGoAt: -10 };
}

/** Updates a thrill tracker from the thing's current velocity. Returns the new thrill. */
function trackThrill(t, vx, vy, vz, dt, now = 0) {
  const speed = Math.hypot(vx, vy, vz);
  const jerk = Math.hypot(vx - t.lvx, vy - t.lvy, vz - t.lvz) / Math.max(dt, 1e-4);
  t.lvx = vx;
  t.lvy = vy;
  t.lvz = vz;
  if (speed < 0.08) {
    t.still += dt;
    t.wasStill = t.still > 0.25;
    // holds briefly (a prey that freezes is still interesting), then fades to nothing within a few seconds
    t.thrill = damp(t.thrill, 0, t.still < 0.6 ? 0.25 : 1.1, dt);
  } else {
    let target = clamp01(0.25 + 0.45 * clamp01(speed / 2.5) + 0.4 * clamp01(jerk / 30));
    if (t.wasStill) target = clamp01(target + 0.25); // stop-start
    if (t.still >= 0.3 && t.still <= 1.2) t.stopGoAt = now;
    t.wasStill = false;
    t.still = 0;
    t.thrill = target > t.thrill ? damp(t.thrill, target, 9, dt) : damp(t.thrill, target, 0.6, dt);
  }
  if (t.thrill < 0.002) t.thrill = 0;
  return t.thrill;
}

export class ToyBox {
  /** @param {{ world: import('../world/world.js').World, bus: import('../../core/events.js').Emitter, time: number }} sim */
  constructor(sim) {
    this.sim = sim;
    this.world = sim.world;
    this.laser = { on: false, pos: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, speed: 0 };
    this._laserPrev = { x: 0, y: 0, z: 0 };
    this._laserVel = { x: 0, y: 0, z: 0 };
    this._laserTrack = makeTracker();
    this._laserFresh = true;
    const nodes = [];
    for (let i = 0; i < WAND_NODES; i++) nodes.push({ pos: { x: 0, y: 1 - i * WAND_SEGMENT, z: 0 }, prev: { x: 0, y: 1 - i * WAND_SEGMENT, z: 0 } });
    this.wand = {
      active: false,
      handle: { x: 0, y: 1, z: 0 },
      nodes,
      feather: { pos: nodes[WAND_NODES - 1].pos, vel: { x: 0, y: 0, z: 0 } },
      /** the cat holding the feather in its mouth (the string's end is pinned there), or null */
      heldBy: null,
      /** handle-to-feather distance over the string's rest length; above 1 the string is taut */
      stretch: 0,
      restLength: WAND_SEGMENT * (WAND_NODES - 1),
    };
    this._wandTrack = makeTracker();
    this._swishAt = -10;
    /** @type {Toy[]} */
    this.items = [];
    /** @type {Array<{ id: string, pos: {x:number,y:number,z:number}, strength: number, age: number }>} */
    this.catnip = [];
    this._acc = 0;
    this._nextId = 1;
    this._contact = makeContact();
    this._stepNo = 0;
    this._pair = makePairContact();
    /** per cat: its torso capsule where it will be at the end of this frame, and the velocity of its two ends */
    this._bodies = [];
    this._q = { x: 0, z: 0, s: 0, t: 0 };
    this._lures = [];
    this._lurePool = [];
    this._n = 0;
    for (const def of this.world.props || []) {
      const s = this.world.surfaceById(def.surface);
      const y = (s ? s.y : 0) + def.radius;
      const toy = this.spawn('prop', { x: def.x, y, z: def.z }, ZERO, { id: def.id, propKind: def.kind, radius: def.radius, height: def.height, color: def.color });
      toy.resting = true;
      toy.surface = def.surface;
      toy.home = def.surface;
    }
  }

  /**
   * Adds a toy to the world.
   * @param {'ball'|'yarn'|'mouse'|'treat'|'prop'} kind
   * @param {{x:number,y:number,z:number}} pos
   * @param {{x:number,y:number,z:number}} [vel]
   * @param {object} [extra]  extra fields copied onto the toy (id, propKind, radius, height, color ...)
   * @returns {Toy}
   */
  spawn(kind, pos, vel = ZERO, extra = {}) {
    const p = TOY_PARAMS[kind] || TOY_PARAMS.prop;
    if (kind === 'treat') this._limit((t) => t.kind === 'treat', MAX_TREATS);
    else if (kind !== 'prop') this._limit((t) => t.kind !== 'treat' && t.kind !== 'prop', MAX_THROWABLES);
    /** @type {Toy} */
    const toy = {
      id: `${kind}${this._nextId++}`,
      kind,
      pos: { x: pos.x, y: pos.y, z: pos.z },
      vel: { x: vel.x || 0, y: vel.y || 0, z: vel.z || 0 },
      radius: p.radius,
      rot: { x: 0, y: 0, z: 0, w: 1 },
      resting: false,
      surface: null,
      heldBy: null,
      age: 0,
      lastMovedAt: this.sim.time,
      thrill: 0,
      fallen: false,
      lastTouchedBy: null,
      home: null,
      _track: makeTracker(),
      // every field any toy may get, declared up front so all toys share one shape
      propKind: undefined,
      height: undefined,
      color: undefined,
      landed: false,
      poked: false,
      forCat: null,
      removed: false,
      restAt: undefined,
      pokeClaim: null,
      announced: false,
      _startled: false,
      _jingleAt: -10,
      _bounceAt: -10,
      // contact bookkeeping (toy against toy and cat): start of the step, support, ground
      _x0: pos.x,
      _y0: pos.y,
      _z0: pos.z,
      _supp: null,
      _on: null,
      _grounded: false,
      _slid: -1,
      _press: false,
      _pressWas: false,
      _tipped: false,
      ...extra,
    };
    this.items.push(toy);
    return toy;
  }

  /** Removes the oldest (preferably resting, never held) item matching `match` while there are `max` or more. */
  _limit(match, max) {
    for (;;) {
      let count = 0;
      let victim = null;
      for (const t of this.items) {
        if (!match(t)) continue;
        count++;
        if (t.heldBy) continue;
        if (!victim || (t.resting && !victim.resting) || (t.resting === victim.resting && t.age > victim.age)) victim = t;
      }
      if (count < max || !victim) return;
      this.remove(victim);
    }
  }

  /** @param {Toy} toy */
  remove(toy) {
    const i = this.items.indexOf(toy);
    if (i >= 0) this.items.splice(i, 1);
    if (toy.heldBy && typeof toy.heldBy === 'object' && toy.heldBy.carrying === toy) toy.heldBy.carrying = null;
    toy.heldBy = null;
    toy.removed = true;
  }

  /** Gives a toy a velocity and wakes it (a cat's bat, a nudge). @param {Toy} toy @param {object|null} [by] the cat responsible */
  /**
   * Slides a resting toy or prop along its surface by (dx, dz) without giving it speed (a paw tap), keeping it on
   * its surface and pushing aside whatever rests where it lands.
   */
  slide(toy, dx, dz, by = null) {
    toy.pos.x += dx;
    toy.pos.z += dz;
    this._keepOnSurface(toy);
    const items = this.items;
    const was = toy._slid;
    toy._slid = this._stepNo;
    for (let i = 0; i < items.length; i++) {
      const o = items[i];
      if (o === toy || o.heldBy || o.removed || !o.resting) continue;
      this._separateResting(toy, o);
      // the other one is pinned at an edge: this one gives way instead
      const ow = o._slid;
      toy._slid = was;
      o._slid = this._stepNo;
      this._separateResting(toy, o);
      o._slid = ow;
      toy._slid = this._stepNo;
    }
    toy._slid = was;
    toy.lastMovedAt = this.sim.time;
    if (by) toy.lastTouchedBy = by;
  }

  kick(toy, vx, vy, vz, by = null) {
    toy.vel.x = vx;
    toy.vel.y = vy;
    toy.vel.z = vz;
    toy.resting = false;
    toy.lastMovedAt = this.sim.time;
    if (by) toy.lastTouchedBy = by;
  }

  /** Scatters catnip at a point. */
  addCatnip(pos) {
    const c = { id: `catnip${this._nextId++}`, pos: { x: pos.x, y: pos.y || 0, z: pos.z }, strength: 1, age: 0 };
    this.catnip.push(c);
    if (this.catnip.length > MAX_CATNIP) this.catnip.shift(); // at most two piles
    return c;
  }

  /** Moves the laser dot (null switches it off). The dot's speed is measured in update(). */
  setLaser(point, normal = null) {
    const l = this.laser;
    if (!point) {
      l.on = false;
      l.speed = 0;
      return;
    }
    if (!l.on) this._laserFresh = true;
    l.on = true;
    l.pos.x = point.x;
    l.pos.y = point.y;
    l.pos.z = point.z;
    if (normal) {
      l.normal.x = normal.x;
      l.normal.y = normal.y;
      l.normal.z = normal.z;
    }
  }

  /** Moves the wand's rod tip (null puts the wand away). */
  setWand(point) {
    const w = this.wand;
    if (!point) {
      w.active = false;
      w.heldBy = null;
      return;
    }
    const r = this.world.room;
    const x = Math.min(Math.max(point.x, -r.width / 2 + 0.03), r.width / 2 - 0.03);
    const y = Math.min(Math.max(point.y, 0.05), r.height - 0.03);
    const z = Math.min(Math.max(point.z, -r.depth / 2 + 0.03), r.depth / 2 - 0.03);
    if (!w.active) {
      w.active = true;
      for (let i = 0; i < w.nodes.length; i++) {
        const nd = w.nodes[i];
        nd.pos.x = nd.prev.x = x;
        nd.pos.z = nd.prev.z = z;
        nd.pos.y = nd.prev.y = Math.max(0.03, y - i * WAND_SEGMENT);
      }
      w.feather.vel.x = w.feather.vel.y = w.feather.vel.z = 0;
    }
    w.handle.x = x;
    w.handle.y = y;
    w.handle.z = z;
  }

  /** Advances all toy physics by dt seconds (in fixed sub-steps). */
  update(dt) {
    const sim = this.sim;
    // laser: smoothed speed of the dot
    const l = this.laser;
    if (l.on && dt > 0) {
      if (this._laserFresh) {
        this._laserFresh = false;
        this._laserVel.x = this._laserVel.y = this._laserVel.z = 0;
      } else {
        this._laserVel.x = (l.pos.x - this._laserPrev.x) / dt;
        this._laserVel.y = (l.pos.y - this._laserPrev.y) / dt;
        this._laserVel.z = (l.pos.z - this._laserPrev.z) / dt;
      }
      const raw = Math.min(40, Math.hypot(this._laserVel.x, this._laserVel.y, this._laserVel.z));
      l.speed = damp(l.speed, raw, 14, dt);
      trackThrill(this._laserTrack, this._laserVel.x, this._laserVel.y, this._laserVel.z, dt, sim.time);
      this._laserPrev.x = l.pos.x;
      this._laserPrev.y = l.pos.y;
      this._laserPrev.z = l.pos.z;
    } else {
      this._laserTrack.thrill = 0;
      this._laserTrack.still = 0;
    }

    this._prepBodies(dt);
    this._acc += dt;
    let steps = 0;
    while (this._acc >= FIXED_DT - 1e-9 && steps < 12) {
      this._acc -= FIXED_DT;
      steps++;
      this._step(FIXED_DT);
    }
    if (steps === 12) this._acc = 0;

    for (let i = this.catnip.length - 1; i >= 0; i--) {
      const c = this.catnip[i];
      c.age += dt;
      c.strength = clamp01(1 - c.age / CATNIP_LIFE);
      if (c.strength <= 0) this.catnip.splice(i, 1);
    }

    const w = this.wand;
    if (w.active && dt > 0) {
      const fv = w.feather.vel;
      const sp = Math.hypot(fv.x, fv.y, fv.z);
      trackThrill(this._wandTrack, fv.x, fv.y, fv.z, dt, sim.time);
      if (sp > 4 && sim.time - this._swishAt > 0.45) {
        this._swishAt = sim.time;
        sim.bus.emit('wand:swish', { pos: { x: w.feather.pos.x, y: w.feather.pos.y, z: w.feather.pos.z }, speed: sp });
      }
    } else {
      this._wandTrack.thrill = 0;
    }
    for (let i = this.items.length - 1; i >= 0; i--) {
      const t = this.items[i];
      t.age += dt;
      t.thrill = t.heldBy ? 0 : trackThrill(t._track, t.vel.x, t.vel.y, t.vel.z, dt, sim.time);
      if (t.kind === 'treat' && t.age > TREAT_LIFE && !t.heldBy) this.remove(t); // nobody could get at it
    }
  }

  _step(h) {
    const sim = this.sim;
    const world = this.world;
    const c = this._contact;
    const w = this.wand;
    if (w.active) {
      const f = w.feather;
      const px = f.pos.x;
      const py = f.pos.y;
      const pz = f.pos.z;
      stepString(world, w.handle, w.nodes, WAND_SEGMENT, h);
      const holder = w.heldBy;
      if (holder) {
        // a cat has the feather: pin the string's end to its mouth
        const last = w.nodes[w.nodes.length - 1];
        last.pos.x = last.prev.x = holder.pos.x + Math.sin(holder.yaw) * 0.3;
        last.pos.y = last.prev.y = holder.pos.y + 0.2;
        last.pos.z = last.prev.z = holder.pos.z + Math.cos(holder.yaw) * 0.3;
      }
      w.stretch = Math.hypot(f.pos.x - w.handle.x, f.pos.y - w.handle.y, f.pos.z - w.handle.z) / w.restLength;
      f.vel.x = (f.pos.x - px) / h;
      f.vel.y = (f.pos.y - py) / h;
      f.vel.z = (f.pos.z - pz) / h;
    }
    const items = this.items;
    this._stepNo++;
    for (let i = 0; i < items.length; i++) {
      const t = items[i];
      if (t.heldBy) {
        t.resting = false;
        t._on = null;
        continue;
      }
      if (t.resting) {
        // resting on another toy that has moved on: fall
        const on = t._on;
        if (!on || (!on.removed && !on.heldBy && on.resting)) continue;
        this._wake(t);
      }
      t._x0 = t.pos.x;
      t._y0 = t.pos.y;
      t._z0 = t.pos.z;
      t._supp = null;
      const p = TOY_PARAMS[t.kind] || TOY_PARAMS.prop;
      stepSphere(world, t, p, h, c);
      t._grounded = c.grounded;
      rollQuat(t.rot, t.vel.x, t.vel.z, t.radius, h);
      const speed = Math.hypot(t.vel.x, t.vel.y, t.vel.z);
      if (speed > REST_SPEED) t.lastMovedAt = sim.time;
      if (c.speed > BOUNCE_EVENT) this._bounce(t, c.speed, c.on, null);
      if (t.kind === 'ball' && sim.time - t._jingleAt > 0.18 && (c.speed > 0.5 || (c.grounded && speed > 1.2))) {
        t._jingleAt = sim.time;
        sim.bus.emit('toy:jingle', { toy: t, pos: { x: t.pos.x, y: t.pos.y, z: t.pos.z }, intensity: clamp01(Math.max(c.speed / 5, speed / 6)) });
      }
      if (t.kind === 'prop') {
        if (!t.fallen && t.home && !c.grounded && t.pos.y < world.surfaceById(t.home).y + t.radius - 0.03) {
          t.fallen = true;
          t.surface = null;
          sim.bus.emit('prop:fall', { prop: t, cat: t.lastTouchedBy, pos: { x: t.pos.x, y: t.pos.y, z: t.pos.z } });
        }
        if (t.fallen && !t.landed && c.grounded && t.pos.y < t.radius + 0.02) {
          t.landed = true;
          sim.bus.emit('prop:land', { prop: t, pos: { x: t.pos.x, y: t.pos.y, z: t.pos.z }, speed: Math.max(c.speed, 0.1) });
        }
      }
    }
    if (this._bodies.length) this._catContacts(h);
    if (items.length > 1) this._toyContacts();
    const room = world.room;
    const hw = room.width / 2;
    const hd = room.depth / 2;
    for (let i = 0; i < items.length; i++) {
      const t = items[i];
      if (t.heldBy || t.resting) continue;
      // whatever pushed it, the room still wins
      const r = t.radius;
      const p = t.pos;
      if (p.x < -hw + r) p.x = -hw + r;
      else if (p.x > hw - r) p.x = hw - r;
      if (p.z < -hd + r) p.z = -hd + r;
      else if (p.z > hd - r) p.z = hd - r;
      if (p.y < r) p.y = r;
      if (!t._grounded && !t._supp) continue;
      const v = t.vel;
      if (v.x * v.x + v.y * v.y + v.z * v.z >= REST_SPEED * REST_SPEED) continue;
      if (this._pressed(t)) continue; // squeezed into another toy (a cat pushed it there): not settled yet
      v.x = v.y = v.z = 0;
      t.resting = true;
      t._tipped = false;
      t.restAt = sim.time;
      // held up by another toy (a pile of treats): it rests on that one, and falls when that one moves
      t._on = t._grounded ? null : t._supp;
      t._grounded = !t._on;
      if (t._on) t.surface = t._on.surface;
      else {
        const s = world.surfaceAt(t.pos.x, t.pos.z, t.pos.y - t.radius, 0.05);
        t.surface = s ? s.id : null;
      }
    }
  }

  /** Does a loose toy overlap any other loose toy by more than a few millimetres? */
  _pressed(t) {
    const items = this.items;
    for (let i = 0; i < items.length; i++) {
      const u = items[i];
      if (u === t || u.heldBy) continue;
      const R = t.radius + u.radius - 0.003;
      const dx = u.pos.x - t.pos.x;
      const dy = u.pos.y - t.pos.y;
      const dz = u.pos.z - t.pos.z;
      if (dx * dx + dy * dy + dz * dz < R * R) return true;
    }
    return false;
  }

  _wake(t) {
    t.resting = false;
    t._on = null;
    t._supp = null;
    t._x0 = t.pos.x;
    t._y0 = t.pos.y;
    t._z0 = t.pos.z;
    t.lastMovedAt = this.sim.time;
  }

  _bounce(t, speed, on, cat) {
    const sim = this.sim;
    if (sim.time - t._bounceAt <= 0.05) return;
    t._bounceAt = sim.time;
    const e = { toy: t, pos: { x: t.pos.x, y: t.pos.y, z: t.pos.z }, speed, on };
    if (cat) e.cat = cat;
    sim.bus.emit('toy:bounce', e);
  }

  /** Loose toys against each other: swept sphere contacts, mass-weighted, resting toys woken by a real knock. */
  _toyContacts() {
    const items = this.items;
    const pc = this._pair;
    for (let i = 0; i < items.length; i++) {
      const t = items[i];
      t._pressWas = t._press;
      t._press = false;
    }
    for (let i = 0; i < items.length; i++) {
      const a = items[i];
      // only pairs with something that moved this step: a moving toy, or one a cat slid along
      if (a.heldBy || (a.resting && a._slid !== this._stepNo && !a._pressWas)) continue;
      const pa = TOY_PARAMS[a.kind] || TOY_PARAMS.prop;
      for (let j = 0; j < items.length; j++) {
        const b = items[j];
        if (j === i || b.heldBy) continue;
        if (j < i && (!b.resting || b._slid === this._stepNo || b._pressWas)) continue; // that pair was seen from b's side
        if (a.resting && b.resting) {
          // two things at rest only meet when a cat has slid one of them along a shelf, or one was moved (or is
          // still pressed into another) by the last step's separation: looked at again until everything is clear
          if (a._slid === this._stepNo || b._slid === this._stepNo || a._pressWas || b._pressWas) this._separateResting(a, b);
          continue;
        }
        // quick reject: too far apart at both ends of the step
        const R = a.radius + b.radius + 0.2;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        if (dx * dx + dz * dz > R * R) {
          const sx = b._x0 - a._x0;
          const sz = b._z0 - a._z0;
          if (sx * sx + sz * sz > R * R && dx * sx + dz * sz > 0) continue;
        }
        const pb = TOY_PARAMS[b.kind] || TOY_PARAMS.prop;
        const speed = collideSpheres(a, pa, a.resting, b, pb, b.resting, pc);
        if (!pc.touch) continue;
        if (pc.wokeA) this._wake(a);
        if (pc.wokeB) this._wake(b);
        if (pc.ny > 0.7) b._supp = a;
        else if (pc.ny < -0.7) a._supp = b;
        if (speed > BOUNCE_EVENT) {
          const sa = a.vel.x * a.vel.x + a.vel.y * a.vel.y + a.vel.z * a.vel.z;
          const sb = b.vel.x * b.vel.x + b.vel.y * b.vel.y + b.vel.z * b.vel.z;
          this._bounce(sa >= sb ? a : b, speed, 'toy', null);
        }
      }
    }
  }

  /**
   * Two resting things pressed together by a cat's body: moved apart sideways, each kept on its surface. The one a
   * cat did not push gives way; one held at an edge slides along it, and the other takes the rest. Returns true when
   * they are clear; a pair still pressed together is looked at again in every step until it is (see _toyContacts).
   */
  _separateResting(a, b) {
    const R = a.radius + b.radius;
    const sa = a._slid === this._stepNo;
    const sb = b._slid === this._stepNo;
    let ka = sb && !sa ? 0 : sa && !sb ? 2 : 1; // the one that was not pushed by the cat gives way
    for (let it = 0; it < 6; it++) {
      let dx = b.pos.x - a.pos.x;
      let dz = b.pos.z - a.pos.z;
      const dy = b.pos.y - a.pos.y;
      if (dx * dx + dy * dy + dz * dz >= R * R - 1e-7) {
        if (it > 0) a._press = b._press = true; // moved: whatever it now touches is looked at in the next step
        return true;
      }
      const hr = Math.sqrt(Math.max(0, R * R - dy * dy)) + 0.0005; // the horizontal gap they need at these heights
      let d = Math.hypot(dx, dz);
      if (d < 1e-6) {
        // dead centre: apart along a fixed axis, decided by the ids so it is the same every time
        dx = a.id < b.id ? 1 : -1;
        dz = 0;
        d = 1;
      }
      const nx = dx / d;
      const nz = dz / d;
      const gap = hr - Math.hypot(b.pos.x - a.pos.x, b.pos.z - a.pos.z);
      const ax = a.pos.x;
      const az = a.pos.z;
      const bx = b.pos.x;
      const bz = b.pos.z;
      const ma = (gap * (2 - ka)) / 2;
      const mb = (gap * ka) / 2;
      a.pos.x -= nx * ma;
      a.pos.z -= nz * ma;
      b.pos.x += nx * mb;
      b.pos.z += nz * mb;
      this._keepOnSurface(a);
      this._keepOnSurface(b);
      const lostA = ma > 1e-6 && Math.hypot(a.pos.x - ax, a.pos.z - az) < ma * 0.5;
      const lostB = mb > 1e-6 && Math.hypot(b.pos.x - bx, b.pos.z - bz) < mb * 0.5;
      if (lostA && lostB) {
        // both held: each slides along its edge (the axis it was not stopped on), away from the other
        this._slideAlong(a, -nx, -nz, ax, az, ma);
        this._slideAlong(b, nx, nz, bx, bz, mb);
      } else if (lostB) {
        // b is held at an edge: it slides along that edge, and a takes the rest of the way
        this._slideAlong(b, nx, nz, bx, bz, mb);
        ka = 0;
      } else if (lostA) {
        this._slideAlong(a, -nx, -nz, ax, az, ma);
        ka = 2;
      }
    }
    const dx = b.pos.x - a.pos.x;
    const dz = b.pos.z - a.pos.z;
    const dy = b.pos.y - a.pos.y;
    const clear = dx * dx + dy * dy + dz * dz >= R * R - 1e-4; // within about a millimetre
    if (!clear) a._press = b._press = true;
    return clear;
  }

  /**
   * A toy a cat's body has just pushed: whatever loose toy it is now pressed into side by side is pushed on in turn,
   * the whole way, since a body is not stopped by a yarn ball. Without this a resting toy behind it (the remote on
   * the floor) holds still and the next contact puts the pushed toy straight back inside the cat. A toy sitting on
   * top of the pushed one, or under it, is left to the support rules; a prop on its shelf is only slid along it.
   */
  _pushOn(t) {
    const items = this.items;
    for (let j = 0; j < items.length; j++) {
      const u = items[j];
      if (u === t || u.heldBy || u.removed) continue;
      const R = t.radius + u.radius;
      const dx = u.pos.x - t.pos.x;
      const dy = u.pos.y - t.pos.y;
      const dz = u.pos.z - t.pos.z;
      if (dx * dx + dy * dy + dz * dz >= R * R || Math.abs(dy) > 0.7 * R) continue;
      const d = Math.hypot(dx, dz);
      if (d < 1e-6) continue;
      const m = Math.sqrt(R * R - dy * dy) + 0.001 - d; // the horizontal gap these heights need
      if (m <= 0) continue;
      const nx = dx / d;
      const nz = dz / d;
      if (u.kind === 'prop' && !u.fallen && u.home && !u._tipped) {
        u.pos.x += nx * m;
        u.pos.z += nz * m;
        this._keepOnSurface(u);
        u._slid = this._stepNo;
        continue;
      }
      if (u.resting) {
        const on = u._on;
        this._wake(u);
        u._grounded = !on;
      }
      u.pos.x += nx * m;
      u.pos.z += nz * m;
    }
  }

  /** A prop the surface's edge stopped while moving by m along (nx, nz) from (x0, z0): it goes along the edge instead. */
  _slideAlong(t, nx, nz, x0, z0, m) {
    if (t.kind !== 'prop' || t.fallen || !t.home) return;
    const surf = this.world.surfaceById(t.home);
    if (!surf) return;
    const r = t.radius;
    const heldX = t.pos.x <= surf.minX + r + 1e-6 || t.pos.x >= surf.maxX - r - 1e-6;
    const heldZ = t.pos.z <= surf.minZ + r + 1e-6 || t.pos.z >= surf.maxZ - r - 1e-6;
    if (heldX === heldZ) return; // free (nothing to do) or in a corner (the other one has to move)
    // along the edge, to the side the push leans to (straight on: a side fixed by the edge so it is deterministic)
    let tx = heldX ? 0 : nx >= 0 ? 1 : -1;
    let tz = heldX ? (nz >= 0 ? 1 : -1) : 0;
    const lean = Math.abs(heldX ? nz : nx);
    const step = Math.min(0.08, m / Math.max(lean, 0.35));
    t.pos.x = (heldX ? t.pos.x : x0) + tx * step;
    t.pos.z = (heldX ? z0 : t.pos.z) + tz * step;
    this._keepOnSurface(t);
  }

  _keepOnSurface(t) {
    if (t.kind !== 'prop' || t.fallen || !t.home || t._tipped) return;
    const surf = this.world.surfaceById(t.home);
    if (!surf) return;
    const r = t.radius;
    t.pos.x = Math.min(Math.max(t.pos.x, surf.minX + r), surf.maxX - r);
    t.pos.z = Math.min(Math.max(t.pos.z, surf.minZ + r), surf.maxZ - r);
  }

  /**
   * Reads every cat's torso capsule once a frame. The cats move after the toys within a frame, so the capsule is
   * carried forward by the cat's own motion since the last frame: toys are pushed to where the body is going.
   */
  _prepBodies(dt) {
    const cats = this.sim.cats;
    const bodies = this._bodies;
    if (!cats) {
      bodies.length = 0;
      return;
    }
    while (bodies.length < cats.length) {
      bodies.push({ cat: null, cap: makeCapsule(), cx: 0, cz: 0, reach: 0, ax: 0, az: 0, bx: 0, bz: 0, vax: 0, vaz: 0, vbx: 0, vbz: 0, posture: '', valid: false, active: false });
    }
    bodies.length = cats.length;
    for (let i = 0; i < cats.length; i++) {
      const cat = cats[i];
      const b = bodies[i];
      if (b.cat !== cat) {
        b.cat = cat;
        b.valid = false;
      }
      const air = !!cat.jumping;
      const cap = catCapsule(cat, b.cap, 'torso');
      const posture = cat.posture || (cat.pose && cat.pose.posture) || 'stand';
      b.vax = b.vaz = b.vbx = b.vbz = 0;
      if (b.valid && !air && b.posture === posture && dt > 0) {
        const vax = (cap.ax - b.ax) / dt;
        const vaz = (cap.az - b.az) / dt;
        const vbx = (cap.bx - b.bx) / dt;
        const vbz = (cap.bz - b.bz) / dt;
        const m = CAT_MAX_SPEED * CAT_MAX_SPEED;
        if (vax * vax + vaz * vaz < m && vbx * vbx + vbz * vbz < m) {
          b.vax = vax;
          b.vaz = vaz;
          b.vbx = vbx;
          b.vbz = vbz;
        }
      }
      b.ax = cap.ax;
      b.az = cap.az;
      b.bx = cap.bx;
      b.bz = cap.bz;
      b.posture = posture;
      b.valid = !air;
      b.active = !air;
      // where it will be once the cats have moved this frame
      cap.ax += b.vax * dt;
      cap.az += b.vaz * dt;
      cap.bx += b.vbx * dt;
      cap.bz += b.vbz * dt;
      // a bounding circle, for a quick miss
      b.cx = (cap.ax + cap.bx) / 2;
      b.cz = (cap.az + cap.bz) / 2;
      b.reach = Math.hypot(cap.bx - cap.ax, cap.bz - cap.az) / 2 + cap.r;
    }
  }

  /**
   * Loose toys against the cats' torsos (kinematic, soft): pushed clear, bounced off softly, and nudged along
   * by a walking cat. Held toys and cats in the air are skipped. A prop still on its own surface is only slid
   * aside by a body, never knocked off: that takes a paw (kick()).
   */
  _catContacts(h) {
    const items = this.items;
    const bodies = this._bodies;
    const q = this._q;
    const world = this.world;
    for (let i = 0; i < items.length; i++) {
      const t = items[i];
      if (t.heldBy) continue;
      const r = t.radius;
      for (let k = 0; k < bodies.length; k++) {
        const b = bodies[k];
        if (!b.active) continue;
        const cap = b.cap;
        if (t.pos.y + r < cap.y0 + 0.005 || t.pos.y - r > cap.y1) continue;
        const ox = t.pos.x - b.cx;
        const oz = t.pos.z - b.cz;
        const reach = b.reach + r;
        if (ox * ox + oz * oz > reach * reach) continue;
        const R = cap.r + r;
        const d2 = pointSegDistSq(t.pos.x, t.pos.z, cap.ax, cap.az, cap.bx, cap.bz, q);
        if (d2 >= R * R) continue;
        const d = Math.sqrt(d2);
        let nx;
        let nz;
        if (d > 1e-6) {
          nx = (t.pos.x - q.x) / d;
          nz = (t.pos.z - q.z) / d;
        } else {
          // dead centre: out ahead of the cat
          nx = Math.sin(b.cat.yaw);
          nz = Math.cos(b.cat.yaw);
        }
        const push = R + CAT_SKIN - d;
        // velocity of the body where it touches
        const s = q.s;
        const cvx = b.vax + (b.vbx - b.vax) * s;
        const cvz = b.vaz + (b.vbz - b.vaz) * s;
        if (t.kind === 'prop' && !t.fallen && t.home && !t._tipped && (t.resting || Math.hypot(t.vel.x, t.vel.z) < 0.3)) {
          // slid aside along its surface, kept on it by its radius; no speed of its own, so it cannot roll off
          const px = t.pos.x;
          const pz = t.pos.z;
          t.pos.x += nx * push;
          t.pos.z += nz * push;
          this._keepOnSurface(t);
          t._slid = this._stepNo;
          // pinned against the edge: it goes along the edge, ahead of the cat, instead of into it
          const cs = Math.hypot(cvx, cvz);
          const lost = push - Math.hypot(t.pos.x - px, t.pos.z - pz);
          if (lost > 0.002 && cs > 0.05) {
            t.pos.x += (cvx / cs) * lost;
            t.pos.z += (cvz / cs) * lost;
            this._keepOnSurface(t);
          } else if (lost > 0.002) {
            // a cat lying down on it at the edge: it is eased out along the edge, from under the side it leans to
            const ex = t.pos.x;
            const ez = t.pos.z;
            this._slideAlong(t, nx, nz, ex, ez, Math.min(lost, PROP_EASE * h));
            if (t.pos.x === ex && t.pos.z === ez && lost > 0.02) {
              // wedged in a corner under the body, nowhere along the edge to go: over the edge it goes
              const on = t._on;
              if (t.resting) this._wake(t);
              t._grounded = !on;
              t.vel.x = nx * 0.7;
              t.vel.z = nz * 0.7;
              t._tipped = true; // a loose thing now, until it settles again
              t.lastTouchedBy = b.cat;
              continue;
            }
          }
          if (!t.resting) {
            t.vel.x = 0;
            t.vel.z = 0;
          }
          continue;
        }
        t.pos.x += nx * push;
        t.pos.z += nz * push;
        const v = t.vel;
        const vn = (v.x - cvx) * nx + (v.z - cvz) * nz;
        if (vn < 0) {
          const impact = -vn;
          const j = (1 + (impact > 0.35 ? CAT_RESTITUTION : 0)) * impact;
          v.x += nx * j;
          v.z += nz * j;
          // the fur grips a little of the sliding speed
          const tx = v.x - cvx - ((v.x - cvx) * nx + (v.z - cvz) * nz) * nx;
          const tz = v.z - cvz - ((v.x - cvx) * nx + (v.z - cvz) * nz) * nz;
          v.x -= tx * CAT_FRICTION * Math.min(1, impact);
          v.z -= tz * CAT_FRICTION * Math.min(1, impact);
          if (impact > BOUNCE_EVENT) this._bounce(t, impact, 'soft', b.cat);
          if (b.cat && (cvx * cvx + cvz * cvz) > 0.01) t.lastTouchedBy = b.cat;
        }
        if (t.resting) {
          const on = t._on;
          this._wake(t);
          t._grounded = !on;
        }
        this._pushOn(t);
      }
    }
  }

  /**
   * Everything a cat might hunt right now. The returned array and its Lure objects are REUSED on the next call
   * (and pos / vel are live references): read them, do not keep them.
   * @returns {Lure[]}
   */
  lures() {
    const out = this._lures;
    this._n = 0;
    const world = this.world;
    if (this.laser.on) {
      const l = this._take();
      l.kind = 'laser';
      l.pos = this.laser.pos;
      l.vel = this._laserVel;
      l.speed = this.laser.speed;
      l.thrill = this._laserTrack.thrill;
      l.still = this._laserTrack.still;
      l.stopGoAt = this._laserTrack.stopGoAt;
      l.heldBy = null;
      l.toy = null;
      l.catchable = false;
      const s = world.surfaceAt(l.pos.x, l.pos.z, l.pos.y, 0.06);
      l.surface = s ? s.id : null;
    }
    if (this.wand.active) {
      const f = this.wand.feather;
      const l = this._take();
      l.kind = 'feather';
      l.pos = f.pos;
      l.vel = f.vel;
      l.speed = Math.hypot(f.vel.x, f.vel.y, f.vel.z);
      l.thrill = this._wandTrack.thrill;
      l.still = this._wandTrack.still;
      l.stopGoAt = this._wandTrack.stopGoAt;
      l.heldBy = this.wand.heldBy;
      l.toy = null;
      const ground = world.groundHeight(f.pos.x, f.pos.z, f.pos.y + 0.05);
      l.catchable = f.pos.y - ground < 0.75;
      const s = world.surfaceAt(f.pos.x, f.pos.z, ground, 0.03);
      l.surface = s ? s.id : null;
    }
    for (let i = 0; i < this.items.length; i++) {
      const t = this.items[i];
      if (t.heldBy) continue;
      const l = this._take();
      l.kind = t.kind;
      l.pos = t.pos;
      l.vel = t.vel;
      l.speed = Math.hypot(t.vel.x, t.vel.y, t.vel.z);
      l.thrill = t.thrill;
      l.still = t._track.still;
      l.stopGoAt = t._track.stopGoAt;
      l.heldBy = null;
      l.toy = t;
      l.catchable = true;
      l.surface = t.resting ? t.surface : null;
    }
    out.length = this._n;
    return out;
  }

  _take() {
    let l = this._lurePool[this._n];
    if (!l) this._lurePool[this._n] = l = { kind: 'ball', pos: ZERO, vel: ZERO, speed: 0, thrill: 0, still: 0, stopGoAt: -10, heldBy: null, toy: null, catchable: true, surface: null };
    this._lures[this._n++] = l;
    return l;
  }
}
