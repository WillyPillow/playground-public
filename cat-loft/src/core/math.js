// Small math helpers shared by the simulation and the view. No dependencies.

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, x) => (a === b ? 0 : (x - a) / (b - a));
export const remap = (x, a, b, c, d) => lerp(c, d, clamp01(invLerp(a, b, x)));
export const smoothstep = (a, b, x) => {
  const t = clamp01(invLerp(a, b, x));
  return t * t * (3 - 2 * t);
};
export const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
export const easeOutCubic = (t) => 1 - (1 - t) ** 3;
export const easeOutBack = (t) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};

/** Frame-rate independent smoothing: moves `current` toward `target`; `rate` is roughly 1/seconds. */
export const damp = (current, target, rate, dt) => current + (target - current) * (1 - Math.exp(-rate * dt));

/** Wraps an angle to (-PI, PI]. */
export const wrapAngle = (a) => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};
/** Shortest signed difference from angle a to angle b. */
export const angleDelta = (a, b) => wrapAngle(b - a);
export const dampAngle = (current, target, rate, dt) => current + angleDelta(current, target) * (1 - Math.exp(-rate * dt));
/** Turns `current` toward `target` by at most `maxStep` radians. */
export const turnToward = (current, target, maxStep) => {
  const d = angleDelta(current, target);
  return Math.abs(d) <= maxStep ? target : current + Math.sign(d) * maxStep;
};

export const dist2D = (ax, az, bx, bz) => Math.hypot(bx - ax, bz - az);
export const distSq2D = (ax, az, bx, bz) => (bx - ax) ** 2 + (bz - az) ** 2;

/** Yaw (rotation about +Y) whose forward vector (sin yaw, 0, cos yaw) points from a to b. */
export const yawTo = (ax, az, bx, bz) => Math.atan2(bx - ax, bz - az);

/**
 * Critically damped spring step. Mutates and returns `state` = { x, v }.
 * `halflife` is the time in seconds to cover half the remaining distance.
 */
export function springStep(state, target, halflife, dt) {
  const y = (4 * Math.LN2) / Math.max(halflife, 1e-5) / 2;
  const j0 = state.x - target;
  const j1 = state.v + j0 * y;
  const e = Math.exp(-y * dt);
  state.x = e * (j0 + j1 * dt) + target;
  state.v = e * (state.v - j1 * y * dt);
  return state;
}

/** True when every listed number is finite; handy for guarding against NaN creeping into the sim. */
export const allFinite = (...xs) => xs.every(Number.isFinite);
