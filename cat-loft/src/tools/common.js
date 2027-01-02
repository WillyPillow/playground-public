// Pieces the tools share: finger lift, the flick-to-throw mapping and carrying a toy under the pointer.
//
// A tool is a small object fed by the gesture arbiter:
//   { name, cursor, claim(x, y, pointerType), down(ev), move(ev), up(ev), cancel(ev), hover(ev), hoverEnd(),
//     tap(ev), doubleTap(ev), longPress(ev), longPressEnd(ev), update(dt), deactivate() }
// All of them are optional except name and claim. `ctx` is built by the game (see src/tools/index.js).

import { clamp } from '../core/math.js';

/** Control points sit above a fingertip (controls-and-ux recommendation 9). */
export const LIFT_POINT = 56;
export const LIFT_CARRY = 48;
export const CARRY_HEIGHT = 0.45;
const DEG = Math.PI / 180;

export const liftY = (ev, px) => (ev.pointerType === 'touch' ? ev.y - px : ev.y);

const _a = { x: 0, y: 0, z: 0 };
const _b = { x: 0, y: 0, z: 0 };

/**
 * Release velocity in px/s -> throw velocity in m/s, or null when the release was too slow to be a flick.
 * @returns {{ x: number, y: number, z: number } | null}
 */
export function flickVelocity(ctx, ev, out) {
  const v = Math.hypot(ev.vx || 0, ev.vy || 0);
  const S = ctx.shortSide();
  if (!(v >= Math.max(300, 0.5 * S))) return null;
  const s = v / S;
  const speed = Math.min(7.5, 1.6 + 1.5 * s);
  const elev = (28 + 10 * clamp((s - 1) / 3, 0, 1)) * DEG;
  const ux = ev.vx / v;
  const uy = ev.vy / v;
  let dx = 0;
  let dz = 0;
  const p0 = ctx.rig.floorPoint(ev.x, ev.y, _a);
  const p1 = p0 && ctx.rig.floorPoint(ev.x + 40 * ux, ev.y + 40 * uy, _b);
  if (p0 && p1) {
    dx = p1.x - p0.x;
    dz = p1.z - p0.z;
  }
  let len = Math.hypot(dx, dz);
  if (len < 1e-5) {
    // above the horizon: away from the camera
    const st = ctx.rig.state;
    dx = -Math.sin(st.yaw);
    dz = -Math.cos(st.yaw);
    len = 1;
  }
  const h = (speed * Math.cos(elev)) / len;
  out.x = dx * h;
  out.y = speed * Math.sin(elev);
  out.z = dz * h;
  return out;
}

/** Carrying the toy the hand holds: it hovers above the floor point under the (lifted) pointer. */
export function createCarry(ctx) {
  const target = { x: 0, y: CARRY_HEIGHT, z: 0 };
  const pos = { x: 0, y: CARRY_HEIGHT, z: 0 };
  const floor = { x: 0, y: 0, z: 0, clamped: false };
  let active = false;
  return {
    get active() {
      return active;
    },
    begin(toy, ev) {
      pos.x = toy.pos.x;
      pos.y = toy.pos.y;
      pos.z = toy.pos.z;
      active = true;
      this.aimAt(ev);
    },
    aimAt(ev) {
      if (!ctx.floorAt(ev.x, liftY(ev, LIFT_CARRY), floor)) return;
      target.x = floor.x;
      target.z = floor.z;
      target.y = CARRY_HEIGHT;
    },
    update(dt) {
      if (!active) return;
      const k = 1 - Math.pow(0.5, dt / 0.04);
      pos.x += (target.x - pos.x) * k;
      pos.y += (target.y - pos.y) * k;
      pos.z += (target.z - pos.z) * k;
      ctx.sim.dragToy(pos);
      floor.x = pos.x;
      floor.z = pos.z;
      ctx.markers.aim(floor, floor.clamped);
    },
    end() {
      active = false;
      ctx.markers.aim(null);
    },
  };
}
