// The nine postures as data. A posture is a flat vector of rig controls (spine points, paw targets,
// head carriage, tail arrangement ...) in the cat's root space, for a size-1 cat. The body blends
// between these vectors with springs, then layers gait, actions and reactions on top.
//
// Root space: metres, +Y up, +Z forward, +X the cat's left, origin on the ground under the body.

const layout = {};
let size = 0;
const field = (name, n = 1) => {
  layout[name] = size;
  size += n;
};

field('pelvis', 3); //   hip centre
field('chest', 3); //    shoulder centre
field('rump', 3); //     rearmost point of the body, as an offset from the pelvis
field('arch'); //        mid-spine offset toward the back (dorsal)
field('bend'); //        mid-spine offset toward root +X
field('rollP'); //       roll of the hindquarters about the spine (positive = back toward -X)
field('rollC'); //       roll of the forequarters
field('head', 3); //     head centre as an offset from the chest (root axes)
field('neck', 3); //     nudge of the neck control point
field('headPitch'); //   + = nose up
field('headYaw'); //     + = toward +X
field('headRoll'); //    + = crown toward -X
field('pawFL', 3); //    paw targets: x, height of the sole above the ground, z
field('pawFR', 3);
field('pawHL', 3);
field('pawHR', 3);
field('footFL', 3); //   direction from the wrist / hock to the paw
field('footFR', 3);
field('footHL', 3);
field('footHR', 3);
field('riseP'); //       how much of the leg-length difference lifts the pelvis ...
field('riseC'); //       ... and the chest
field('tuckF'); //       0..1 front legs folded away under the body (drawn slimmer so they hide)
field('tuckH');
field('wide'); //        lateral spread of the torso when it rests on the floor
field('sag'); //         belly fullness
field('elbowOut'); //    how far the elbows / knees turn outward
field('kneeOut');
field('tailYaw0'); //    tail heading at the root, from straight back toward +X
field('tailYawCurl'); // total change of heading along the tail
field('tailEl0'); //     elevation at the root
field('tailElCurl'); //  total change of elevation along the tail
field('tailFree'); //    0 = the tail lies on the floor, 1 = free to be carried in the air
field('mobile'); //      1 where the legs can step (stand, crouch)

export const F = Object.freeze(layout);
export const FIELD_COUNT = size;

export const K = 1.3;
const LENGTHS = ['pelvis', 'chest', 'rump', 'arch', 'bend', 'head', 'neck', 'pawFL', 'pawFR', 'pawHL', 'pawHR'];

const STAND = {
  pelvis: [0, 0.172, -0.112],
  chest: [0, 0.174, 0.092],
  rump: [0, 0.006, -0.08],
  arch: 0.005,
  bend: 0,
  rollP: 0,
  rollC: 0,
  head: [0, 0.09, 0.106],
  neck: [0, 0, 0],
  headPitch: 0,
  headYaw: 0,
  headRoll: 0,
  pawF: [0.046, 0, 0.102],
  pawH: [0.052, 0, -0.13],
  footF: [0, -0.86, 0.5],
  footH: [0, -0.9, 0.43],
  riseP: 1,
  riseC: 1,
  tuckF: 0,
  tuckH: 0,
  wide: 1,
  sag: 1,
  elbowOut: 0.15,
  kneeOut: 0.25,
  tailYaw0: 0,
  tailYawCurl: 0,
  tailEl0: -0.55,
  tailElCurl: 0.95,
  tailFree: 1,
  mobile: 1,
};

// Each entry lists only what differs from the stand. pawF / pawH / footF / footH are mirrored to both
// sides; pawFL, pawFR ... set one side explicitly for the asymmetric postures.
const DEFS = {
  stand: {},
  sit: {
    pelvis: [0, 0.064, -0.074],
    chest: [0, 0.188, 0.036],
    rump: [0, -0.012, -0.064],
    arch: 0.022,
    head: [0, 0.104, 0.058],
    pawF: [0.04, 0, 0.086],
    pawH: [0.088, 0, 0.012],
    footH: [0.06, -0.15, 0.98],
    riseP: 0,
    riseC: 0.7,
    sag: 1.12,
    kneeOut: 0.55,
    tailYaw0: 1.5,
    tailYawCurl: 2.25,
    tailEl0: -0.3,
    tailElCurl: 0,
    tailFree: 0.55,
    mobile: 0,
  },
  loaf: {
    pelvis: [0, 0.058, -0.092],
    chest: [0, 0.066, 0.07],
    rump: [0, -0.004, -0.072],
    arch: 0.016,
    head: [0, 0.102, 0.072],
    pawF: [0.022, 0, 0.07],
    footF: [-0.7, -0.05, -0.4],
    pawH: [0.05, 0, -0.04],
    footH: [0.05, -0.1, 0.99],
    riseP: 0,
    riseC: 0,
    tuckF: 1,
    tuckH: 1,
    wide: 1.14,
    sag: 1.05,
    kneeOut: 0.5,
    tailYaw0: 1.5,
    tailYawCurl: 1.9,
    tailEl0: -0.3,
    tailElCurl: 0,
    tailFree: 0.3,
    mobile: 0,
  },
  sphinx: {
    pelvis: [0, 0.06, -0.1],
    chest: [0, 0.084, 0.062],
    rump: [0, -0.004, -0.074],
    arch: 0.01,
    head: [0, 0.112, 0.068],
    pawF: [0.046, 0, 0.2],
    footF: [0, -0.12, 0.99],
    pawH: [0.074, 0, -0.035],
    footH: [0.05, -0.1, 0.99],
    riseP: 0,
    riseC: 0,
    tuckH: 0.4,
    wide: 1.08,
    kneeOut: 0.5,
    tailYaw0: 0.5,
    tailYawCurl: 1.3,
    tailEl0: -0.3,
    tailElCurl: 0,
    tailFree: 0.3,
    mobile: 0,
  },
  side: {
    pelvis: [-0.02, 0.056, -0.105],
    chest: [-0.012, 0.058, 0.088],
    rump: [-0.004, 0, -0.078],
    arch: 0.002,
    rollP: 1.45,
    rollC: 1.4,
    head: [0.006, 0.002, 0.124],
    headPitch: 0.12,
    headRoll: 1.15,
    pawFL: [0.118, 0.04, 0.088],
    pawFR: [0.126, 0, 0.13],
    footFL: [0.9, -0.1, 0.42],
    footFR: [0.88, -0.05, 0.47],
    pawHL: [0.13, 0.04, -0.132],
    pawHR: [0.138, 0, -0.084],
    footHL: [0.85, 0, 0.5],
    footHR: [0.8, 0, 0.6],
    riseP: 0,
    riseC: 0,
    tailYaw0: 0.15,
    tailYawCurl: 0.8,
    tailEl0: -0.3,
    tailElCurl: 0,
    tailFree: 0,
    mobile: 0,
  },
  curl: {
    pelvis: [-0.026, 0.058, -0.07],
    chest: [-0.03, 0.06, 0.068],
    rump: [0.058, -0.004, 0.006],
    arch: 0,
    bend: -0.05,
    rollP: 0.5,
    rollC: 0.45,
    head: [0.1, -0.008, -0.044],
    neck: [0.016, 0, 0.028],
    headPitch: -0.12,
    headYaw: 2.9,
    headRoll: -0.3,
    pawFL: [0.02, 0, 0.035],
    pawFR: [0.0, 0, 0.045],
    pawHL: [0.02, 0, -0.03],
    pawHR: [0.0, 0, -0.04],
    footF: [0.3, -0.1, -0.9],
    footH: [0.3, -0.1, 0.9],
    riseP: 0,
    riseC: 0,
    tuckF: 1,
    tuckH: 1,
    tailYaw0: 1.05,
    tailYawCurl: 2.7,
    tailEl0: -0.3,
    tailElCurl: 0,
    tailFree: 0,
    mobile: 0,
  },
  crouch: {
    pelvis: [0, 0.124, -0.104],
    chest: [0, 0.112, 0.088],
    arch: 0.004,
    head: [0, 0.058, 0.122],
    headPitch: 0.1,
    pawF: [0.052, 0, 0.126],
    pawH: [0.07, 0, -0.112],
    footH: [0, -0.6, 0.8],
    riseP: 0.5,
    riseC: 0.4,
    elbowOut: 0.5,
    kneeOut: 0.6,
    tailEl0: -0.38,
    tailElCurl: 0.3,
  },
  belly: {
    pelvis: [0, 0.058, -0.1],
    chest: [0.004, 0.06, 0.088],
    arch: -0.004,
    rollP: 2.95,
    rollC: 2.75,
    head: [0.004, 0, 0.122],
    headPitch: 0.15,
    headRoll: 2.3,
    pawFL: [-0.058, 0.15, 0.118],
    pawFR: [0.05, 0.17, 0.13],
    footFL: [0.1, -0.3, 0.95],
    footFR: [-0.1, -0.25, 0.96],
    pawHL: [-0.09, 0.14, -0.13],
    pawHR: [0.08, 0.16, -0.15],
    footHL: [-0.2, 0.5, -0.84],
    footHR: [0.2, 0.55, -0.8],
    riseP: 0,
    riseC: 0,
    tailYaw0: -0.4,
    tailYawCurl: -0.8,
    tailEl0: -0.3,
    tailElCurl: 0,
    tailFree: 0,
    mobile: 0,
  },
  rear: {
    pelvis: [0, 0.122, -0.055],
    chest: [0, 0.288, 0.012],
    rump: [0, -0.06, -0.035],
    arch: 0.008,
    head: [0, 0.112, 0.052],
    headPitch: 0.3,
    pawF: [0.045, 0.26, 0.125],
    footF: [0, -0.8, 0.6],
    pawH: [0.062, 0, -0.03],
    footH: [0.08, -0.2, 0.97],
    riseP: 0.3,
    riseC: 0.3,
    tailYaw0: 0.2,
    tailYawCurl: 0.6,
    tailEl0: -0.9,
    tailElCurl: 0.6,
    tailFree: 0.4,
    mobile: 0,
  },
};

function toVector(def) {
  const merged = { ...STAND, ...def };
  const v = new Float32Array(FIELD_COUNT);
  const put = (name, value) => {
    if (typeof value === 'number') v[F[name]] = value;
    else for (let i = 0; i < value.length; i++) v[F[name] + i] = value[i];
  };
  const mirrored = { pawF: ['pawFL', 'pawFR'], pawH: ['pawHL', 'pawHR'], footF: ['footFL', 'footFR'], footH: ['footHL', 'footHR'] };
  for (const [name, value] of Object.entries(merged)) {
    if (mirrored[name]) {
      put(mirrored[name][0], value);
      put(mirrored[name][1], [-value[0], value[1], value[2]]);
    }
  }
  for (const [name, value] of Object.entries(merged)) if (!mirrored[name]) put(name, value);
  // The numbers above were written for a 0.46 m cat; the contract's size-1 cat is 0.60 m.
  for (const name of LENGTHS) for (let i = 0; i < (name === 'arch' || name === 'bend' ? 1 : 3); i++) v[F[name] + i] *= K;
  return v;
}

/** @type {Record<import('../../sim/types.js').Posture, Float32Array>} */
export const POSTURE_VECTORS = Object.freeze(Object.fromEntries(Object.entries(DEFS).map(([name, def]) => [name, toVector(def)])));

/** Seconds a blend into each posture takes to settle (the springs are tuned from this). */
export const POSTURE_SETTLE = Object.freeze({ stand: 0.5, sit: 0.5, loaf: 0.55, sphinx: 0.55, side: 0.85, curl: 0.9, crouch: 0.4, belly: 0.85, rear: 0.5 });
