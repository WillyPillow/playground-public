// Laser pointer: the dot is the cursor. Mouse: on whenever the pointer is over the scene. Touch: on while a
// finger is down, lifted above the fingertip. No smoothing; the dot is re-cast every frame because the camera moves.
import { LIFT_POINT } from './common.js';

const STILL_SPEED = 0.1; // m/s
const STILL_AFTER = 0.3; // s
const JITTER = 0.02; // m

export function createLaserTool(ctx) {
  const { sim } = ctx;
  let on = false;
  let x = 0;
  let y = 0;
  let still = 0;
  let t = 0;
  const last = { x: 0, y: 0, z: 0 };
  const dot = { x: 0, y: 0, z: 0 };
  let had = false;

  function aim(ev) {
    x = ev.x;
    y = ev.pointerType === 'touch' ? ev.y - LIFT_POINT : ev.y;
    on = true;
  }
  function off() {
    on = false;
    had = false;
    still = 0;
    sim.pointLaser(null);
  }

  return {
    name: 'laser',
    cursor: 'none',
    claim: () => 'immediate',
    down: aim,
    move: aim,
    hover: aim,
    up(ev) {
      if (ev.pointerType === 'touch') off();
      else aim(ev);
    },
    cancel: off,
    hoverEnd: off,
    update(dt) {
      if (!on) return;
      const hit = ctx.surfaceAt(x, y);
      if (!hit) {
        if (had) sim.pointLaser(null);
        had = false;
        return;
      }
      const p = hit.point;
      const n = hit.normal;
      const moved = had ? Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z) : 1;
      last.x = p.x;
      last.y = p.y;
      last.z = p.z;
      had = true;
      t += dt;
      still = moved / dt < STILL_SPEED ? still + dt : 0;
      dot.x = p.x;
      dot.y = p.y;
      dot.z = p.z;
      if (still > STILL_AFTER) {
        // alive when parked: a small Lissajous wobble in the surface plane gives the cats something to lock on to
        const a = Math.sin(t * 7 * 6.283) * JITTER;
        const b = Math.sin(t * 5.3 * 6.283 + 1.3) * JITTER;
        if (Math.abs(n.y) > 0.5) {
          dot.x += a;
          dot.z += b;
        } else if (Math.abs(n.x) > 0.5) {
          dot.z += a;
          dot.y += b;
        } else {
          dot.x += a;
          dot.y += b;
        }
      }
      sim.pointLaser(dot, n);
    },
    deactivate: off,
  };
}
