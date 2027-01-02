// How cats share space with each other: body-shaped separation, "is this spot free" for destinations and jump
// landings, and the lookup of who is in the way. The motor does the main work (it steers round cats and picks
// free destinations); the separation here is only a gentle residual correction. No allocation per tick.

import { catCapsule, makeCapsule, segSegDistSq, pointSegDistSq } from './shape.js';
import { MOVABLE_POSTURES } from './motor.js';

/** Bodies may overlap by this much before anything pushes: touching is how cats snuggle. */
export const CONTACT = 0.02;
/** Two cats are on the same level when their feet are closer than this in height. */
export const SAME_LEVEL = 0.25;
/** Room kept round another cat's current goal (it is about to stand there). */
export const GOAL_ROOM = 0.2;
/** Residual correction speeds, m/s: awake cats well under what reads as sliding; asleep a bit more. */
const RATE_AWAKE = 0.22;
const RATE_ASLEEP = 0.5;

const _a = makeCapsule();
const _b = makeCapsule();
const _q = { x: 0, z: 0, s: 0, t: 0 };
const _probe = { pos: { x: 0, y: 0, z: 0 }, yaw: 0, posture: 'stand', genome: null };

/** How hard a cat is to move: a walking cat yields to an idle one, an idle one to a sitting or lying one. */
export function heaviness(cat) {
  if (cat.asleep) return 60;
  if (cat.motor.jump) return 0.5;
  if (cat.motor.moving) return 1;
  if (MOVABLE_POSTURES[cat.posture]) return 2.5;
  if (cat.posture === 'sit' || cat.posture === 'rear') return 5;
  return 8;
}

/** Both on the floor, or both on the same elevated surface, at about the same height. */
export function sameLevel(a, b) {
  if (Math.abs(a.pos.y - b.pos.y) > SAME_LEVEL) return false;
  const sa = a.motor.surface;
  const sb = b.motor.surface;
  return sa === sb || !sa || !sb;
}

/**
 * Pushes overlapping cats apart (capsule against capsule, every posture, asleep or not), sharing the correction by
 * heaviness and capping its speed. Called once per tick after all cats have moved.
 * @param {import('./cat.js').Cat[]} cats
 */
export function separateCats(cats, dt) {
  if (!(dt > 0)) return;
  for (let i = 0; i < cats.length; i++) {
    const a = cats[i];
    if (a.motor.jump) continue;
    for (let j = i + 1; j < cats.length; j++) {
      const b = cats[j];
      if (b.motor.jump || !sameLevel(a, b)) continue;
      catCapsule(a, _a);
      catCapsule(b, _b);
      const dsq = segSegDistSq(_a.ax, _a.az, _a.bx, _a.bz, _b.ax, _b.az, _b.bx, _b.bz, _q);
      const need = _a.r + _b.r - CONTACT;
      if (dsq >= need * need) continue;
      // closest points
      const pax = _a.ax + (_a.bx - _a.ax) * _q.s;
      const paz = _a.az + (_a.bz - _a.az) * _q.s;
      const pbx = _b.ax + (_b.bx - _b.ax) * _q.t;
      const pbz = _b.az + (_b.bz - _b.az) * _q.t;
      let nx = pax - pbx;
      let nz = paz - pbz;
      let d = Math.sqrt(dsq);
      if (d < 1e-4) {
        nx = a.pos.x - b.pos.x;
        nz = a.pos.z - b.pos.z;
        d = Math.hypot(nx, nz);
        if (d < 1e-4) {
          // exactly on top of each other: part along a direction fixed by the roster order
          nx = a.index < b.index ? -1 : 1;
          nz = 0.3;
          d = Math.hypot(nx, nz);
        }
      }
      nx /= d;
      nz /= d;
      const pen = need - Math.sqrt(dsq);
      const wa = heaviness(a);
      const wb = heaviness(b);
      const sa = wb / (wa + wb);
      const sb = wa / (wa + wb);
      const ma = Math.min(pen * sa, (a.asleep ? RATE_ASLEEP : RATE_AWAKE) * dt);
      const mb = Math.min(pen * sb, (b.asleep ? RATE_ASLEEP : RATE_AWAKE) * dt);
      a.pos.x += nx * ma;
      a.pos.z += nz * ma;
      b.pos.x -= nx * mb;
      b.pos.z -= nz * mb;
      // with the tick's dt, so a body still settling out of furniture keeps settling at its pace, not in one jump
      a.motor.constrain(dt);
      b.motor.constrain(dt);
    }
  }
}

/** Writes a cat's body capsule into a caller's capsule (re-exported for the motor). */
export function bodyOf(cat, out) {
  return catCapsule(cat, out);
}

/**
 * How far (m, negative = overlapping) a cat in `posture` (default standing) at (x, z) facing `yaw` on the level of
 * `y` would be from the nearest other cat's body or goal. Ignores `self`.
 * @returns {{ clear: number, cat: object|null }} (a shared object)
 */
const _res = { clear: Infinity, cat: null };
/** Room kept round where a leaping cat will land (about a crouched body's half-length). */
const JUMP_ROOM = 0.2;
export function clearanceAt(self, x, z, y, yaw, surfaceId, goals = true, posture = 'stand') {
  const cats = self.sim.cats;
  _probe.pos.x = x;
  _probe.pos.y = y;
  _probe.pos.z = z;
  _probe.yaw = yaw;
  _probe.posture = posture;
  _probe.genome = self.genome;
  catCapsule(_probe, _a);
  _res.clear = Infinity;
  _res.cat = null;
  for (let i = 0; i < cats.length; i++) {
    const o = cats[i];
    if (o === self) continue;
    const om = o.motor;
    if (!om.jump && Math.abs(o.pos.y - y) < SAME_LEVEL && sameSurface(om.surface, surfaceId)) {
      catCapsule(o, _b);
      const c = Math.sqrt(segSegDistSq(_a.ax, _a.az, _a.bx, _a.bz, _b.ax, _b.az, _b.bx, _b.bz, _q)) - _a.r - _b.r;
      if (c < _res.clear) {
        _res.clear = c;
        _res.cat = o;
      }
    }
    const oj = om.jump;
    if (oj && Math.abs(oj.to.y - y) < SAME_LEVEL && sameSurface(oj.toSurface, surfaceId)) {
      // in the air or about to leap: where it will land is taken (two cats leaping onto one spot)
      const c = Math.sqrt(pointSegDistSq(oj.to.x, oj.to.z, _a.ax, _a.az, _a.bx, _a.bz, _q)) - _a.r - JUMP_ROOM;
      if (c < _res.clear) {
        _res.clear = c;
        _res.cat = o;
      }
    }
    const g = om.goal;
    // another cat's goal counts only if that cat is nearer its goal than this one is to the point (first come)
    if (goals && g.active && Math.abs(g.y - y) < SAME_LEVEL && sameSurface(g.surface, surfaceId) && Math.hypot(o.pos.x - g.x, o.pos.z - g.z) <= Math.hypot(self.pos.x - x, self.pos.z - z) + 0.05) {
      const c = Math.sqrt(pointSegDistSq(g.x, g.z, _a.ax, _a.az, _a.bx, _a.bz, _q)) - _a.r - GOAL_ROOM;
      if (c < _res.clear) {
        _res.clear = c;
        _res.cat = o;
      }
    }
  }
  return _res;
}

function sameSurface(s, id) {
  const sid = s ? s.id : null;
  return sid === id || sid === null || id === null;
}
