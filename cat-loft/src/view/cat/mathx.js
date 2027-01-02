// Numeric helpers for the cat body: easing, envelopes, hashing and smooth noise.
// Everything here is pure and allocation-free, so it is safe to call from update().

export const TAU = Math.PI * 2;

export const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a, b, t) => a + (b - a) * t;

/** Smoothstep from 0 at `a` to 1 at `b` (works for a > b as well). */
export const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Frame-rate independent exponential approach. `rate` is roughly 1 / seconds. */
export const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

/** Trapezoid envelope: 0 before a, 1 between b and c, 0 after d, with smooth shoulders. */
export const envelope = (t, a, b, c, d) => smooth(a, b, t) * (1 - smooth(c, d, t));

/** Wraps an angle to (-PI, PI]. */
export const wrapAngle = (a) => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};

/** Integer hash -> [0, 1). */
export function hash1(n) {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Lattice hash -> [0, 1). */
export const hash3 = (x, y, z, seed) =>
  hash1((Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791) ^ Math.imul(seed, 0x9e3779b1)) | 0);

/** Smooth 1D value noise in [-1, 1]; stateless, so idle motion built on it is deterministic in time. */
export function noise1(x, seed) {
  const i = Math.floor(x);
  const f = x - i;
  const a = hash1(Math.imul(i, 0x27d4eb2d) ^ seed);
  const b = hash1(Math.imul(i + 1, 0x27d4eb2d) ^ seed);
  return (a + (b - a) * f * f * (3 - 2 * f)) * 2 - 1;
}

/** Smooth 3D value noise in [0, 1]. */
export function noise3(x, y, z, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  let fx = x - ix;
  let fy = y - iy;
  let fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  fz = fz * fz * (3 - 2 * fz);
  const c000 = hash3(ix, iy, iz, seed);
  const c100 = hash3(ix + 1, iy, iz, seed);
  const c010 = hash3(ix, iy + 1, iz, seed);
  const c110 = hash3(ix + 1, iy + 1, iz, seed);
  const c001 = hash3(ix, iy, iz + 1, seed);
  const c101 = hash3(ix + 1, iy, iz + 1, seed);
  const c011 = hash3(ix, iy + 1, iz + 1, seed);
  const c111 = hash3(ix + 1, iy + 1, iz + 1, seed);
  const x00 = c000 + (c100 - c000) * fx;
  const x10 = c010 + (c110 - c010) * fx;
  const x01 = c001 + (c101 - c001) * fx;
  const x11 = c011 + (c111 - c011) * fx;
  const y0 = x00 + (x10 - x00) * fy;
  const y1 = x01 + (x11 - x01) * fy;
  return y0 + (y1 - y0) * fz;
}

/** Two octaves of noise3, in [0, 1]. */
export const fbm3 = (x, y, z, seed) => noise3(x, y, z, seed) * 0.67 + noise3(x * 2.1, y * 2.1, z * 2.1, seed + 17) * 0.33;
