// Throw: tap to lob the loaded toy to the tapped spot; press and drag to carry one, flick to throw, slow lift to drop.
import { clamp } from '../core/math.js';
import { GRAVITY } from '../sim/toys/physics.js';
import { createCarry, flickVelocity, liftY, LIFT_CARRY, CARRY_HEIGHT } from './common.js';

const HAND_HEIGHT = 1.1;

export function createThrowTool(ctx) {
  const { sim, rig } = ctx;
  const carry = createCarry(ctx);
  const floor = { x: 0, y: 0, z: 0, clamped: false };
  const from = { x: 0, y: HAND_HEIGHT, z: 0 };
  const vel = { x: 0, y: 0, z: 0 };
  /** the toy made for the gesture in flight; removed again if the gesture is cancelled */
  let fresh = null;

  /** The room edge nearest the camera, at hand height. */
  function handOrigin(out) {
    const st = rig.state;
    const room = sim.world.room;
    const cx = st.target.x + Math.sin(st.yaw) * 20;
    const cz = st.target.z + Math.cos(st.yaw) * 20;
    out.x = clamp(cx, -room.width / 2 + 0.1, room.width / 2 - 0.1);
    out.y = HAND_HEIGHT;
    out.z = clamp(cz, -room.depth / 2 + 0.1, room.depth / 2 - 0.1);
    return out;
  }

  return {
    name: 'throw',
    cursor: 'crosshair',
    claim: () => 'press',
    tap(ev) {
      if (!ctx.floorAt(ev.x, ev.y, floor)) return;
      handOrigin(from);
      const D = Math.hypot(floor.x - from.x, floor.z - from.z);
      const T = clamp(0.45 + 0.12 * D, 0.5, 0.95);
      const toyRadius = 0.05;
      vel.x = (floor.x - from.x) / T;
      vel.z = (floor.z - from.z) / T;
      vel.y = (toyRadius - from.y + 0.5 * GRAVITY * T * T) / T;
      if (sim.throwToy(sim.player.throwable, from, vel)) ctx.markers.pulse(floor, 'land', T);
    },
    down(ev) {
      if (sim.player.held) sim.releaseToy(null);
      if (!ctx.floorAt(ev.x, liftY(ev, LIFT_CARRY), floor)) return;
      floor.y = CARRY_HEIGHT;
      const toy = sim.toys.spawn(sim.player.throwable, floor);
      floor.y = 0;
      if (!sim.grabToy(toy)) {
        sim.toys.remove(toy);
        return;
      }
      fresh = toy;
      carry.begin(toy, ev);
    },
    move(ev) {
      if (fresh) carry.aimAt(ev);
    },
    up(ev) {
      if (!fresh) return;
      carry.end();
      sim.releaseToy(flickVelocity(ctx, ev, vel));
      fresh = null;
    },
    cancel() {
      carry.end();
      if (!fresh) return;
      // never released: it was not thrown, so it does not stay
      if (sim.player.held === fresh) sim.releaseToy(null);
      sim.toys.remove(fresh);
      fresh = null;
    },
    hover(ev) {
      ctx.markers.aim(ctx.floorAt(ev.x, ev.y, floor), floor.clamped);
    },
    hoverEnd() {
      ctx.markers.aim(null);
    },
    update(dt) {
      carry.update(dt);
    },
    deactivate() {
      this.cancel();
      ctx.markers.aim(null);
    },
  };
}
