// Feather wand: the rod tip floats above the floor point under the (lifted) pointer; waving faster lifts it.
import { lerp, smoothstep } from '../core/math.js';
import { LIFT_POINT } from './common.js';

const LOW = 0.55;
const HIGH = 1.35;
const WITHDRAW = 0.4;

export function createWandTool(ctx) {
  const { sim } = ctx;
  let on = false;
  let fresh = true;
  let x = 0;
  let y = 0;
  let pathPx = 0;
  let speed = 0; // short sides per second, lightly smoothed
  let height = LOW;
  let twitch = 0;
  let withdraw = 0;
  const floor = { x: 0, y: 0, z: 0, clamped: false };
  const tip = { x: 0, y: LOW, z: 0 };

  function aim(ev) {
    const ny = ev.pointerType === 'touch' ? ev.y - LIFT_POINT : ev.y;
    if (on) pathPx += Math.hypot(ev.x - x, ny - y);
    else fresh = !sim.toys.wand.active;
    x = ev.x;
    y = ny;
    on = true;
    withdraw = 0;
  }
  function putAway() {
    on = false;
    withdraw = 0;
    pathPx = 0;
    speed = 0;
    ctx.markers.aim(null);
    sim.moveWand(null);
  }

  return {
    name: 'wand',
    cursor: 'none',
    claim: () => 'immediate',
    down(ev) {
      aim(ev);
      if (ev.pointerType !== 'touch') twitch = 1; // a click flicks the feather up
    },
    move: aim,
    hover: aim,
    up(ev) {
      if (ev.pointerType === 'touch') withdraw = WITHDRAW; // a quick re-touch continues the same play
      else aim(ev);
    },
    cancel: putAway,
    hoverEnd() {
      if (on) withdraw = WITHDRAW;
    },
    update(dt) {
      if (!on) return;
      if (withdraw > 0) {
        withdraw -= dt;
        if (withdraw <= 0) {
          putAway();
          return;
        }
      }
      const inst = pathPx / dt / ctx.shortSide();
      pathPx = 0;
      speed += (inst - speed) * (1 - Math.exp(-dt / 0.06));
      const want = lerp(LOW, HIGH, smoothstep(0.25, 1.4, speed));
      height += (want - height) * (1 - Math.exp(-dt / (want > height ? 0.08 : 0.35)));
      if (twitch > 0) twitch = Math.max(0, twitch - dt / 0.25);
      if (!ctx.floorAt(x, y, floor)) return;
      if (fresh) {
        tip.x = floor.x;
        tip.z = floor.z;
        fresh = false;
      } else {
        const k = 1 - Math.pow(0.5, dt / 0.03);
        tip.x += (floor.x - tip.x) * k;
        tip.z += (floor.z - tip.z) * k;
      }
      tip.y = height + 0.4 * twitch;
      sim.moveWand(tip);
      ctx.markers.aim(floor, floor.clamped);
    },
    deactivate: putAway,
  };
}
