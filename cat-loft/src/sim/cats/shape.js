// The space a cat's body takes up, as the simulation sees it: one capsule lying along the body (a segment on
// the ground plane swept by a radius) plus the height of its top. The numbers were measured from the drawn
// body in every posture (tools/catlab footprint probe), for a size-1 cat, root at the origin facing +Z,
// local +X on its left. The tail is left out: it is thin, it moves, and nothing should bump into it.
//
// Two capsules per posture:
//   body   the whole silhouette, head included: what other cats keep out of.
//   torso  the body without the head and front paws: what toys bounce off. The head and paws stay free so
//          a cat can still reach a toy or a treat with its mouth.

import { CAT_RADIUS } from '../world/world.js';

//            body: ax    az     bx    bz    r      torso end bz   top
const SHAPES = {
  stand: { ax: 0, az: -0.17, bx: 0, bz: 0.25, r: 0.11, torsoBz: 0.12, top: 0.47 },
  crouch: { ax: 0, az: -0.18, bx: 0, bz: 0.26, r: 0.12, torsoBz: 0.12, top: 0.35 },
  sit: { ax: 0.03, az: -0.07, bx: 0.03, bz: 0.08, r: 0.16, torsoBz: 0.04, top: 0.51 },
  loaf: { ax: 0.02, az: -0.08, bx: 0.02, bz: 0.16, r: 0.14, torsoBz: 0.1, top: 0.35 },
  sphinx: { ax: 0, az: -0.18, bx: 0, bz: 0.2, r: 0.12, torsoBz: 0.12, top: 0.38 },
  side: { ax: 0.02, az: -0.15, bx: 0.02, bz: 0.24, r: 0.17, torsoBz: 0.14, top: 0.21 },
  curl: { ax: 0.05, az: 0, bx: 0.05, bz: 0, r: 0.22, torsoBz: 0, top: 0.21 },
  belly: { ax: -0.02, az: -0.18, bx: -0.02, bz: 0.25, r: 0.13, torsoBz: 0.14, top: 0.27 },
  rear: { ax: 0, az: -0.1, bx: 0, bz: 0.08, r: 0.14, torsoBz: 0.08, top: 0.65 },
};

/**
 * A capsule on the ground plane: the segment (ax, az)-(bx, bz) swept by radius r, from height y0 to y1.
 * @typedef {{ ax: number, az: number, bx: number, bz: number, r: number, y0: number, y1: number }} Capsule
 */

/** @returns {Capsule} */
export function makeCapsule() {
  return { ax: 0, az: 0, bx: 0, bz: 0, r: CAT_RADIUS, y0: 0, y1: 0.4 };
}

/**
 * Writes the world-space capsule of a cat's body into `out`.
 * @param {{ pos: {x:number,y:number,z:number}, yaw: number, posture?: string, pose?: { posture: string }, genome?: { size?: number } }} cat
 * @param {Capsule} out
 * @param {'body'|'torso'} [part]
 * @returns {Capsule}
 */
export function catCapsule(cat, out, part = 'body') {
  const posture = cat.posture || (cat.pose && cat.pose.posture) || 'stand';
  const s = SHAPES[posture] || SHAPES.stand;
  const k = (cat.genome && cat.genome.size) || 1;
  const sin = Math.sin(cat.yaw);
  const cos = Math.cos(cat.yaw);
  const bz = part === 'torso' ? s.torsoBz : s.bz;
  // local (x, z) -> world: forward is (sin yaw, cos yaw); local +X (the cat's left) is (cos yaw, -sin yaw)
  out.ax = cat.pos.x + (s.ax * cos + s.az * sin) * k;
  out.az = cat.pos.z + (-s.ax * sin + s.az * cos) * k;
  out.bx = cat.pos.x + (s.bx * cos + bz * sin) * k;
  out.bz = cat.pos.z + (-s.bx * sin + bz * cos) * k;
  out.r = s.r * k;
  out.y0 = cat.pos.y;
  out.y1 = cat.pos.y + s.top * k;
  return out;
}

/** Half the body length plus its radius, for quick distance culling. */
export function catReach(cat) {
  const k = (cat.genome && cat.genome.size) || 1;
  return 0.42 * k;
}

const _c = { x: 0, z: 0, s: 0, t: 0 };

/**
 * Closest points between segments P(s) = A + s (B - A) and Q(t) = C + t (D - C), s and t in [0, 1].
 * Writes { s, t } into out and returns the squared distance between the two points.
 */
export function segSegDistSq(ax, az, bx, bz, cx, cz, dx, dz, out = _c) {
  const ux = bx - ax;
  const uz = bz - az;
  const vx = dx - cx;
  const vz = dz - cz;
  const wx = ax - cx;
  const wz = az - cz;
  const a = ux * ux + uz * uz;
  const b = ux * vx + uz * vz;
  const c = vx * vx + vz * vz;
  const d = ux * wx + uz * wz;
  const e = vx * wx + vz * wz;
  let s;
  let t;
  if (a < 1e-9 && c < 1e-9) {
    s = 0;
    t = 0;
  } else if (a < 1e-9) {
    s = 0;
    t = clamp01(e / c);
  } else if (c < 1e-9) {
    t = 0;
    s = clamp01(-d / a);
  } else {
    const den = a * c - b * b;
    s = den > 1e-9 ? clamp01((b * e - c * d) / den) : 0;
    t = (b * s + e) / c;
    if (t < 0) {
      t = 0;
      s = clamp01(-d / a);
    } else if (t > 1) {
      t = 1;
      s = clamp01((b - d) / a);
    }
  }
  const px = ax + ux * s - (cx + vx * t);
  const pz = az + uz * s - (cz + vz * t);
  out.s = s;
  out.t = t;
  return px * px + pz * pz;
}

/**
 * Closest point on the segment A-B to the point P. Writes { x, z, s } into out and returns the squared distance.
 */
export function pointSegDistSq(px, pz, ax, az, bx, bz, out = _c) {
  const ux = bx - ax;
  const uz = bz - az;
  const a = ux * ux + uz * uz;
  const s = a < 1e-9 ? 0 : clamp01(((px - ax) * ux + (pz - az) * uz) / a);
  out.x = ax + ux * s;
  out.z = az + uz * s;
  out.s = s;
  const dx = px - out.x;
  const dz = pz - out.z;
  return dx * dx + dz * dz;
}

function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
