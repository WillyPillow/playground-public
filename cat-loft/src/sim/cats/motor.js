// The cat's legs: follows routes (walking, and jumping between the floor and furniture), turns, jumps and
// pounces along ballistic arcs. It only ever moves the cat forward along its heading, so the ground speed it
// reports matches what the feet should do. No allocation per tick.

import { clamp, clamp01, angleDelta, turnToward, yawTo, wrapAngle } from '../../core/math.js';
import { planJump, JUMP_LIMITS } from '../world/jump.js';
import { CAT_RADIUS } from '../world/world.js';
import { catCapsule, makeCapsule, segSegDistSq } from './shape.js';
import { clearanceAt, sameLevel, CONTACT } from './space.js';

const LAND_WAIT = 2.5; // s a cat waits at a take-off point for its landing spot to clear
const _me = makeCapsule();
const _ob = makeCapsule();
const _sq = { x: 0, z: 0, s: 0, t: 0 };
const _cand = { x: 0, z: 0 };

/** Target ground speed of each gait, m/s. */
export const GAITS = Object.freeze({ stalk: 0.25, walk: 0.6, trot: 1.6, run: 3.6 });
const ACCEL = Object.freeze({ stalk: 1.2, walk: 2.2, trot: 5, run: 9 });
const BRAKE = 9;
const SOFT_BRAKE = 4;
const TURN_SPOT = 6; // rad/s when turning on the spot
const STUCK_AFTER = 1.5;
const SETTLE_RATE = 0.085; // m/s at which a still body slides clear of a wall or furniture
const CLEAR_RATE = 0.5; // m/s beyond its own speed at which a walking body is pushed clear (no one-tick teleports)
const TURN_FREE = 0.09; // m/s: below this a turn may push the body off a wall (the step is too small to read as a jerk)
const LAND_TIME = 0.16;
/** Postures the cat can translate in. Everything else is sitting or lying: it stands up first. */
export const MOVABLE_POSTURES = Object.freeze({ stand: true, crouch: true });
const SLOW_RISE = Object.freeze({ curl: 0.6, side: 0.6, belly: 0.6 });
export const POUNCE_MIN = 0.3;
export const POUNCE_MAX = 1.5;

export class Motor {
  /**
   * @param {import('./cat.js').Cat} cat
   * @param {import('../world/world.js').World} world
   * @param {import('../../core/events.js').Emitter} bus
   */
  constructor(cat, world, bus) {
    this.cat = cat;
    this.world = world;
    this.bus = bus;
    /** The elevated surface the cat is on (never a step-on surface); null = floor or airborne. */
    this.surface = null;
    this.route = null;
    this.ri = 0;
    this.gait = 'walk';
    this.arriveDist = 0.12;
    this.moving = false;
    this.arrived = false;
    this.stuck = false;
    this.speed = 0; // forward ground speed commanded this tick
    this.turnRate = 0;
    this.faceYaw = null;
    this.endYaw = null;
    this.standWait = 0;
    this.distance = 0; // total ground distance covered (for statistics)
    this.jumps = 0;
    this._best = Infinity;
    this._noProgress = 0;
    this._atTakeoff = false;
    this._plan = {};
    /** Where the current goTo ends (others keep clear of it while active). Read-only outside the motor. */
    this.goal = { active: false, x: 0, y: 0, z: 0, surface: null };
    /** The cat in the way this tick (steering or waiting for a landing spot), or null. */
    this.blockedBy = null;
    this._landWait = 0;
    this._avoid = null;
    this._avoidSide = 0;
    this._slow = 1;
    this._fit = 'stand';
    /** a wall or furniture pushed the body back against its heading lately: seconds left, and the push direction */
    this._walledT = 0;
    this._wallNX = 0;
    this._wallNZ = 0;
    this._pushX = 0;
    this._pushZ = 0;
    /** @type {null | object} */
    this.jump = null;
    this._jump = { phase: 'prep', wait: 0, t: 0, time: 0, prep: 0.3, style: 'leap', from: { x: 0, y: 0, z: 0 }, to: { x: 0, y: 0, z: 0 }, toSurface: null, T: 1, vy0: 0, h: 0, apexY: 0 };
    /** The JumpPose to publish while jumping (reused). */
    this.jumpPose = { phase: 'prep', t: 0, vy: 0, pitch: 0, style: 'leap' };
  }

  /** Surface | id | null -> an elevated Surface, or null for the floor (step-on surfaces count as floor). */
  _navSurface(s) {
    const id = s && typeof s === 'object' ? s.id : s;
    return this.world.surfaceById(this.world.navSurfaceId(id));
  }

  /** Makes the cat get to its feet if it is sitting or lying; returns the seconds it needs. */
  _rise() {
    const cat = this.cat;
    if (MOVABLE_POSTURES[cat.posture]) return 0;
    const t = SLOW_RISE[cat.posture] || 0.4;
    cat.posture = 'stand';
    return t;
  }

  /** @returns {boolean} false when there is no route (or the cat is in mid-jump) */
  goTo(target, { gait = 'walk', surface = null, arrive = 0.12, fit = 'stand' } = {}) {
    if (this.jump || !target || !Number.isFinite(target.x) || !Number.isFinite(target.z)) return false;
    const cat = this.cat;
    const toSurface = surface != null ? (typeof surface === 'object' ? surface.id : surface) : (target.surface ?? null);
    const navTo = this.world.navSurfaceId(toSurface);
    const ts = this.world.surfaceById(navTo);
    const ty = ts ? ts.y : this.world.floorHeight(target.x, target.z);
    let tgt = target;
    let shifted = false;
    this._fit = fit;
    const yawIn = yawTo(cat.pos.x, cat.pos.z, target.x, target.z);
    if (!this._freeAt(target.x, target.z, ty, navTo, typeof target.yaw === 'number' ? target.yaw : yawIn) || !this._freeAt(target.x, target.z, ty, navTo, yawIn)) {
      if (!this._freeSpotNear(target.x, target.z, ty, navTo, ts)) return false;
      tgt = _cand;
      shifted = true;
    }
    const route = this.world.routeTo(this.surface ? this.surface.id : null, cat.pos, toSurface, tgt);
    if (!route) return false;
    const last = route.length ? route[route.length - 1].to : null;
    const g = this.goal;
    g.x = last ? last.x : cat.pos.x;
    g.z = last ? last.z : cat.pos.z;
    g.y = ty;
    g.surface = ts;
    this.gait = GAITS[gait] ? gait : 'walk';
    this.arriveDist = Math.max(0.03, arrive);
    this.stuck = false;
    this.faceYaw = null;
    this.endYaw = typeof target.yaw === 'number' && 'y' in target ? target.yaw : null;
    if (shifted) this.endYaw = yawTo(g.x, g.z, target.x, target.z);
    this._landWait = 0;
    this._avoid = null;
    this._best = Infinity;
    this._noProgress = 0;
    this._atTakeoff = false;
    if (route.length === 0) {
      this.route = null;
      this.moving = false;
      this.arrived = true;
      if (this.endYaw !== null) this.faceYaw = this.endYaw;
      return true;
    }
    this.route = route;
    this.ri = 0;
    this.moving = true;
    g.active = true;
    this.arrived = false;
    this.standWait = Math.max(this.standWait, this._rise());
    return true;
  }

  /** Changes the gait of the route being followed. */
  setGait(gait) {
    if (GAITS[gait]) this.gait = gait;
  }

  stop() {
    this.route = null;
    this.goal.active = false;
    this.blockedBy = null;
    this.moving = false;
    this.arrived = false;
    this._atTakeoff = false;
  }

  face(yaw) {
    if (Number.isFinite(yaw)) this.faceYaw = wrapAngle(yaw);
  }

  faceToward(p) {
    const pos = this.cat.pos;
    if (p && Math.hypot(p.x - pos.x, p.z - pos.z) > 0.02) this.face(yawTo(pos.x, pos.z, p.x, p.z));
  }

  /** @returns {boolean} */
  jumpTo(point, { style = 'leap', surface = null } = {}) {
    if (this.jump || !point || !Number.isFinite(point.x) || !Number.isFinite(point.z)) return false;
    const pos = this.cat.pos;
    const s = this._navSurface(surface);
    const p = this.world.clampToWalkable(point.x, point.z, s ? s.id : null);
    const y = s ? s.y : this.world.floorHeight(p.x, p.z);
    const up = y - pos.y;
    const h = Math.hypot(p.x - pos.x, p.z - pos.z);
    if (up > JUMP_LIMITS.maxUp + 0.05 || -up > JUMP_LIMITS.maxDrop + 0.05 || h > JUMP_LIMITS.maxGap + 0.3) return false;
    const sid = s ? s.id : null;
    this._fit = 'stand';
    if (!this._freeAt(p.x, p.z, y, sid, yawTo(pos.x, pos.z, p.x, p.z))) {
      // someone is there: the nearest free spot close by, or no jump
      if (!this._freeSpotNear(p.x, p.z, y, sid, s) || Math.hypot(_cand.x - p.x, _cand.z - p.z) > 0.35) return false;
      p.x = _cand.x;
      p.z = _cand.z;
    }
    this.stop();
    this._startJump(p.x, y, p.z, s, s && s.rim !== undefined ? s.rim + 0.14 : this.surface && this.surface.rim !== undefined ? this.surface.rim + 0.14 : -Infinity, style, style === 'pounce' ? 1 : 0);
    return true;
  }

  /** A short flat jump ending on the point (on the surface the cat is on). @returns {boolean} */
  pounceAt(point) {
    if (this.jump || !point || !Number.isFinite(point.x) || !Number.isFinite(point.z)) return false;
    const pos = this.cat.pos;
    const s = this.surface;
    if (s && s.enclosed) return false;
    const p = this.world.clampToWalkable(point.x, point.z, s ? s.id : null);
    const h = Math.hypot(p.x - pos.x, p.z - pos.z);
    if (h > POUNCE_MAX || h < 0.05) return false;
    if (!s && !this.world.lineClear(pos.x, pos.z, p.x, p.z)) return false;
    // never land inside another cat: shorten the leap to stop short of it
    this._fit = 'stand';
    const yaw = yawTo(pos.x, pos.z, p.x, p.z);
    const sid = s ? s.id : null;
    let f = 1;
    while (f > 0 && !this._freeAt(pos.x + (p.x - pos.x) * f, pos.z + (p.z - pos.z) * f, s ? s.y : pos.y, sid, yaw, false)) f -= 0.1;
    if (f <= 0 || h * f < 0.05) return false;
    p.x = pos.x + (p.x - pos.x) * f;
    p.z = pos.z + (p.z - pos.z) * f;
    this.stop();
    this._startJump(p.x, s ? s.y : this.world.floorHeight(p.x, p.z), p.z, s, -Infinity, 'pounce', 1);
    return true;
  }

  _startJump(x, y, z, toSurface, minApex, style, flat) {
    const cat = this.cat;
    const j = this._jump;
    j.from.x = cat.pos.x;
    j.from.y = cat.pos.y;
    j.from.z = cat.pos.z;
    j.to.x = x;
    j.to.y = y;
    j.to.z = z;
    const plan = planJump(j.from, j.to, minApex === undefined ? -Infinity : minApex, flat, this._plan);
    const up = y - j.from.y;
    j.style = style || (up < -0.5 ? 'drop' : plan.h < 0.6 && Math.abs(up) < 0.3 ? 'hop' : 'leap');
    j.toSurface = toSurface;
    j.T = Math.max(plan.T, 0.05);
    j.vy0 = plan.vy0;
    j.h = plan.h;
    j.apexY = plan.apexY;
    j.phase = 'prep';
    j.t = 0;
    j.time = 0;
    j.prep = j.style === 'pounce' ? 0.22 : 0.22 + 0.13 * clamp01((Math.max(0, up) + plan.h * 0.3) / 1.2);
    j.wait = Math.max(this.standWait, this._rise());
    this.standWait = 0;
    this.jump = j;
    this.faceYaw = null;
    if (!this.route) {
      // a lone jump or pounce: its landing point is the goal the others keep clear of
      const g = this.goal;
      g.x = x;
      g.y = y;
      g.z = z;
      g.surface = toSurface;
      g.active = true;
    }
  }

  /** Advances the motor by dt. */
  update(dt) {
    const cat = this.cat;
    const pos = cat.pos;
    const yaw0 = cat.yaw;
    if (this._walledT > 0) this._walledT -= dt;
    if (this.jump) {
      this._updateJump(dt);
    } else if (this.standWait > 0) {
      this.standWait -= dt;
      this._brake(dt);
    } else if (this.route) {
      if (!MOVABLE_POSTURES[cat.posture]) this.standWait = this._rise();
      else this._follow(dt);
    } else {
      this._brake(dt);
      const sf = this.surface;
      if (sf && !sf.enclosed && this.faceYaw === null && (this._pushX !== 0 || this._pushZ !== 0) && Math.min(sf.maxX - sf.minX, sf.maxZ - sf.minZ) < 0.55) {
        // on a narrow ledge or top (the sideboard under the wall shelf) with the head or rump against a wall or
        // furniture: turn along it
        const along = sf.maxX - sf.minX > sf.maxZ - sf.minZ ? Math.PI / 2 : 0;
        this.faceYaw = Math.cos(cat.yaw - along) >= 0 ? along : wrapAngle(along + Math.PI);
      }
      if (this.faceYaw !== null) {
        const p0 = this._penetration();
        const y0 = cat.yaw;
        cat.yaw = turnToward(cat.yaw, this.faceYaw, TURN_SPOT * dt);
        // turning on the spot must not swing the head or rump into another cat
        if (this._penetration() > Math.max(p0, 0) + 1e-3) cat.yaw = y0;
        if (Math.abs(angleDelta(cat.yaw, this.faceYaw)) < 1e-3) this.faceYaw = null;
      }
    }
    if (!(this.jump && this.jump.phase === 'air')) {
      if (this.speed > 0 && MOVABLE_POSTURES[cat.posture]) {
        pos.x += Math.sin(cat.yaw) * this.speed * dt;
        pos.z += Math.cos(cat.yaw) * this.speed * dt;
      } else if (!MOVABLE_POSTURES[cat.posture]) {
        this.speed = 0;
      }
      this.constrain(dt);
      // a body held back by a wall or furniture loses the speed it could not use (no push-and-bounce)
      if (this.speed > 0 && dt > 0) {
        const back = this._pushX * Math.sin(cat.yaw) + this._pushZ * Math.cos(cat.yaw);
        if (back < 0) {
          this.speed = Math.max(0, this.speed + back / dt);
          const m = Math.hypot(this._pushX, this._pushZ);
          this._walledT = 0.4;
          this._wallNX = this._pushX / m;
          this._wallNZ = this._pushZ / m;
        }
      }
    }
    cat.yaw = wrapAngle(cat.yaw);
    this.turnRate = dt > 0 ? clamp(angleDelta(yaw0, cat.yaw) / dt, -10, 10) : 0;
  }

  /** Keeps the cat on its surface, or on the floor clear of blocking solids and walls. */
  constrain(dt) {
    const pos = this.cat.pos;
    const s = this.surface;
    // a cat standing still (a posture change, the end of a walk in the box) settles clear of walls gently
    // instead of snapping across in one tick. In the box or the cubby that holds even while it still has some
    // speed: its walls were ignored on the way in, so the body can be well into them on the tick the walk ends
    // A walking cat is pushed back as fast as it walks into things, plus a little: a body that grew into a wall
    // as it stood up, or got wedged turning in a tight spot, slides out over a few ticks instead of jumping
    const snug = !!(s && s.enclosed);
    let maxStep = Infinity;
    if (dt > 0 && !this.jump) maxStep = !this.moving && (this.speed < TURN_FREE || snug) ? SETTLE_RATE * dt : (this.speed + CLEAR_RATE) * dt;
    this._keepBodyClear(maxStep);
    if (s) {
      const mx = Math.min(CAT_RADIUS * 0.5, (s.maxX - s.minX) / 2);
      const mz = Math.min(CAT_RADIUS * 0.5, (s.maxZ - s.minZ) / 2);
      pos.x = clamp(pos.x, s.minX + mx, s.maxX - mx);
      pos.z = clamp(pos.z, s.minZ + mz, s.maxZ - mz);
      pos.y = s.y;
    } else {
      this.world.resolveFloor(pos, CAT_RADIUS);
      const fy = this.world.floorHeight(pos.x, pos.z);
      const d = fy - pos.y;
      pos.y = Math.abs(d) < 0.004 ? fy : pos.y + d * Math.min(1, dt * 14);
    }
  }

  /** Keeps the whole body (the torso only, for low things like the bowls) out of walls and blocking solids. */
  _keepBodyClear(maxStep = Infinity) {
    const cat = this.cat;
    if (this.jump && this.jump.phase === 'air') return;
    const pos = cat.pos;
    const world = this.world;
    const blockers = world._blockers;
    const hw = world.room.width / 2;
    const hd = world.room.depth / 2;
    const here = this.surface || cat.surface;
    const enc = here && here.enclosed && this.moving ? here.furniture : null;
    catCapsule(cat, _me);
    catCapsule(cat, _ob, 'torso');
    const x0 = pos.x;
    const z0 = pos.z;
    // each point's push is worked out from where the cat stands, then combined per axis (see below)
    let hiX = 0;
    let loX = 0;
    let hiZ = 0;
    let loZ = 0;
    for (let k = 0; k < 3; k++) {
      const u = k * 0.5;
      const r = _me.r;
      let x = _me.ax + (_me.bx - _me.ax) * u;
      let z = _me.az + (_me.bz - _me.az) * u;
      let dx = 0;
      let dz = 0;
      if (x + r > hw) dx = hw - r - x;
      else if (x - r < -hw) dx = -hw + r - x;
      if (z + r > hd) dz = hd - r - z;
      else if (z - r < -hd) dz = -hd + r - z;
      for (let i = 0; i < blockers.length; i++) {
        const b = blockers[i];
        if (b.maxY <= pos.y + 0.03 || b.minY >= _me.y1 - 0.02) continue;
        // walking about inside the box or the cubby: its own walls hold the root; the body settles once still
        if (enc && b.furniture === enc) continue;
        const low = b.maxY - pos.y < 0.12;
        if (low) {
          x = _ob.ax + (_ob.bx - _ob.ax) * u;
          z = _ob.az + (_ob.bz - _ob.az) * u;
        } else {
          x = _me.ax + (_me.bx - _me.ax) * u;
          z = _me.az + (_me.bz - _me.az) * u;
        }
        x += dx;
        z += dz;
        const ex = Math.max(b.minX - x, 0, x - b.maxX);
        const ez = Math.max(b.minZ - z, 0, z - b.maxZ);
        if (ex === 0 && ez === 0) {
          const l = x - b.minX;
          const rr = b.maxX - x;
          const n = z - b.minZ;
          const f = b.maxZ - z;
          const m = Math.min(l, rr, n, f);
          if (m === l) dx -= l + r;
          else if (m === rr) dx += rr + r;
          else if (m === n) dz -= n + r;
          else dz += f + r;
        } else {
          const d = Math.hypot(ex, ez);
          if (d >= r) continue;
          const nx = x < b.minX ? -ex : x > b.maxX ? ex : 0;
          const nz = z < b.minZ ? -ez : z > b.maxZ ? ez : 0;
          dx += (nx / d) * (r - d);
          dz += (nz / d) * (r - d);
        }
      }
      if (dx > hiX) hiX = dx;
      if (dx < loX) loX = dx;
      if (dz > hiZ) hiZ = dz;
      if (dz < loZ) loZ = dz;
    }
    // pushed one way only: the deepest push. Both ways at once (a body longer than the gap it stands in, as in the
    // box): half-way between them, so it settles centred with both ends equally close, instead of one end being
    // cleared and the other left through the wall
    let px = hiX > 0 && loX < 0 ? (hiX + loX) / 2 : hiX > 0 ? hiX : loX;
    let pz = hiZ > 0 && loZ < 0 ? (hiZ + loZ) / 2 : hiZ > 0 ? hiZ : loZ;
    pos.x = x0 + px;
    pos.z = z0 + pz;
    const m = Math.hypot(px, pz);
    if (m > maxStep) {
      px *= maxStep / m;
      pz *= maxStep / m;
      pos.x = x0 + px;
      pos.z = z0 + pz;
    }
    this._pushX = px;
    this._pushZ = pz;
  }

  /** The body was pushed back from a wall or solid against the heading this tick (it cannot get closer). */
  _walled() {
    const p = this._pushX * Math.sin(this.cat.yaw) + this._pushZ * Math.cos(this.cat.yaw);
    return p < -1e-4;
  }

  /** True when a standing cat at the point, facing `yaw`, keeps clear of every other cat's body and goal. */
  _freeAt(x, z, y, surfaceId, yaw, goals = true) {
    return clearanceAt(this.cat, x, z, y, yaw, surfaceId, goals, this._fit).clear >= -CONTACT * 0.5;
  }

  /**
   * The nearest free walkable point round (x, z) (rings of candidates), written into the module's _cand; the
   * cat would face the original point. @returns {boolean} false when there is no room
   */
  _freeSpotNear(x, z, y, surfaceId, surface) {
    const cat = this.cat;
    const world = this.world;
    const a0 = yawTo(x, z, cat.pos.x, cat.pos.z);
    const small = surface && !surface.stepOn;
    for (let ring = 1; ring <= 12; ring++) {
      const r = ring * 0.065;
      const n = ring < 3 ? 8 : 14;
      for (let i = 0; i < n; i++) {
        const a = a0 + (i & 1 ? -1 : 1) * Math.ceil(i / 2) * ((Math.PI * 2) / n);
        let cx = x + Math.sin(a) * r;
        let cz = z + Math.cos(a) * r;
        if (small) {
          const mx = Math.min(CAT_RADIUS * 0.5, (surface.maxX - surface.minX) / 2);
          const mz = Math.min(CAT_RADIUS * 0.5, (surface.maxZ - surface.minZ) / 2);
          if (cx < surface.minX + mx || cx > surface.maxX - mx || cz < surface.minZ + mz || cz > surface.maxZ - mz) continue;
        } else {
          const p = world.clampToWalkable(cx, cz, surfaceId);
          if (Math.abs(p.x - cx) + Math.abs(p.z - cz) > 0.01) continue;
          cx = p.x;
          cz = p.z;
        }
        if (this._freeAt(cx, cz, y, surfaceId, yawTo(cx, cz, x, z)) && this._freeAt(cx, cz, y, surfaceId, yawTo(cat.pos.x, cat.pos.z, cx, cz))) {
          _cand.x = cx;
          _cand.z = cz;
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Steering round other cats: returns the heading to walk (want, or deflected round the cat in the way) and sets
   * this._slow. Returns NaN when the goal itself is taken by a cat that is not moving and this one is against it.
   */
  _avoidCats(want, tx, tz, d, final) {
    const cat = this.cat;
    const pos = cat.pos;
    const cats = cat.sim.cats;
    const k = (cat.genome && cat.genome.size) || 1;
    const myR = 0.11 * k;
    const fx = Math.sin(want);
    const fz = Math.cos(want);
    const reach = Math.min(d, 0.2 + this.speed * 0.5) + 0.25 * k;
    this._slow = 1;
    let best = null;
    let bestC = 0.04;
    for (let i = 0; i < cats.length; i++) {
      const o = cats[i];
      if (o === cat) continue;
      const oj = o.motor.jump;
      if (oj) {
        // in the air or about to leap: keep off where it will land
        if (Math.abs(oj.to.y - pos.y) > 0.25) continue;
        _ob.ax = _ob.bx = oj.to.x;
        _ob.az = _ob.bz = oj.to.z;
        _ob.r = 0.2;
      } else if (!sameLevel(cat, o)) continue;
      else catCapsule(o, _ob);
      // where it will be in a moment, if it is on the move
      const lx = oj ? 0 : o.vel.x * 0.25;
      const lz = oj ? 0 : o.vel.z * 0.25;
      _ob.ax += lx;
      _ob.bx += lx;
      _ob.az += lz;
      _ob.bz += lz;
      const c = Math.sqrt(segSegDistSq(pos.x, pos.z, pos.x + fx * reach, pos.z + fz * reach, _ob.ax, _ob.az, _ob.bx, _ob.bz, _sq)) - myR - _ob.r;
      if (c < bestC) {
        bestC = c;
        best = o;
      }
    }
    this.blockedBy = best;
    if (!best) {
      this._avoid = null;
      return want;
    }
    if (best.motor.jump) {
      _ob.ax = _ob.bx = best.motor.jump.to.x;
      _ob.az = _ob.bz = best.motor.jump.to.z;
      _ob.r = 0.2;
    } else catCapsule(best, _ob);
    // the goal is in or against a cat that is staying put: close and blocked counts as arrived
    if (final && !best.motor.moving) {
      const gd = Math.sqrt(segSegDistSq(tx, tz, tx, tz, _ob.ax, _ob.az, _ob.bx, _ob.bz, _sq)) - _ob.r;
      if (gd < 0.3 * k && d < (this._fit === 'stand' ? 0.3 : 0.15) && bestC < 0.05) return NaN;
    }
    // aim past the closest point of its body, on the side nearer the goal
    segSegDistSq(pos.x, pos.z, pos.x, pos.z, _ob.ax, _ob.az, _ob.bx, _ob.bz, _sq);
    const cx = _ob.ax + (_ob.bx - _ob.ax) * _sq.t;
    const cz = _ob.az + (_ob.bz - _ob.az) * _sq.t;
    const dc = Math.hypot(cx - pos.x, cz - pos.z);
    const a0 = dc > 1e-4 ? yawTo(pos.x, pos.z, cx, cz) : want;
    if (this._avoid !== best) {
      this._avoid = best;
      const side = angleDelta(a0, want);
      this._avoidSide = Math.abs(side) > 1e-3 ? Math.sign(side) : cat.index < best.index ? 1 : -1;
      // not round the side that runs into a wall or furniture when the other side is open
      if (!this.surface && !this._openToward(a0 + this._avoidSide * 1.2) && this._openToward(a0 - this._avoidSide * 1.2)) this._avoidSide = -this._avoidSide;
    }
    // going round it on this side has just run the body into a wall: round the other side, if that one is open
    if (this._walledT > 0.3 && Math.sin(a0 + this._avoidSide * 1.2) * this._wallNX + Math.cos(a0 + this._avoidSide * 1.2) * this._wallNZ < -0.2 && (this.surface || this._openToward(a0 - this._avoidSide * 1.2))) {
      this._avoidSide = -this._avoidSide;
    }
    const need = _ob.r + myR + 0.06;
    const off = dc > need ? Math.asin(need / dc) : Math.PI / 2;
    const steer = wrapAngle(a0 + this._avoidSide * Math.min(Math.PI * 0.6, off + 0.12));
    this._slow = clamp((bestC + 0.08) / 0.25, 0.35, 1);
    // only deflect when the straight line really runs into it
    if (angleDelta(a0, want) * this._avoidSide >= angleDelta(a0, steer) * this._avoidSide) return want;
    return steer;
  }

  /** True when the floor 0.35 m away along a heading is open (not a wall or a blocking solid). */
  _openToward(yaw) {
    const pos = this.cat.pos;
    const x = pos.x + Math.sin(yaw) * 0.35;
    const z = pos.z + Math.cos(yaw) * 0.35;
    const p = this.world.clampToWalkable(x, z, null);
    return Math.abs(p.x - x) + Math.abs(p.z - z) < 0.02;
  }

  /** How deep (m, beyond the allowed contact) this cat's body is in the nearest other cat on its level; <= 0 when clear. */
  _penetration() {
    const cat = this.cat;
    const cats = cat.sim.cats;
    catCapsule(cat, _me);
    let worst = -Infinity;
    for (let i = 0; i < cats.length; i++) {
      const o = cats[i];
      if (o === cat || o.motor.jump || !sameLevel(cat, o)) continue;
      catCapsule(o, _ob);
      const p = _me.r + _ob.r - CONTACT - Math.sqrt(segSegDistSq(_me.ax, _me.az, _me.bx, _me.bz, _ob.ax, _ob.az, _ob.bx, _ob.bz, _sq));
      if (p > worst) worst = p;
    }
    return worst;
  }

  /** How far the wall and furniture check would shove the body as it stands now (m); changes nothing. */
  _wallShove() {
    const pos = this.cat.pos;
    const x = pos.x;
    const z = pos.z;
    const px = this._pushX;
    const pz = this._pushZ;
    this._keepBodyClear();
    const m = Math.hypot(pos.x - x, pos.z - z);
    pos.x = x;
    pos.z = z;
    this._pushX = px;
    this._pushZ = pz;
    return m;
  }

  /** How far walls, furniture and other cats would shove the body as it stands now (m). */
  _shove() {
    return this._wallShove() + Math.max(0, this._penetration());
  }

  _brake(dt) {
    this.speed = Math.max(0, this.speed - BRAKE * dt);
  }

  _finish(ok) {
    this.route = null;
    this.goal.active = false;
    this.blockedBy = null;
    this.moving = false;
    this.arrived = ok;
    this.stuck = !ok;
    this._atTakeoff = false;
    if (ok && this.endYaw !== null) this.faceYaw = this.endYaw;
  }

  _follow(dt) {
    const cat = this.cat;
    const pos = cat.pos;
    const route = this.route;
    const step = route[this.ri];
    if (!step) {
      this._finish(true);
      return;
    }
    let tx;
    let tz;
    let tol;
    let stopAtEnd = true;
    let vmax = GAITS[this.gait];
    let corner = 0;
    if (step.type === 'jump') {
      tx = step.from.x;
      tz = step.from.z;
      tol = 0.07;
      vmax = Math.min(vmax, 0.9);
      const d = Math.hypot(tx - pos.x, tz - pos.z);
      if (this._atTakeoff || d <= tol || (d < 0.3 && this._noProgress > 0.3 && this._walled())) {
        this._atTakeoff = true;
        this._brake(dt);
        const want = yawTo(pos.x, pos.z, step.to.x, step.to.z);
        cat.yaw = turnToward(cat.yaw, want, 7 * dt);
        if (this.speed < 0.05 && Math.abs(angleDelta(cat.yaw, want)) < 0.2) {
          const toId = this.world.navSurfaceId(step.toSurface);
          // copied out: clearanceAt answers in one shared record, which the free-spot search below writes over
          const free = clearanceAt(cat, step.to.x, step.to.z, step.to.y, want, toId);
          let clear = free.clear;
          const occupant = free.cat;
          let lx = step.to.x;
          let lz = step.to.z;
          if (clear < -CONTACT * 0.5 && (!occupant || !occupant.motor.moving || this._landWait > 0.5)) {
            // a cat settled on (or by) the landing spot will not move off it: land beside it instead, if there is room
            const toS = toId ? this.world.surfaceById(toId) : null;
            if (this._freeSpotNear(step.to.x, step.to.z, step.to.y, toId, toS) && Math.hypot(_cand.x - lx, _cand.z - lz) <= 0.35) {
              lx = _cand.x;
              lz = _cand.z;
              clear = 0;
            }
          }
          if (clear < -CONTACT * 0.5) {
            // someone is on (or heading for) the landing spot: wait, watching them, then give up
            this.blockedBy = occupant;
            this._landWait += dt;
            if (occupant) cat.yaw = turnToward(cat.yaw, yawTo(pos.x, pos.z, occupant.pos.x, occupant.pos.z), 3 * dt);
            if (this._landWait > LAND_WAIT) this._finish(false);
            return;
          }
          this._landWait = 0;
          this.blockedBy = null;
          this.speed = 0;
          this._atTakeoff = false;
          this.ri++;
          this._best = Infinity;
          this._noProgress = 0;
          this._startJump(lx, step.to.y, lz, this.world.surfaceById(step.toSurface), step.minApex, null, 0);
        }
        return;
      }
    } else {
      tx = step.to.x;
      tz = step.to.z;
      const next = route[this.ri + 1];
      const last = !next;
      tol = last ? this.arriveDist : next.type === 'jump' ? 0.06 : 0.14;
      stopAtEnd = last || next.type === 'jump';
      if (next && next.type === 'jump') vmax = Math.min(vmax, 1.6);
      if (next && next.type === 'walk') {
        const a1 = yawTo(pos.x, pos.z, tx, tz);
        const a2 = yawTo(tx, tz, next.to.x, next.to.z);
        corner = Math.abs(angleDelta(a1, a2)) / Math.PI;
      }
      const d = Math.hypot(tx - pos.x, tz - pos.z);
      if (d <= tol || (d < 0.35 && this._noProgress > 0.3 && this._walled())) {
        this.ri++;
        this._best = Infinity;
        this._noProgress = 0;
        if (this.ri >= route.length) this._finish(true);
        return;
      }
    }
    const d = Math.hypot(tx - pos.x, tz - pos.z);
    // progress watchdog
    // (progress means getting 3 cm nearer: creeping a few millimetres at a time against a wall or a cat is not)
    if (d < this._best - 0.03 || (this._best === Infinity)) {
      this._best = d;
      this._noProgress = 0;
    } else {
      this._noProgress += dt;
      if (this._noProgress > STUCK_AFTER) {
        this._finish(false);
        return;
      }
    }
    let want = yawTo(pos.x, pos.z, tx, tz);
    want = this._avoidCats(want, tx, tz, d, step.type !== 'jump' && !route[this.ri + 1]);
    if (Number.isNaN(want)) {
      this._brake(dt);
      this._finish(true);
      if (this.endYaw === null) this.faceYaw = yawTo(pos.x, pos.z, tx, tz);
      return;
    }
    const yaw0 = cat.yaw;
    if (this.blockedBy && this._noProgress > 0) this._noProgress = Math.max(0, this._noProgress - dt * 0.5); // going round a cat takes a little longer
    const aerr = Math.abs(angleDelta(cat.yaw, want));
    const maxTurn = TURN_SPOT / (1 + this.speed * 0.6);
    if (this.blockedBy) {
      // pressed against a cat: do not swing the head or rump into it while turning
      const p0 = this._penetration();
      const y0 = cat.yaw;
      cat.yaw = turnToward(cat.yaw, want, maxTurn * dt);
      // (unless it has been stuck a while, wedged between that cat and a wall: then it wriggles round anyway)
      if (p0 > -0.03 && this._noProgress < 0.5 && this._penetration() > Math.max(p0, 0) + 1e-3) cat.yaw = y0;
    } else cat.yaw = turnToward(cat.yaw, want, maxTurn * dt);
    // a turn that swings the head or rump into a wall, furniture or another cat while walking would shove the body back next
    // tick (a visible twitch): turn only as far as the body fits and slow down, so the rest of the turn is made
    // nearly on the spot, where it may push the body clear without a jerk
    let held = false;
    if (cat.yaw !== yaw0) {
      const y1 = cat.yaw;
      cat.yaw = yaw0;
      const s0 = this._shove();
      cat.yaw = y1;
      if (this._shove() > s0 + 1e-3) {
        // walking: half the turn or none; nearly still: at least a quarter of it, so a cat can always turn away
        held = this.speed > TURN_FREE;
        cat.yaw = wrapAngle(yaw0 + angleDelta(yaw0, y1) * 0.5);
        if (this._shove() > s0 + 1e-3) cat.yaw = held ? yaw0 : wrapAngle(yaw0 + angleDelta(yaw0, y1) * 0.25);
      }
    }
    let v = vmax;
    if (held) v = Math.min(v, TURN_FREE * 0.7);
    if (this._walledT > 0) {
      // just pushed back by a wall: creep while still heading into it, rather than walk-bump-walk-bump
      if (Math.sin(cat.yaw) * this._wallNX + Math.cos(cat.yaw) * this._wallNZ < -0.2) v = Math.min(v, TURN_FREE * 0.7);
    }
    if (aerr > 1.0) v = Math.min(v, 0.1);
    else v *= 1 - 0.5 * aerr;
    // never faster than the arc that still reaches the point
    if (aerr > 0.05) v = Math.min(v, Math.max(0.08, (maxTurn * d) / (2 * Math.sin(Math.min(aerr, Math.PI / 2)))));
    if (stopAtEnd) v = Math.min(v, Math.sqrt(2 * SOFT_BRAKE * Math.max(0, d - tol * 0.5)) + 0.12);
    else if (corner > 0.05) {
      const vc = vmax * (1 - 0.75 * Math.min(1, corner * 1.5));
      v = Math.min(v, Math.sqrt(vc * vc + 2 * SOFT_BRAKE * d));
    }
    v *= this._slow;
    // never walk on into a cat already against this one: only away from it or along it
    if (this.blockedBy) {
      const o = this.blockedBy;
      const into = Math.sin(cat.yaw) * (o.pos.x - pos.x) + Math.cos(cat.yaw) * (o.pos.z - pos.z);
      // the closer it gets, the slower it may still close in (smoothly, so nothing flickers)
      if (into > 0.25 * Math.hypot(o.pos.x - pos.x, o.pos.z - pos.z)) v = Math.min(v, 0.04 + 3 * Math.max(0, -this._penetration()));
    }
    if (v > this.speed) this.speed = Math.min(v, this.speed + ACCEL[this.gait] * dt);
    else this.speed = Math.max(v, this.speed - BRAKE * dt);
    if (aerr < 0.3 && this.speed * dt > d) this.speed = d / Math.max(dt, 1e-6);
  }

  _updateJump(dt) {
    const cat = this.cat;
    const pos = cat.pos;
    const j = this.jump;
    const jp = this.jumpPose;
    this._brake(dt);
    if (j.wait > 0) {
      j.wait -= dt;
      return;
    }
    cat.posture = 'stand';
    jp.style = j.style;
    if (j.phase === 'prep') {
      this.speed = 0;
      if (j.h > 0.03) cat.yaw = turnToward(cat.yaw, yawTo(j.from.x, j.from.z, j.to.x, j.to.z), 9 * dt);
      j.t += dt / j.prep;
      jp.phase = 'prep';
      jp.t = clamp01(j.t);
      jp.vy = 0;
      jp.pitch = 0;
      if (j.t >= 1) {
        j.phase = 'air';
        j.time = 0;
        // take off from wherever the cat really is
        j.from.x = pos.x;
        j.from.z = pos.z;
        j.h = Math.hypot(j.to.x - pos.x, j.to.z - pos.z);
        if (j.h > 0.03) cat.yaw = yawTo(pos.x, pos.z, j.to.x, j.to.z);
        this.surface = null;
        this.jumps++;
        this.bus.emit('cat:jump', { cat, pos: { x: pos.x, y: pos.y, z: pos.z }, style: j.style });
      }
    } else if (j.phase === 'air') {
      j.time += dt;
      const tt = Math.min(j.time, j.T);
      const u = tt / j.T;
      pos.x = j.from.x + (j.to.x - j.from.x) * u;
      pos.z = j.from.z + (j.to.z - j.from.z) * u;
      pos.y = Math.max(0, j.from.y + j.vy0 * tt - 4.9 * tt * tt);
      const vy = j.vy0 - 9.8 * tt;
      jp.phase = 'air';
      jp.t = u;
      jp.vy = vy;
      jp.pitch = clamp(Math.atan2(vy, Math.max(0.3, j.h / j.T)) * 0.6, -0.9, 0.9);
      if (j.time >= j.T) {
        pos.x = j.to.x;
        pos.y = j.to.y;
        pos.z = j.to.z;
        this.surface = j.toSurface;
        this.distance += j.h;
        j.phase = 'land';
        j.t = 0;
        jp.phase = 'land';
        jp.t = 0;
        jp.vy = 0;
        jp.pitch = 0;
        this.bus.emit('cat:land', { cat, pos: { x: pos.x, y: pos.y, z: pos.z }, impact: clamp01((j.apexY - j.to.y) / 1.6) });
      }
    } else {
      j.t += dt / LAND_TIME;
      jp.t = clamp01(j.t);
      if (j.t >= 1) {
        this.jump = null;
        if (!this.route) this.goal.active = false;
      }
    }
  }
}
