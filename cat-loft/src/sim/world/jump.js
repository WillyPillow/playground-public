// The ballistic arc of a cat's jump, shared by the World (is this jump possible / clear?) and the motor (fly it).

export const JUMP_GRAVITY = 9.8;

/** What a cat can jump. Metres. */
export const JUMP_LIMITS = Object.freeze({ maxUp: 1.15, maxDrop: 1.7, maxGap: 1.3, minGap: 0.2 });

/**
 * Plans an arc from `from` to `to` (both { x, y, z }) that peaks a little above the higher end.
 * @param {{x:number,y:number,z:number}} from
 * @param {{x:number,y:number,z:number}} to
 * @param {number} [minApexY]  the arc must rise at least this high (to clear a rim)
 * @param {number} [flat]      0..1, 1 = as flat as possible (a pounce)
 * @param {object} [out]       reused result object
 * @returns {{ h: number, vy0: number, T: number, apexY: number, g: number }}
 *   h = horizontal distance, vy0 = take-off vertical speed, T = flight time
 */
export function planJump(from, to, minApexY = -Infinity, flat = 0, out = {}) {
  const h = Math.hypot(to.x - from.x, to.z - from.z);
  const top = Math.max(from.y, to.y);
  const extra = flat > 0 ? 0.05 + 0.11 * h : Math.min(0.45, 0.1 + 0.2 * h);
  let apexY = top + extra;
  if (apexY < minApexY) apexY = minApexY;
  const g = JUMP_GRAVITY;
  const vy0 = Math.sqrt(2 * g * (apexY - from.y));
  out.h = h;
  out.vy0 = vy0;
  out.T = vy0 / g + Math.sqrt((2 * (apexY - to.y)) / g);
  out.apexY = apexY;
  out.g = g;
  return out;
}
