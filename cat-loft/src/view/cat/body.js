// The cat body: procedural model and procedural animation behind the CatBody contract (src/sim/types.js).
//
// Construction: a hybrid. Torso + neck, the four legs and the tail are lofted tubes (loft.js) rebuilt
// on the CPU every frame from a small solved skeleton - one supple, seam-free skin in one draw call.
// The head, ears, eyes, nose / whiskers and mouth are rigid sculpted meshes (head.js) carried on the
// end of the neck. The coat is a 3D pattern function baked into a per-cat atlas (coat.js).
//
// Animation: the posture is a flat vector of rig controls (postures.js) blended with critically damped
// springs; gait, jump, actions, petting and idle life are layered on a working copy of that vector,
// then the skeleton is solved (two-bone IK per leg, a heading / elevation chain for the tail).
//
// Nothing here is shared between cats: every geometry, material and texture belongs to one body and
// is freed by dispose(). There are no module-level caches, only preallocated scratch space.
import * as THREE from 'three';
import { Tube, ringLayout, buildSkin } from './loft.js';
import { F, FIELD_COUNT, POSTURE_VECTORS, POSTURE_SETTLE } from './postures.js';
import { TAU, clamp, clamp01, lerp, smooth, damp, envelope, hash1, noise1 } from './mathx.js';
import { ATLAS, PART, makeCoatFn, createAtlas, putTexel } from './coat.js';
import { HEAD, EYE, headPoint, buildHeadGeometry, buildEarGeometry, buildEyeGeometry, createEyeMaterial, buildFaceGeometry, buildBlobGeometry } from './head.js';

const TAIL_N = 9;

// Tail carriage per mood: elevation at the root, change of elevation along the tail, extra curl in the
// last third, sway amplitude and frequency (Hz), tip flick, puff.
const TAIL = {
  neutral: [-0.55, 0.95, 0, 0.12, 0.35, 0, 0],
  up: [1.38, 0.05, 0.7, 0.04, 0.5, 0, 0],
  question: [1.38, 0, 3.0, 0.05, 0.5, 0, 0],
  low: [-1.0, 0.3, 0, 0.05, 0.3, 0, 0],
  tucked: [-1.2, -1.75, 0, 0, 0.3, 0, 0],
  puffed: [1.05, -1.5, 0, 0.05, 2.2, 0, 1],
  swish: [-0.3, 0.5, 0, 0.75, 0.7, 0, 0],
  lash: [-0.15, 0.4, 0, 0.9, 2.6, 0, 0],
  twitch: [-0.55, 0.95, 0, 0.04, 0.35, 1, 0],
};

// Ear set per mood for the LEFT ear: pitch (+ = tip forward), yaw (+ = opening turned outward), roll (+ = tip outward), height scale.
const EARS = {
  neutral: [0.05, 0.3, 0.3, 1],
  forward: [0.22, 0.02, 0.14, 1.08],
  side: [-0.18, 0.6, 0.85, 0.94],
  back: [-0.5, 1.15, 0.6, 0.95],
  flat: [-0.62, 1.2, 1.2, 0.85],
};

// Overlay channels written by actions and reactions, smoothed before use so nothing pops.
const HX = 0, HY = 1, HZ = 2, HP = 3, HW = 4, HR = 5, CX = 6, CY = 7, CZ = 8, PX = 9, PY = 10, PZ = 11, ARCH = 12, MOUTH = 13, EYEC = 14, EARF = 15, TONG = 16, PUFF = 17, EARB = 18, ROLL = 19, TONGX = 20, PAW0 = 21, OV_N = 37;

const PAW_FIELD = [F.pawFL, F.pawFR, F.pawHL, F.pawHR];
const FOOT_FIELD = [F.footFL, F.footFR, F.footHL, F.footHR];

const _col = [0, 0, 0];
const _p = new Float32Array(3);
const _v3 = new THREE.Vector3();

/**
 * @param {import('../../sim/types.js').CatGenome} genome
 * @returns {import('../../sim/types.js').CatBody}
 */
export function createCatBody(genome) {
  const S = genome.size;
  const chonk = genome.chonk;
  const fluff = genome.fluff;
  const legK = genome.legLength;
  const seed = ((genome.seed | 0) * 2654435761) | 0;
  const rnd = (i) => hash1(seed + i * 977);

  const root = new THREE.Group();
  root.name = `cat:${genome.id}`;
  const rig = new THREE.Group();
  rig.scale.setScalar(S);
  root.add(rig);

  // ------------------------------------------------------------------------------------- skin
  const torso = new Tube(6, ringLayout(6, 5, { len: 0.92, rings: 5 }, null), 18);
  const legs = [0, 1, 2, 3].map(() => {
    const t = new Tube(5, ringLayout(5, 4, { len: 0.55, rings: 4 }, { len: 0.85, rings: 4 }), 12);
    t.up[0] = 0;
    t.up[1] = 0;
    t.up[2] = 1;
    return t;
  });
  const tail = new Tube(TAIL_N, ringLayout(TAIL_N, 2, null, { len: 0.6, rings: 3 }), 8);
  tail.up[0] = 0;
  tail.up[1] = 0.3;
  tail.up[2] = 1;
  const parts = [
    { tube: torso, rect: ATLAS.torso },
    { tube: legs[0], rect: ATLAS.legs[0] },
    { tube: legs[1], rect: ATLAS.legs[1] },
    { tube: legs[2], rect: ATLAS.legs[2] },
    { tube: legs[3], rect: ATLAS.legs[3] },
    { tube: tail, rect: ATLAS.tail },
  ];
  const { geometry: skinGeo, faceTube } = buildSkin(parts, ATLAS.W, ATLAS.H);
  skinGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.25, 0), 1.2);
  const posAttr = skinGeo.getAttribute('position');
  const norAttr = skinGeo.getAttribute('normal');
  const atlas = createAtlas();
  const furMat = new THREE.MeshStandardMaterial({ map: atlas.texture, roughness: 0.88, metalness: 0 });
  const bitsMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0 });
  const geometries = [skinGeo];
  const addMesh = (geo, mat, zone, parent) => {
    if (geo !== skinGeo) geometries.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.userData.zone = zone;
    parent.add(m);
    return m;
  };
  const skin = addMesh(skinGeo, furMat, 'back', rig);

  // ------------------------------------------------------------------------------------- head
  const head = new THREE.Group();
  head.rotation.order = 'YXZ';
  rig.add(head);
  const headMesh = addMesh(buildHeadGeometry(fluff, ATLAS.head, ATLAS.W, ATLAS.H), furMat, 'head', head);
  const earPos = [headPoint(1.12, 0.74, fluff, [0, 0, 0]), headPoint(-1.12, 0.74, fluff, [0, 0, 0])];
  const ears = [0, 1].map((k) => {
    const e = addMesh(buildEarGeometry(genome.earSize, ATLAS.ears[k], ATLAS.W, ATLAS.H), furMat, 'head', head);
    e.position.set(earPos[k][0] * 0.9, earPos[k][1] * 0.86, earPos[k][2] - 0.012);
    e.rotation.order = 'YXZ';
    return e;
  });
  const coatFn = makeCoatFn(genome);
  const lidCols = [1, -1].map((sgn) => {
    const p = headPoint(sgn * EYE.lon, EYE.lat + 0.3, fluff, [0, 0, 0]);
    coatFn(_col, PART.head, p[0], p[1], p[2], 0);
    return new THREE.Color(_col[0], _col[1], _col[2]);
  });
  const eye = createEyeMaterial(genome.coat.eye, lidCols, atlas.texture);
  addMesh(buildEyeGeometry(fluff, ATLAS.head, ATLAS.W, ATLAS.H), eye.material, 'head', head);
  addMesh(buildFaceGeometry(fluff, genome.coat.nose, '#fffaf0'), bitsMat, 'head', head);
  const mouthAt = headPoint(0, -0.56, fluff, [0, 0, 0]);
  const noseAt = headPoint(0, -0.27, fluff, [0, 0, 0]);
  const mouth = addMesh(buildBlobGeometry('#4a1a24'), bitsMat, 'chin', head);
  const tongue = addMesh(buildBlobGeometry('#f08a98'), bitsMat, 'chin', head);
  mouth.visible = false;
  tongue.visible = false;
  mouth.position.set(0, mouthAt[1], mouthAt[2] - 0.02);
  tongue.position.copy(mouth.position);
  mouth.scale.setScalar(0.004); // unit blobs: keep them tiny while hidden so bounding boxes stay honest
  tongue.scale.setScalar(0.004);

  // ------------------------------------------------------------------------------------- proportions
  const girth = 0.9 + 0.3 * chonk + 0.05 * fluff;
  const fur = 0.012 * fluff;
  // torso control radii: side, top, bottom
  const TR = [
    [0.064, 0.064, 0.068],
    [0.08, 0.078, 0.082],
    [0.084, 0.075, 0.09],
    [0.078, 0.078, 0.086],
    [0.062, 0.06, 0.062],
    [0.05, 0.05, 0.05],
  ].map((r, i) => r.map((v, jj) => v * (i < 4 ? girth * (i === 2 && jj === 2 ? 1 + 0.12 * chonk : 1) : 0.96 + 0.1 * chonk) + fur));
  const legW = 0.95 + 0.14 * chonk;
  const LEG_R = [
    [0.041 * legW + fur, 0.031 * legW + fur * 0.6, 0.0255 + fur * 0.4, 0.035, 0.028], // front: shoulder, elbow, wrist, paw, toe
    [0.058 * legW + fur, 0.036 * legW + fur * 0.6, 0.0235 + fur * 0.4, 0.035, 0.028], // hind: hip, knee, hock, paw, toe
  ];
  const L1 = [0.086 * legK, 0.088 * legK];
  const L2 = [0.082 * legK, 0.088 * legK];
  const FOOT = [0.036 * legK, 0.06 * legK];
  const legRise = (legK - 1) * 0.17;
  const tailLen = 0.4 * genome.tailLength;
  const tailR = 0.023 * (1 + 0.85 * fluff) + 0.002 * chonk;

  // ------------------------------------------------------------------------------------- state
  const cur = new Float32Array(FIELD_COUNT);
  const vel = new Float32Array(FIELD_COUNT);
  const W = new Float32Array(FIELD_COUNT);
  cur.set(POSTURE_VECTORS.stand);
  const ov = new Float32Array(OV_N);
  const os = new Float32Array(OV_N);
  const st = {
    init: false,
    phase: rnd(1),
    lookYaw: 0,
    lookPitch: 0,
    eyeX: 0,
    eyeY: 0,
    jPrep: 0,
    jAir: 0,
    jLand: 0,
    jPitch: 0,
    jRise: 0,
    pet: 0,
    petLike: 0,
    petX: 0,
    petZone: 0,
    lean: 0,
    wiggle: 0,
    speed: 0,
    turn: 0,
    tail: new Float32Array(7),
    tsx: 0,
    tsv: 0,
    ear: new Float32Array(8),
    eyeOpen: 1,
    pupil: 0.45,
    smile: 0,
    mouth: 0,
    purr: 0,
    asleep: 0,
    breath: rnd(2) * TAU,
  };
  st.tail.set(TAIL.neutral);
  st.ear.set(EARS.neutral, 0);
  st.ear.set(EARS.neutral, 4);
  const A = new Float32Array(30); // anchors in rig space
  const headBase = new Float32Array(3);

  // ------------------------------------------------------------------------------------- helpers
  /** Two-bone leg: writes the five control points of leg k. */
  function solveLeg(k, hx, hy, hz, px, py, pz, fx, fy, fz, polx, poly, polz, tuck) {
    const t = legs[k];
    const hind = k >= 2 ? 1 : 0;
    const l1 = L1[hind];
    const l2 = L2[hind];
    const R = LEG_R[hind];
    const fl = 1 / Math.sqrt(fx * fx + fy * fy + fz * fz + 1e-9);
    fx *= fl;
    fy *= fl;
    fz *= fl;
    const pawH = 0.024;
    let cx = px;
    let cy = py + pawH;
    let cz = pz;
    let wx = cx - fx * FOOT[hind];
    let wy = cy - fy * FOOT[hind];
    let wz = cz - fz * FOOT[hind];
    let dx = wx - hx;
    let dy = wy - hy;
    let dz = wz - hz;
    let d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9;
    const dmax = (l1 + l2) * 0.985;
    const dmin = Math.abs(l1 - l2) + 0.02;
    if (d > dmax || d < dmin) {
      const nd = d > dmax ? dmax : dmin;
      const s = nd / d;
      const sx = dx * s - dx;
      const sy = dy * s - dy;
      const sz = dz * s - dz;
      wx += sx;
      wy += sy;
      wz += sz;
      cx += sx;
      cy += sy;
      cz += sz;
      dx *= s;
      dy *= s;
      dz *= s;
      d = nd;
    }
    const ux = dx / d;
    const uy = dy / d;
    const uz = dz / d;
    const pd = polx * ux + poly * uy + polz * uz;
    let qx = polx - ux * pd;
    let qy = poly - uy * pd;
    let qz = polz - uz * pd;
    const ql = Math.sqrt(qx * qx + qy * qy + qz * qz);
    if (ql > 1e-5) {
      qx /= ql;
      qy /= ql;
      qz /= ql;
    } else {
      qx = 0;
      qy = 0;
      qz = hind ? 1 : -1;
    }
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    // A tightly folded leg keeps its joint closer in than the bone lengths say (the elbow or knee
    // sinks into the body's fur), or the lofted tube loops into a knot.
    const foldK = clamp01((0.78 - d / (l1 + l2)) / 0.4);
    const h = Math.sqrt(Math.max(0, l1 * l1 - a * a)) * (1 - 0.42 * foldK * (hind ? 0.75 : 1));
    t.px[0] = hx - ux * 0.03;
    t.py[0] = hy - uy * 0.03;
    t.pz[0] = hz - uz * 0.03;
    t.px[1] = hx + ux * a + qx * h;
    t.py[1] = hy + uy * a + qy * h;
    t.pz[1] = hz + uz * a + qz * h;
    t.px[2] = wx;
    t.py[2] = wy;
    t.pz[2] = wz;
    t.px[3] = cx;
    t.py[3] = cy;
    t.pz[3] = cz;
    // toes: the foot direction, flattened toward the horizontal
    let tx = fx;
    let ty = fy * 0.2;
    let tz = fz + 0.35 * Math.abs(fy);
    const tl = 0.03 / Math.sqrt(tx * tx + ty * ty + tz * tz);
    tx *= tl;
    ty *= tl;
    tz *= tl;
    t.px[4] = cx + tx;
    t.py[4] = cy + ty - 0.002;
    t.pz[4] = cz + tz;
    const slim = 1 - 0.8 * tuck;
    // a tightly folded leg is drawn slimmer at the joint, or it bunches into a knot
    const fold = clamp01((0.72 - d / (l1 + l2)) / 0.4);
    for (let i = 0; i < 5; i++) {
      const r = R[i] * (i === 0 ? 1 - 0.45 * tuck : slim) * (i === 1 ? 1 - 0.28 * fold : i === 0 ? 1 - 0.12 * fold : 1);
      t.ra[i] = i >= 3 ? r * 1.08 : r;
      t.rt[i] = i >= 3 ? r * 0.78 : i === 0 ? r * 1.1 : r;
      t.rb[i] = i >= 3 ? r * 0.72 : i === 0 ? r * 1.1 : r;
    }
  }

  /** World-space point to rig space (assumes root is only translated and yawed, as the contract says). */
  function toRig(p, out) {
    const dx = p.x - root.position.x;
    const dz = p.z - root.position.z;
    const yaw = root.rotation.y;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    out[0] = (dx * c - dz * s) / S;
    out[1] = (p.y - root.position.y) / S;
    out[2] = (dx * s + dz * c) / S;
    return out;
  }

  function setPaw(k, w, x, y, z) {
    const i = PAW0 + k * 4;
    // keep the reach sane: at most a leg length from the shoulder / hip
    const b = k < 2 ? F.chest : F.pelvis;
    const sx = W[b] + (k % 2 === 0 ? 0.05 : -0.05);
    const sy = W[b + 1] - 0.02;
    const sz = W[b + 2];
    const dx = x - sx;
    const dy = y - sy;
    const dz = z - sz;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9;
    const hind = k < 2 ? 0 : 1;
    const max = (L1[hind] + L2[hind] + FOOT[hind]) * 0.95;
    const s = d > max ? max / d : 1;
    ov[i] = w;
    ov[i + 1] = sx + dx * s;
    ov[i + 2] = Math.max(0, sy + dy * s);
    ov[i + 3] = sz + dz * s;
  }

  /** Moves the head (by at most `reach`) so that it sits `back` behind and `up` above the point. */
  function aimHead(x, y, z, w, back, up, reach) {
    const dx = x - headBase[0];
    const dy = y + up - headBase[1];
    const dz = z - back - headBase[2];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9;
    const s = d > reach ? reach / d : 1;
    ov[HX] += dx * s * w;
    ov[HY] += dy * s * w;
    ov[HZ] += dz * s * w;
  }

  // ------------------------------------------------------------------------------------- actions
  function applyAction(a, pose) {
    const name = a.name;
    const t = a.t || 0;
    const I = a.intensity ?? 1;
    const k = a.side === 'R' ? 1 : 0;
    const sx = k === 0 ? 1 : -1;
    const hasT = !!a.target;
    if (hasT) toRig(a.target, _p);
    const tx = _p[0];
    const ty = _p[1];
    const tz = _p[2];
    const posture = pose.posture;
    const cz = W[F.chest + 2];
    const cy = W[F.chest + 1];
    switch (name) {
      case 'groom': {
        const cyc = t % 3.4;
        const lick = 1 - smooth(1.7, 2.0, cyc) + smooth(3.2, 3.4, cyc);
        const wipe = 1 - lick;
        const u = clamp01((cyc - 1.9) / 1.3);
        const lift = smooth(0, 0.35, t) * I;
        const bob = Math.sin(t * TAU * 2.4);
        ov[HP] = (-0.5 * lick - 0.15 * wipe) * lift;
        ov[HW] = sx * 0.22 * lift;
        ov[HR] = -sx * 0.3 * wipe * lift;
        ov[HY] = (-0.035 + 0.006 * bob * lick) * lift;
        ov[HZ] = 0.012 * lift;
        ov[TONG] = lick * (0.6 + 0.4 * bob) * lift;
        ov[MOUTH] = 0.3 * lick * lift;
        ov[EYEC] = (0.35 + 0.45 * wipe) * lift;
        const hx = headBase[0];
        const hy = headBase[1] - 0.035;
        const hz = headBase[2];
        setPaw(k, lift, hx + sx * (0.028 + 0.045 * wipe), hy - 0.075 + wipe * (0.03 + 0.07 * Math.sin(u * Math.PI)) + 0.006 * bob * lick, hz + 0.075 - 0.02 * wipe * u);
        break;
      }
      case 'eat':
      case 'drink': {
        const w = smooth(0, 0.4, t) * I;
        const fx = hasT ? tx : 0;
        const fy = hasT ? ty : 0.02;
        const fz = hasT ? tz : cz + 0.2;
        const low = posture === 'stand' ? 0.07 : 0.02;
        ov[CY] = -low * w;
        ov[CZ] = 0.01 * w;
        headBase[1] -= low * w;
        aimHead(fx, fy, fz, w, 0.075, 0.075, 0.2);
        headBase[1] += low * w;
        ov[HP] = -0.8 * w;
        if (name === 'eat') {
          const ch = Math.sin(t * TAU * 3.1);
          ov[HY] += 0.006 * ch * w;
          ov[MOUTH] = (0.25 + 0.25 * ch) * w;
          ov[HP] += 0.05 * ch * w;
        } else {
          const lp = Math.sin(t * TAU * 4.2);
          ov[HY] += 0.003 * lp * w;
          ov[TONG] = (0.55 + 0.45 * lp) * w;
          ov[MOUTH] = 0.22 * w;
        }
        break;
      }
      case 'sniff': {
        const w = smooth(0, 0.35, t) * I;
        const fx = hasT ? tx : 0;
        const fy = hasT ? ty : cy - 0.05;
        const fz = hasT ? tz : cz + 0.3;
        const dx = fx - headBase[0];
        const dy = fy - headBase[1];
        const dz = fz - headBase[2];
        const dl = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-6;
        const reach = Math.min(0.1, Math.max(0, dl - 0.1));
        const wk = Math.sin(t * TAU * 6.5);
        ov[HX] = (dx / dl) * reach * w;
        ov[HY] = ((dy / dl) * reach + 0.0025 * wk) * w;
        ov[HZ] = (dz / dl) * reach * w;
        ov[HP] = (clamp(Math.asin(clamp(dy / dl, -1, 1)), -0.8, 0.6) * 0.8 + 0.035 * wk) * w;
        ov[HW] = clamp(Math.atan2(dx, Math.max(0.02, dz)), -0.9, 0.9) * 0.8 * w;
        ov[CZ] = 0.015 * w;
        ov[CY] = -0.012 * w;
        break;
      }
      case 'knead': {
        const w = smooth(0, 0.3, t) * I;
        for (let i = 0; i < 2; i++) {
          const s = Math.sin(t * TAU * 1.5 + i * Math.PI);
          const up = Math.max(0, s);
          setPaw(i, w, W[PAW_FIELD[i]] + (i === 0 ? 0.006 : -0.006) * up, W[PAW_FIELD[i] + 1] + 0.038 * up, W[PAW_FIELD[i] + 2] + 0.012 * up);
        }
        const sw = Math.sin(t * TAU * 1.5);
        ov[CX] = -0.008 * sw * w;
        ov[CY] = -0.008 * w + 0.003 * Math.abs(sw) * w;
        ov[HP] = -0.18 * w;
        ov[EYEC] = 0.45 * w;
        ov[ROLL] = 0.03 * sw * w;
        break;
      }
      case 'scratch': {
        const w = smooth(0, 0.3, t) * I;
        const up = posture === 'rear';
        for (let i = 0; i < 2; i++) {
          const ph = (t * 2.1 + i * 0.5) % 1;
          const rake = ph < 0.7 ? ph / 0.7 : 1 - (ph - 0.7) / 0.3; // slow pull down, quick return
          const side = i === 0 ? 0.045 : -0.045;
          if (up) {
            const fx = (hasT ? tx : 0) + side;
            const fy = (hasT ? ty : 0.5) + 0.05;
            const fz = (hasT ? tz : cz + 0.2) - 0.03;
            setPaw(i, w, fx, fy - 0.11 * rake, fz - (ph >= 0.7 ? 0.025 : 0));
          } else {
            setPaw(i, w, W[PAW_FIELD[i]], ph >= 0.7 ? 0.03 : 0, W[PAW_FIELD[i] + 2] + 0.1 - 0.08 * rake);
          }
        }
        if (!up) {
          ov[CY] = -0.075 * w;
          ov[CZ] = 0.02 * w;
          ov[PY] = 0.012 * w;
          ov[HP] = 0.25 * w;
        } else {
          ov[CZ] = 0.01 * w;
          ov[HP] = 0.1 * w;
        }
        ov[ROLL] = 0.04 * Math.sin(t * TAU * 2.1) * w;
        break;
      }
      case 'chatter': {
        const w = smooth(0, 0.2, t) * I;
        const q = Math.sin(t * TAU * 11);
        ov[MOUTH] = (0.2 + 0.16 * q) * w;
        ov[HY] = 0.002 * q * w;
        ov[HZ] = 0.012 * w;
        ov[HP] = 0.02 * q * w;
        break;
      }
      case 'kick': {
        const w = smooth(0, 0.2, t) * I;
        for (let i = 2; i < 4; i++) {
          const s = Math.sin(t * TAU * 5.5 + i * Math.PI);
          setPaw(i, w, W[PAW_FIELD[i]] * 0.8, W[PAW_FIELD[i] + 1] + 0.02 + 0.02 * s, W[PAW_FIELD[i] + 2] + 0.07 + 0.06 * s);
        }
        const mx = (W[F.pawFL] + W[F.pawFR]) * 0.5;
        const my = (W[F.pawFL + 1] + W[F.pawFR + 1]) * 0.5;
        const mz = (W[F.pawFL + 2] + W[F.pawFR + 2]) * 0.5;
        for (let i = 0; i < 2; i++) setPaw(i, w, lerp(W[PAW_FIELD[i]], mx, 0.6), lerp(W[PAW_FIELD[i] + 1], my, 0.6), mz - 0.03);
        ov[HP] = -0.35 * w;
        ov[HZ] = -0.01 * w;
        ov[MOUTH] = 0.35 * w;
        ov[ARCH] = 0.012 * w;
        break;
      }
      case 'bat':
      case 'tap': {
        const e = (name === 'bat' ? Math.pow(Math.sin(Math.PI * clamp01(t)), 0.8) : envelope(t, 0, 0.32, 0.62, 1)) * I;
        const fx = hasT ? tx : sx * 0.07;
        const fy = hasT ? ty : cy - 0.05;
        const fz = (hasT ? tz : cz + 0.2) + (name === 'tap' ? 0.035 * smooth(0.32, 0.6, t) : 0);
        setPaw(k, clamp01(e * 1.25), fx, fy, fz);
        ov[CX] = -sx * 0.012 * e;
        ov[ROLL] = sx * 0.05 * e;
        ov[HP] = clamp((fy - headBase[1]) * 1.2, -0.5, 0.4) * e;
        ov[HW] = clamp(fx * 2, -0.4, 0.4) * e;
        if (posture === 'stand' || posture === 'crouch') ov[CY] = -0.012 * e;
        break;
      }
      case 'headbutt': {
        const e = envelope(t, 0, 0.35, 0.7, 1) * I;
        const fx = hasT ? tx : 0;
        const fy = hasT ? ty : headBase[1] + 0.02;
        const fz = hasT ? tz : headBase[2] + 0.2;
        aimHead(fx, fy - 0.02, fz, e, 0.08, 0, 0.11);
        ov[HP] = -0.45 * e;
        ov[HR] = (fx >= headBase[0] ? -1 : 1) * 0.35 * e * (0.6 + 0.4 * Math.sin(t * 9));
        ov[EYEC] = 0.8 * e;
        ov[CZ] = 0.03 * e;
        ov[PZ] = 0.015 * e;
        break;
      }
      case 'stretch': {
        const b1 = envelope(t, 0, 0.14, 0.36, 0.5) * I;
        const b2 = envelope(t, 0.5, 0.64, 0.86, 1) * I;
        ov[CY] = -0.115 * b1 + 0.012 * b2;
        ov[CZ] = 0.03 * b1 + 0.075 * b2;
        ov[PY] = 0.028 * b1 - 0.035 * b2;
        ov[PZ] = -0.03 * b1 + 0.045 * b2;
        ov[HP] = 0.45 * b1 + 0.3 * b2;
        ov[HY] = 0.02 * b1 + 0.01 * b2;
        ov[ARCH] = -0.03 * b1 - 0.012 * b2;
        ov[EYEC] = 0.6 * Math.max(b1, b2);
        for (let i = 0; i < 2; i++) setPaw(i, b1, W[PAW_FIELD[i]], 0, W[PAW_FIELD[i] + 2] + 0.1);
        for (let i = 2; i < 4; i++) setPaw(i, b2, W[PAW_FIELD[i]], 0, W[PAW_FIELD[i] + 2] - 0.06);
        break;
      }
      case 'yawn': {
        const e = envelope(t, 0.08, 0.4, 0.66, 0.95) * I;
        ov[MOUTH] = e;
        ov[EYEC] = Math.min(1, e * 1.3);
        ov[HP] = 0.32 * e;
        ov[EARB] = 0.7 * e;
        ov[TONG] = 0.55 * e;
        ov[HY] = 0.006 * e;
        break;
      }
      case 'meow': {
        const e = envelope(t, 0.05, 0.3, 0.6, 0.95) * I;
        ov[MOUTH] = 0.75 * e;
        ov[HP] = 0.22 * e;
        ov[HY] = 0.006 * e;
        ov[EYEC] = 0.25 * e;
        break;
      }
      case 'shake': {
        const e = envelope(t, 0, 0.15, 0.75, 1) * I;
        const s = Math.sin(t * 0.7 * TAU * 9);
        ov[HR] = 0.6 * e * s;
        ov[HW] = 0.12 * e * Math.sin(t * 0.7 * TAU * 9 + 1.2);
        ov[ROLL] = 0.09 * e * Math.sin(t * 0.7 * TAU * 9 - 0.9);
        ov[EYEC] = 0.85 * e;
        ov[EARF] = 0.4 * e;
        break;
      }
      case 'startle': {
        const e = smooth(0, 0.1, t) * Math.pow(1 - clamp01(t), 1.2) * I * 1.3;
        ov[CY] = 0.03 * e;
        ov[PY] = 0.05 * e;
        ov[ARCH] = 0.045 * e;
        ov[PUFF] = Math.min(1, e * 1.5);
        ov[EARF] = Math.min(1, e * 1.5);
        ov[HZ] = -0.03 * e;
        ov[HY] = -0.015 * e;
        ov[CZ] = -0.02 * e;
        break;
      }
      case 'hiss': {
        const e = envelope(t, 0, 0.15, 0.78, 1) * I;
        ov[MOUTH] = 0.85 * e;
        ov[EARF] = e;
        ov[CZ] = -0.035 * e;
        ov[HZ] = -0.02 * e;
        ov[HY] = -0.012 * e;
        ov[HP] = 0.12 * e;
        ov[EYEC] = 0.3 * e;
        ov[ARCH] = 0.018 * e;
        ov[TONG] = 0.25 * e;
        break;
      }
      case 'lickLips': {
        const e = envelope(t, 0.05, 0.25, 0.7, 0.95) * I;
        ov[TONG] = e;
        ov[TONGX] = Math.sin(t * Math.PI * 2.2) * e;
        ov[MOUTH] = 0.22 * e;
        ov[EYEC] = 0.3 * e;
        break;
      }
      case 'slowBlink': {
        ov[EYEC] = envelope(t, 0.08, 0.42, 0.6, 0.95) * I;
        ov[HP] = -0.05 * ov[EYEC];
        break;
      }
      default:
        break;
    }
  }

  function setRingAnchor(slot, r, dir, frac, fwd) {
    const o = r * 3;
    const rad = dir > 0 ? torso.rr[o + 1] : torso.rr[o + 2];
    A[slot * 3] = torso.c[o] + torso.upv[o] * rad * frac * dir + torso.tan[o] * fwd;
    A[slot * 3 + 1] = Math.max(0.005, torso.c[o + 1] + torso.upv[o + 1] * rad * frac * dir + torso.tan[o + 1] * fwd);
    A[slot * 3 + 2] = torso.c[o + 2] + torso.upv[o + 2] * rad * frac * dir + torso.tan[o + 2] * fwd;
  }
  const ringBack = torso.ringAt(2.2);
  const ringRump = torso.ringAt(0.55);
  const ringChest = torso.ringAt(3.15);

  // ------------------------------------------------------------------------------------- update
  function update(dt, pose, env) {
    dt = dt > 0 ? (dt > 0.1 ? 0.1 : dt) : 0; // also swallows NaN
    const time = env?.time ?? 0;
    const reduced = env?.motion === 'reduced';
    const life = reduced ? 0.35 : 1;
    const target = POSTURE_VECTORS[pose.posture] ?? POSTURE_VECTORS.stand;
    const arousal = clamp01(pose.arousal ?? 0.4);

    // 1. posture blend: one critically damped spring per control
    if (!st.init) {
      st.init = true;
      cur.set(target);
    } else {
      const om = 6.6 / (POSTURE_SETTLE[pose.posture] ?? 0.5);
      const e = Math.exp(-om * dt);
      for (let i = 0; i < FIELD_COUNT; i++) {
        const d = cur[i] - target[i];
        const tmp = (vel[i] + om * d) * dt;
        cur[i] = target[i] + (d + tmp) * e;
        vel[i] = (vel[i] - om * tmp) * e;
      }
    }
    W.set(cur);
    const mobile = clamp01(W[F.mobile]);

    // slow-changing inputs
    st.speed = damp(st.speed, Math.max(0, pose.speed || 0) / S, 10, dt);
    st.turn = damp(st.turn, pose.turnRate || 0, 8, dt);
    st.lean = damp(st.lean, clamp(pose.lean || 0, -1, 1), 6, dt);
    st.wiggle = damp(st.wiggle, clamp01(pose.wiggle || 0), 10, dt);
    st.purr = damp(st.purr, clamp01(pose.purr || 0), 5, dt);
    st.asleep = damp(st.asleep, pose.asleep ? 1 : 0, 3, dt);
    const stalk = clamp01(pose.stalk || 0);
    const speed = st.speed * mobile;
    const moving = smooth(0.02, 0.18, speed);
    const calm = 1 - moving;

    // 2. idle life: breathing, weight shifts
    const breathRate = lerp(0.32, 0.75, arousal) * (1 - 0.45 * st.asleep) + moving * 0.8;
    st.breath += dt * breathRate * TAU;
    const breath = Math.sin(st.breath) * (1 + 0.8 * st.purr + 0.5 * st.asleep);
    const purrT = st.purr * Math.sin(time * 165) * 0.0009;
    const shift = noise1(time * 0.23 + rnd(3) * 50, seed) * calm * life * (0.3 + 0.7 * arousal);
    W[F.pelvis] += shift * 0.007;
    W[F.chest] -= shift * 0.003;
    W[F.chest + 1] += purrT;
    W[F.pelvis + 1] += purrT * 0.6;

    // 3. gait
    let gal = 0;
    let headSteadyY = 0;
    let tailSway = 0;
    if (moving > 0.001) {
      const wTrot = smooth(0.8, 1.15, speed);
      gal = smooth(1.9, 2.4, speed);
      let stride = lerp(lerp(0.2 + 0.24 * speed, 0.3 + 0.17 * speed, wTrot), 0.5 + 0.15 * speed, gal) * (0.6 + 0.4 * legK);
      stride *= 1 - 0.2 * stalk;
      st.phase += (speed / stride) * dt;
      st.phase -= Math.floor(st.phase);
      const phase = st.phase;
      const duty = lerp(lerp(0.64, 0.5, wTrot), 0.36, gal) + 0.1 * stalk * (1 - wTrot);
      const stance = stride * duty;
      const liftH = lerp(lerp(0.03, 0.045, wTrot), 0.06, gal) + 0.008 * stalk;
      for (let k = 0; k < 4; k++) {
        const off = k === 0 ? lerp(0.25, 0.5, wTrot) : k === 1 ? lerp(lerp(0.75, 1.0, wTrot), 0.62, gal) : k === 2 ? 0 : lerp(0.5, 0.1, gal);
        let u = phase + off;
        u -= Math.floor(u);
        let z;
        let y = 0;
        let sw = 0;
        if (u < duty) z = stance * (0.5 - u / duty);
        else {
          const v = (u - duty) / (1 - duty);
          const sv = v * v * (3 - 2 * v);
          z = stance * (-0.5 + sv);
          sw = Math.sin(Math.PI * v);
          y = sw * liftH * (k < 2 ? 1 : 0.85);
        }
        const pf = PAW_FIELD[k];
        W[pf + 2] += (z + (k < 2 ? 0.02 : -0.01) * gal) * moving;
        W[pf + 1] += y * moving;
        // the paw trails and tips toes-down while it swings forward
        const ff = FOOT_FIELD[k];
        W[ff + 2] -= sw * (k < 2 ? 0.7 : 0.45) * moving * (1 - 0.6 * stalk);
        W[ff + 1] -= sw * 0.2 * moving;
      }
      const p2 = phase * TAU;
      const bob = lerp(0.004, 0.011, wTrot) * (1 - gal) * Math.sin(2 * p2 + 0.6) * moving;
      const sway = (1 - wTrot) * Math.sin(p2 + 0.4) * moving;
      W[F.pelvis + 1] += bob + gal * (0.03 * Math.cos(p2 - 0.8 * TAU) + 0.012) * moving;
      W[F.chest + 1] += bob * 0.8 + gal * (0.026 * Math.cos(p2 - 0.3 * TAU) + 0.012) * moving;
      W[F.pelvis] += sway * 0.008;
      W[F.chest] -= sway * 0.005;
      W[F.rollP] += sway * 0.06;
      W[F.rollC] -= sway * 0.04;
      const flex = gal * Math.cos(p2 - 0.95 * TAU) * moving;
      W[F.arch] += 0.032 * flex + 0.004 * gal;
      W[F.pelvis + 2] += 0.035 * flex;
      W[F.chest + 2] -= 0.012 * flex;
      headSteadyY = -(bob * 0.75 + gal * 0.02 * Math.cos(p2 - 0.3 * TAU) * moving);
      W[F.head + 2] += 0.03 * gal * moving;
      W[F.head + 1] -= (0.03 * gal + 0.012 * wTrot) * moving;
      tailSway = (0.22 * (1 - wTrot) + 0.1) * Math.sin(p2 + Math.PI + 0.4) * moving * (1 - 0.6 * gal);
      // stalking: lower, flatter, head level
      W[F.pelvis + 1] -= 0.012 * stalk * moving;
      W[F.chest + 1] -= 0.004 * stalk * moving;
    }
    // bending into a turn
    const bendTurn = clamp(st.turn * 0.014, -0.045, 0.045) * moving;
    W[F.bend] -= bendTurn;
    W[F.head] += bendTurn * 0.8;
    W[F.headYaw] += clamp(st.turn * 0.12, -0.5, 0.5) * moving;
    W[F.rollC] -= clamp(st.turn * 0.03, -0.15, 0.15) * moving * (0.5 + gal);
    W[F.rollP] -= clamp(st.turn * 0.02, -0.1, 0.1) * moving * (0.5 + gal);

    // butt wiggle before a pounce
    if (st.wiggle > 0.002) {
      const wg = Math.sin(time * TAU * 4.6) * st.wiggle;
      W[F.pelvis] += wg * 0.016;
      W[F.pelvis + 1] += 0.012 * st.wiggle;
      W[F.rollP] += wg * 0.14;
      W[F.bend] += wg * 0.004;
      W[F.pawHL + 1] += Math.max(0, wg) * 0.012;
      W[F.pawHR + 1] += Math.max(0, -wg) * 0.012;
      W[F.chest + 1] -= 0.008 * st.wiggle;
    }

    // leaning (rubbing against something)
    W[F.pelvis] += st.lean * 0.03;
    W[F.chest] += st.lean * 0.035;
    W[F.rollP] -= st.lean * 0.14;
    W[F.rollC] -= st.lean * 0.16;
    W[F.headRoll] -= st.lean * 0.25;
    W[F.head] += st.lean * 0.012;

    // 4. jump
    const j = pose.jump;
    st.jPrep = damp(st.jPrep, j && j.phase === 'prep' ? 0.45 + 0.55 * clamp01(j.t) : 0, 18, dt);
    st.jAir = damp(st.jAir, j && j.phase === 'air' ? 1 : 0, 18, dt);
    st.jLand = damp(st.jLand, j && j.phase === 'land' ? Math.pow(1 - clamp01(j.t), 1.5) : 0, 22, dt);
    st.jPitch = damp(st.jPitch, j ? clamp(j.pitch || 0, -0.9, 0.9) : 0, 12, dt);
    st.jRise = damp(st.jRise, j && j.phase === 'air' ? clamp((j.vy || 0) / 2.2, -1, 1) : 0, 12, dt);
    if (st.jPrep > 0.002) {
      const c = st.jPrep;
      W[F.pelvis + 1] -= 0.075 * c;
      W[F.pelvis + 2] += 0.012 * c;
      W[F.chest + 1] -= 0.05 * c;
      W[F.chest + 2] -= 0.012 * c;
      W[F.headPitch] += 0.2 * c;
      W[F.head + 1] += 0.01 * c;
      W[F.arch] += 0.012 * c;
      W[F.tailEl0] -= 0.3 * c;
    }
    if (st.jLand > 0.002) {
      const c = st.jLand;
      W[F.chest + 1] -= 0.075 * c;
      W[F.pelvis + 1] -= 0.04 * c;
      W[F.head + 1] -= 0.012 * c;
      W[F.headPitch] += 0.15 * c;
      W[F.arch] += 0.01 * c;
      W[F.pawFL + 2] += 0.02 * c;
      W[F.pawFR + 2] += 0.02 * c;
    }
    if (st.jAir > 0.002) {
      const a = st.jAir;
      const up = clamp01(st.jRise);
      const dn = clamp01(-st.jRise);
      const tk = 1 - up - dn;
      const sp = Math.sin(st.jPitch);
      const half = (W[F.chest + 2] - W[F.pelvis + 2]) * 0.5;
      W[F.chest + 1] += (0.01 + sp * half) * a;
      W[F.pelvis + 1] += (0.01 - sp * half) * a;
      W[F.arch] += (0.03 * tk - 0.008 * up + 0.012 * dn) * a;
      W[F.pelvis + 2] += 0.03 * tk * a;
      W[F.headPitch] += (-st.jPitch * 0.6 + 0.1 * up - 0.15 * dn) * a;
      for (let k = 0; k < 4; k++) {
        const pf = PAW_FIELD[k];
        const ff = FOOT_FIELD[k];
        const front = k < 2;
        const by = W[(front ? F.chest : F.pelvis) + 1];
        const bz = W[(front ? F.chest : F.pelvis) + 2];
        let y;
        let z;
        let fy;
        let fz;
        if (front) {
          y = by + up * (-0.03 + 0.1 * sp) + tk * -0.1 + dn * -0.17;
          z = bz + up * 0.17 + tk * 0.07 + dn * 0.13;
          fy = up * -0.25 + tk * -0.6 + dn * -0.85;
          fz = up * 0.95 + tk * 0.5 + dn * 0.5;
        } else {
          y = by + up * -0.14 + tk * -0.095 + dn * -0.12;
          z = bz + up * -0.15 + tk * 0.03 + dn * 0.07;
          fy = up * -0.6 + tk * -0.5 + dn * -0.7;
          fz = up * -0.8 + tk * 0.6 + dn * 0.7;
        }
        W[pf + 1] = lerp(W[pf + 1], Math.max(0, y), a);
        W[pf + 2] = lerp(W[pf + 2], z, a);
        W[pf] = lerp(W[pf], W[pf] * 0.85, a);
        W[ff] = lerp(W[ff], 0, a);
        W[ff + 1] = lerp(W[ff + 1], fy, a);
        W[ff + 2] = lerp(W[ff + 2], fz, a);
      }
      W[F.tailEl0] = lerp(W[F.tailEl0], 0.1 - st.jRise * 0.5, a);
      W[F.tailElCurl] = lerp(W[F.tailElCurl], 0.3, a);
    }

    // 5. petting
    const pet = pose.petted;
    st.pet = damp(st.pet, pet ? clamp01(0.4 + 0.6 * (pet.pressure ?? 0.5)) : 0, 6, dt);
    if (pet) {
      st.petLike = damp(st.petLike, clamp(pet.liking ?? 0, -1, 1), 6, dt);
      if (pet.point) {
        toRig(pet.point, _p);
        st.petX = damp(st.petX, clamp((_p[0] - W[F.chest]) * 12, -1, 1), 6, dt);
      }
      st.petZone = pet.zone === 'chin' ? 1 : pet.zone === 'cheek' ? 2 : pet.zone === 'head' ? 3 : pet.zone === 'rump' || pet.zone === 'tail' ? 4 : pet.zone === 'back' ? 5 : 0;
    }
    const petW = st.pet;
    const like = Math.max(0, st.petLike) * petW;
    const dislike = Math.max(0, -st.petLike) * petW;
    if (petW > 0.002) {
      const z = st.petZone;
      // liked: push up and into the hand
      W[F.pelvis] += st.petX * 0.012 * (like - dislike);
      W[F.chest] += st.petX * 0.014 * (like - dislike);
      W[F.rollC] -= st.petX * 0.07 * (like - dislike);
      W[F.head] += st.petX * 0.012 * (like - dislike);
      if (z === 1) W[F.headPitch] += 0.42 * like;
      else if (z === 2) W[F.headRoll] -= st.petX * 0.4 * like;
      else if (z === 3) {
        W[F.head + 1] += 0.012 * like;
        W[F.headPitch] += 0.12 * like;
      } else if (z === 4) {
        W[F.pelvis + 1] += 0.03 * like * mobile;
        W[F.tailEl0] += 1.2 * like;
      } else if (z === 5) W[F.arch] += 0.014 * like;
      // disliked: shrink away, low and tight
      W[F.pelvis + 1] -= 0.028 * dislike * (0.3 + 0.7 * mobile);
      W[F.chest + 1] -= 0.034 * dislike * (0.3 + 0.7 * mobile);
      W[F.head + 1] -= 0.022 * dislike;
      W[F.head + 2] -= 0.016 * dislike;
      W[F.headPitch] -= 0.12 * dislike;
    }

    // 6. action overlays (smoothed so they never pop in or out)
    headBase[0] = W[F.chest] + W[F.head];
    headBase[1] = W[F.chest + 1] + W[F.head + 1];
    headBase[2] = W[F.chest + 2] + W[F.head + 2];
    ov.fill(0);
    if (pose.action && pose.action.name) applyAction(pose.action, pose);
    const kOv = 1 - Math.exp(-26 * dt);
    for (let i = 0; i < PAW0; i++) os[i] += (ov[i] - os[i]) * kOv;
    for (let k = 0; k < 4; k++) {
      const i = PAW0 + k * 4;
      if (os[i] < 0.02 && ov[i] > 0) {
        os[i + 1] = ov[i + 1];
        os[i + 2] = ov[i + 2];
        os[i + 3] = ov[i + 3];
      }
      os[i] += (ov[i] - os[i]) * kOv;
      if (ov[i] > 0) {
        const kk = 1 - Math.exp(-40 * dt);
        os[i + 1] += (ov[i + 1] - os[i + 1]) * kk;
        os[i + 2] += (ov[i + 2] - os[i + 2]) * kk;
        os[i + 3] += (ov[i + 3] - os[i + 3]) * kk;
      }
      const w = os[i];
      if (w > 0.001) {
        const pf = PAW_FIELD[k];
        // a lifted paw hangs from the wrist, toes forward
        const ff = FOOT_FIELD[k];
        const up = clamp01((os[i + 2] - W[pf + 1]) * 12) * w;
        W[pf] = lerp(W[pf], os[i + 1], w);
        W[pf + 1] = lerp(W[pf + 1], os[i + 2], w);
        W[pf + 2] = lerp(W[pf + 2], os[i + 3], w);
        W[ff + 1] = lerp(W[ff + 1], -0.35, up);
        W[ff + 2] = lerp(W[ff + 2], 0.9, up);
      }
    }
    W[F.chest] += os[CX];
    W[F.chest + 1] += os[CY];
    W[F.chest + 2] += os[CZ];
    W[F.pelvis] += os[PX];
    W[F.pelvis + 1] += os[PY];
    W[F.pelvis + 2] += os[PZ];
    W[F.arch] += os[ARCH];
    W[F.rollC] += os[ROLL];
    W[F.rollP] += os[ROLL] * 0.6;

    // 7. look
    const upright = (1 - clamp01(Math.abs(W[F.headRoll]) / 0.8)) * (1 - clamp01(Math.abs(W[F.headYaw]) / 1.5)) * (1 - st.asleep);
    let hcx = W[F.chest] + W[F.head] + os[HX];
    let hcy = W[F.chest + 1] + W[F.head + 1] + os[HY] + headSteadyY;
    let hcz = W[F.chest + 2] + W[F.head + 2] + os[HZ];
    let wantYaw = 0;
    let wantPitch = 0;
    if (pose.lookAt) {
      toRig(pose.lookAt, _p);
      const dx = _p[0] - hcx;
      const dy = _p[1] - hcy;
      const dz = _p[2] - hcz;
      wantYaw = Math.atan2(dx, dz);
      wantPitch = Math.atan2(dy, Math.sqrt(dx * dx + dz * dz));
    } else {
      const g = noise1(time * 0.21 + rnd(4) * 90, seed + 3);
      const g2 = noise1(time * 0.17 + rnd(5) * 90, seed + 4);
      wantYaw = Math.sign(g) * smooth(0.3, 0.75, Math.abs(g)) * 0.8 * life * (0.4 + 0.6 * arousal) * calm;
      wantPitch = g2 * 0.12 * life * calm;
    }
    const rawYaw = clamp(wantYaw, -1.9, 1.9);
    wantYaw = clamp(wantYaw, -1.45, 1.45) * upright;
    wantPitch = clamp(wantPitch, -0.85, 0.95) * upright;
    const lookRate = 5 + 7 * arousal;
    st.lookYaw = damp(st.lookYaw, wantYaw, lookRate, dt);
    st.lookPitch = damp(st.lookPitch, wantPitch, lookRate, dt);
    // the eyes lead: they are already where the head is still turning to
    st.eyeX = damp(st.eyeX, clamp((rawYaw * upright - st.lookYaw) * 0.9 + (pose.lookAt ? 0 : noise1(time * 0.9, seed + 9) * 0.06 * life), -0.3, 0.3), 16, dt);
    st.eyeY = damp(st.eyeY, clamp((wantPitch - st.lookPitch) * 0.9, -0.2, 0.2), 16, dt);
    const ly = st.lookYaw;
    const lp = st.lookPitch;
    hcx += Math.sin(ly) * 0.022;
    hcz -= (1 - Math.cos(ly)) * 0.03;
    hcy += Math.sin(lp) * 0.02 - (1 - Math.cos(ly)) * 0.006;
    hcz -= Math.max(0, Math.sin(lp)) * 0.02;
    const headYaw = W[F.headYaw] + ly + os[HW];
    const headPitch = W[F.headPitch] + lp + os[HP] + (pose.carrying ? 0.05 : 0);
    const headRoll = W[F.headRoll] + os[HR] + Math.sin(ly) * 0.08 * upright;

    // 8. solve the spine
    const pvx = W[F.pelvis];
    const pvy = W[F.pelvis + 1] + legRise * W[F.riseP];
    const pvz = W[F.pelvis + 2];
    const chx = W[F.chest];
    const chy = W[F.chest + 1] + legRise * W[F.riseC];
    const chz = W[F.chest + 2];
    hcy += legRise * W[F.riseC];
    let ax = chx - pvx;
    let ay = chy - pvy;
    let az = chz - pvz;
    const al = 1 / Math.sqrt(ax * ax + ay * ay + az * az + 1e-9);
    ax *= al;
    ay *= al;
    az *= al;
    // spine frame: up = world up made perpendicular to the spine, side = up x axis
    let ux = -ax * ay;
    let uy = 1 - ay * ay;
    let uz = -az * ay;
    let ul = Math.sqrt(ux * ux + uy * uy + uz * uz);
    if (ul < 1e-4) {
      ux = 0;
      uy = 0;
      uz = -1;
      ul = 1;
    }
    ux /= ul;
    uy /= ul;
    uz /= ul;
    const sx = uy * az - uz * ay;
    const sy = uz * ax - ux * az;
    const sz = ux * ay - uy * ax;
    const rollP = W[F.rollP];
    const rollC = W[F.rollC];
    const cP = Math.cos(rollP);
    const sP = Math.sin(rollP);
    const cC = Math.cos(rollC);
    const sC = Math.sin(rollC);
    // rolled frames at the pelvis and the chest
    const upx = ux * cP - sx * sP;
    const upy = uy * cP - sy * sP;
    const upz = uz * cP - sz * sP;
    const spx = sx * cP + ux * sP;
    const spy = sy * cP + uy * sP;
    const spz = sz * cP + uz * sP;
    const ucx = ux * cC - sx * sC;
    const ucy = uy * cC - sy * sC;
    const ucz = uz * cC - sz * sC;
    const scx = sx * cC + ux * sC;
    const scy = sy * cC + uy * sC;
    const scz = sz * cC + uz * sC;

    const T = torso;
    T.up[0] = ux;
    T.up[1] = uy;
    T.up[2] = uz;
    T.px[0] = pvx + W[F.rump];
    T.py[0] = pvy + W[F.rump + 1];
    T.pz[0] = pvz + W[F.rump + 2];
    T.px[1] = pvx;
    T.py[1] = pvy;
    T.pz[1] = pvz;
    const arch = W[F.arch];
    const bend = W[F.bend];
    T.px[2] = (pvx + chx) * 0.5 + (upx + ucx) * 0.5 * arch + bend;
    T.py[2] = (pvy + chy) * 0.5 + (upy + ucy) * 0.5 * arch - 0.004;
    T.pz[2] = (pvz + chz) * 0.5 + (upz + ucz) * 0.5 * arch;
    T.px[3] = chx;
    T.py[3] = chy;
    T.pz[3] = chz;
    T.px[4] = (chx + hcx) * 0.5 + W[F.neck];
    T.py[4] = (chy + hcy) * 0.5 + W[F.neck + 1] - 0.012;
    T.pz[4] = (chz + hcz) * 0.5 + W[F.neck + 2] - 0.012;
    T.px[5] = hcx;
    T.py[5] = hcy - 0.012;
    T.pz[5] = hcz - 0.01;
    T.tw[0] = rollP;
    T.tw[1] = rollP;
    T.tw[2] = (rollP + rollC) * 0.5;
    T.tw[3] = rollC;
    T.tw[4] = rollC;
    T.tw[5] = rollC;
    const br = 1 + 0.022 * breath * (1 - 0.5 * moving);
    const wide = W[F.wide];
    const sag = W[F.sag];
    const puff = Math.max(os[PUFF], st.tail[6] * 0.5);
    for (let i = 0; i < 6; i++) {
      const b = i === 2 || i === 3 ? br : 1;
      const pf = i < 4 ? 1 + 0.07 * puff : 1 + 0.12 * puff;
      T.ra[i] = TR[i][0] * (i >= 1 && i <= 3 ? wide : 1) * b * pf;
      T.rt[i] = TR[i][1] * b * pf * (i === 2 ? 1 + 0.25 * puff : 1);
      T.rb[i] = TR[i][2] * (i === 2 ? sag : 1) * (i === 2 ? 1 + (b - 1) * 2 : 1);
    }

    // 9. legs
    const eo = W[F.elbowOut];
    const ko = W[F.kneeOut];
    const tf = clamp01(W[F.tuckF]);
    const th = clamp01(W[F.tuckH]);
    for (let k = 0; k < 4; k++) {
      const front = k < 2;
      const sgn = k % 2 === 0 ? 1 : -1;
      const pf = PAW_FIELD[k];
      const ff = FOOT_FIELD[k];
      let hx;
      let hy;
      let hz;
      let qx;
      let qy;
      let qz;
      if (front) {
        const w = 0.047 * (0.9 + 0.2 * chonk) * sgn;
        hx = chx + scx * w - ucx * 0.022 + ax * 0.004;
        hy = chy + scy * w - ucy * 0.022 + ay * 0.004;
        hz = chz + scz * w - ucz * 0.022 + az * 0.004;
        qx = -ax + scx * sgn * eo - ucx * 0.2;
        qy = -ay + scy * sgn * eo - ucy * 0.2;
        qz = -az + scz * sgn * eo - ucz * 0.2;
      } else {
        const w = 0.052 * (0.9 + 0.2 * chonk) * sgn;
        hx = pvx + spx * w - upx * 0.018 - ax * 0.004;
        hy = pvy + spy * w - upy * 0.018 - ay * 0.004;
        hz = pvz + spz * w - upz * 0.018 - az * 0.004;
        qx = ax + spx * sgn * ko - upx * 0.25;
        qy = ay + spy * sgn * ko - upy * 0.25;
        qz = az + spz * sgn * ko - upz * 0.25;
      }
      solveLeg(k, hx, hy, hz, W[pf], Math.max(0, W[pf + 1]), W[pf + 2], W[ff], W[ff + 1], W[ff + 2], qx, qy, qz, front ? tf : th);
    }

    // 10. tail
    const mood = TAIL[pose.tail] ?? TAIL.neutral;
    const tl = st.tail;
    const tailRate = 3 + 5 * arousal;
    for (let i = 0; i < 7; i++) tl[i] = damp(tl[i], mood[i], i === 6 ? 9 : tailRate, dt);
    const free = clamp01(W[F.tailFree]);
    // a lagging spring: the tail swings wide of turns and catches up late
    const drive = -st.turn * 0.1 * moving - (W[F.pelvis] - cur[F.pelvis]) * 6;
    st.tsv += ((drive - st.tsx) * 70 - st.tsv * 6) * dt;
    st.tsx = clamp(st.tsx + st.tsv * dt, -1.2, 1.2);
    const el0 = W[F.tailEl0] + (tl[0] + 0.55) * free + gal * 0.5 * moving;
    const elCurl = W[F.tailElCurl] + (tl[1] - 0.95) * free - gal * 0.6 * moving;
    const tipCurl = tl[2] * free;
    const tempo = 0.6 + 0.9 * arousal;
    const amp = tl[3] * (0.45 + 0.55 * free) * (0.7 + 0.6 * arousal) * (reduced && tl[3] < 0.3 ? 0.4 : 1);
    const swPh = time * TAU * tl[4] * tempo + rnd(6) * TAU;
    const flick = tl[5] * Math.sin(time * TAU * 3.1) * Math.max(0, noise1(time * 0.8 + rnd(7) * 30, seed + 11) + 0.35);
    const dream = st.asleep * Math.max(0, noise1(time * 0.35, seed + 21) - 0.55) * Math.sin(time * 19) * 1.5;
    const tp = clamp(os[PUFF] + tl[6], 0, 1);
    const segLen = tailLen / (TAIL_N - 1);
    const groundL = Math.min(0, ((env?.groundY ?? root.position.y) - root.position.y) / S);
    let tqx = T.px[0] + upx * 0.03 + ax * 0.045;
    let tqy = T.py[0] + upy * 0.03 + ay * 0.045;
    let tqz = T.pz[0] + upz * 0.03 + az * 0.045;
    const yaw0 = W[F.tailYaw0];
    const yawCurl = W[F.tailYawCurl];
    for (let i = 0; i < TAIL_N; i++) {
      const s = i / (TAIL_N - 1);
      const r = tailR * (1 - 0.3 * s) * (1 + 1.25 * tp * Math.sin(Math.min(1, s * 1.6 + 0.25) * Math.PI * 0.5 + 0.2));
      tail.px[i] = tqx;
      tail.py[i] = tqy;
      tail.pz[i] = tqz;
      tail.ra[i] = r;
      tail.rt[i] = r;
      tail.rb[i] = r;
      if (i === TAIL_N - 1) break;
      const sm = (i + 0.5) / (TAIL_N - 1);
      const yaw = yaw0 + yawCurl * sm;
      const late = Math.max(0, sm - 0.55) / 0.45;
      const el = el0 + elCurl * sm + tipCurl * late * late;
      const ce = Math.cos(el);
      let dx = Math.sin(yaw) * ce;
      const dy = Math.sin(el);
      let dz = -Math.cos(yaw) * ce;
      const lat = (amp * Math.sin(swPh - sm * 2.0) + tailSway + st.tsx) * Math.pow(sm, 0.8) + (flick + dream) * late * late * 1.1;
      // lateral sway is perpendicular to the tail's heading
      dx += Math.cos(yaw) * lat;
      dz += Math.sin(yaw) * lat;
      const dl = segLen / Math.sqrt(dx * dx + dy * dy + dz * dz);
      tqx += dx * dl;
      tqy += dy * dl;
      tqz += dz * dl;
      const floor = groundL + r * 0.9;
      if (tqy < floor) tqy = floor;
    }

    // 11. skin
    const pos = posAttr.array;
    const nor = norAttr.array;
    T.fill(pos, nor, groundL);
    for (let k = 0; k < 4; k++) legs[k].fill(pos, nor, groundL);
    tail.fill(pos, nor, groundL);
    posAttr.needsUpdate = true;
    norAttr.needsUpdate = true;

    // 12. head, face
    head.position.set(hcx, hcy, hcz);
    head.rotation.set(-headPitch, headYaw, headRoll);
    const blinkSlot = Math.floor(time / 3.3 + rnd(8));
    const blinkAt = (blinkSlot - rnd(8)) * 3.3 + hash1(seed + blinkSlot * 31) * 2.6;
    const bt = time - blinkAt;
    const blink = bt > 0 && bt < 0.17 ? Math.sin((bt / 0.17) * Math.PI) : 0;
    const eo0 = clamp01(pose.eyeOpen ?? 1);
    let open = eo0;
    open *= 1 - 0.4 * like;
    open *= 1 - 0.12 * st.purr;
    open = Math.min(open, 1 - os[EYEC] * 0.97);
    open *= 1 - blink;
    open *= 1 - st.asleep;
    st.eyeOpen = damp(st.eyeOpen, open, 30, dt);
    st.pupil = damp(st.pupil, clamp01((pose.pupil ?? 0.45) + 0.25 * dislike), 9, dt);
    st.smile = damp(st.smile, clamp01(0.55 * like + 0.3 * st.purr + (eo0 < 0.7 && eo0 > 0.3 ? 0.25 : 0)), 8, dt);
    eye.uniforms.uOpen.value = st.eyeOpen;
    eye.uniforms.uPupil.value = st.pupil;
    eye.uniforms.uSmile.value = st.smile;
    eye.uniforms.uLook.value.set(st.eyeX, st.eyeY);

    const mo = Math.max(clamp01(pose.mouthOpen || 0), os[MOUTH], pose.carrying ? 0.3 : 0);
    st.mouth = damp(st.mouth, mo, 24, dt);
    const m = st.mouth;
    mouth.visible = m > 0.03;
    if (mouth.visible) {
      mouth.position.set(0, mouthAt[1] - 0.004 - 0.012 * m, mouthAt[2] - 0.006 - 0.004 * m);
      mouth.scale.set(0.013 + 0.008 * m, 0.003 + 0.022 * m, 0.012);
    }
    const tg = Math.max(os[TONG], (m - 0.4) * 0.7);
    tongue.visible = tg > 0.05;
    if (tongue.visible) {
      tongue.position.set(os[TONGX] * 0.012, mouthAt[1] - 0.008 - 0.012 * m - 0.006 * tg, mouthAt[2] - 0.004 + 0.008 * tg);
      tongue.scale.set(0.009, 0.004 + 0.007 * tg, 0.008 + 0.008 * tg);
    }

    // ears: mood, plus flicks, plus action / petting overrides
    const em = EARS[pose.ears] ?? EARS.neutral;
    const flat = clamp01(Math.max(os[EARF], dislike * 0.6));
    const back = clamp01(Math.max(os[EARB], dislike, gal * 0.4 * moving));
    for (let k = 0; k < 2; k++) {
      const sgn = k === 0 ? 1 : -1;
      const fs = Math.floor(time / 2.3 + rnd(10 + k) * 7);
      const ft = time - (fs - rnd(10 + k) * 7) * 2.3 - hash1(seed + fs * 17 + k) * 1.9;
      const fk = ft > 0 && ft < 0.22 && hash1(seed + fs * 13 + k * 5) < 0.3 + 0.4 * arousal ? Math.sin((ft / 0.22) * Math.PI) * life : 0;
      const e = st.ear;
      const o = k * 4;
      let p = lerp(lerp(em[0], EARS.back[0], back), EARS.flat[0], flat);
      let y = lerp(lerp(em[1], EARS.back[1], back), EARS.flat[1], flat);
      const r = lerp(lerp(em[2], EARS.back[2], back), EARS.flat[2], flat);
      const h = lerp(lerp(em[3], EARS.back[3], back), EARS.flat[3], flat);
      // forward ears also swivel toward what the cat is looking at
      if (pose.ears === 'forward') y -= sgn * clamp(st.lookYaw, -0.6, 0.6) * 0.3;
      p -= st.asleep * 0.1;
      e[o] = damp(e[o], p, 14, dt);
      e[o + 1] = damp(e[o + 1], y, 14, dt);
      e[o + 2] = damp(e[o + 2], r, 14, dt);
      e[o + 3] = damp(e[o + 3], h, 14, dt);
      ears[k].rotation.set(e[o] - fk * 0.1, sgn * (e[o + 1] + fk * 0.5), -sgn * (e[o + 2] + fk * 0.12));
      ears[k].scale.set(1, e[o + 3], 1);
    }

    // 13. anchors (rig space)
    setRingAnchor(3, ringBack, 1, 0.98, 0);
    setRingAnchor(4, ringRump, 1, 0.9, 0);
    setRingAnchor(9, ringChest, -1, 0.55, 0.045);
    A[18] = tail.px[TAIL_N - 1];
    A[19] = tail.py[TAIL_N - 1];
    A[20] = tail.pz[TAIL_N - 1];
    for (let k = 0; k < 2; k++) {
      A[21 + k * 3] = legs[k].px[3];
      A[22 + k * 3] = legs[k].py[3];
      A[23 + k * 3] = legs[k].pz[3];
    }
    root.updateMatrixWorld(true);
  }

  // ------------------------------------------------------------------------------------- bake the coat
  update(0, { posture: 'stand', speed: 0, eyeOpen: 1, pupil: 0.45, tail: 'neutral', ears: 'neutral', arousal: 0.4 }, { time: 0 });
  (function bake() {
    const data = atlas.data;
    const pt = new Float32Array(3);
    const bakeTube = (tube, rect, part) => {
      for (let i = 0; i < rect.w; i++) {
        const along = i / (rect.w - 1);
        for (let jj = 0; jj < rect.h; jj++) {
          tube.restPoint(along, jj / (rect.h - 1), pt);
          coatFn(_col, part, pt[0], pt[1], pt[2], along);
          putTexel(data, rect.x + i, rect.y + jj, _col);
        }
      }
    };
    bakeTube(torso, ATLAS.torso, PART.torso);
    for (let k = 0; k < 4; k++) bakeTube(legs[k], ATLAS.legs[k], k < 2 ? PART.legF : PART.legH);
    bakeTube(tail, ATLAS.tail, PART.tail);
    // head: u = longitude, v = latitude; the mouth line is painted in
    const R = ATLAS.head;
    const hp = [0, 0, 0];
    const pat = genome.coat.pattern;
    const baseL = new THREE.Color(pat === 'tuxedo' || pat === 'bicolor' || pat === 'calico' || pat === 'tabby' || pat === 'spotted' ? genome.coat.tertiary : pat === 'point' ? genome.coat.secondary : genome.coat.base).getHSL({ h: 0, s: 0, l: 0 }).l;
    const ink = baseL < 0.25 ? [0.2, 0.17, 0.19] : [0.09, 0.04, 0.04];
    const my = mouthAt[1] + 0.006;
    for (let i = 0; i < R.w; i++) {
      const lon = (i / (R.w - 1) - 0.5) * TAU;
      for (let jj = 0; jj < R.h; jj++) {
        const lat = (jj / (R.h - 1) - 0.5) * Math.PI;
        headPoint(lon, lat, fluff, hp);
        coatFn(_col, PART.head, hp[0], hp[1], hp[2], 0);
        if (hp[2] > 0.03) {
          const axx = Math.abs(hp[0]);
          let dk = 0;
          if (axx < 0.03) {
            const yc = my - 0.0075 * Math.sin(Math.PI * Math.min(1, axx / 0.027));
            dk = smooth(0.0034, 0.0014, Math.abs(hp[1] - yc)) * smooth(0.03, 0.025, axx);
          }
          if (axx < 0.003 && hp[1] < noseAt[1] && hp[1] > my) dk = Math.max(dk, smooth(0.003, 0.001, axx));
          _col[0] += (ink[0] - _col[0]) * dk * 0.85;
          _col[1] += (ink[1] - _col[1]) * dk * 0.85;
          _col[2] += (ink[2] - _col[2]) * dk * 0.85;
        }
        putTexel(data, R.x + i, R.y + jj, _col);
      }
    }
    // ears: outer fur chip | inner skin chip
    const inner = new THREE.Color(genome.coat.pads);
    const innerC = [inner.r * 0.9 + 0.08, inner.g * 0.8 + 0.05, inner.b * 0.8 + 0.05];
    for (let k = 0; k < 2; k++) {
      const E = ATLAS.ears[k];
      coatFn(_col, PART.ear, earPos[k][0], earPos[k][1] + 0.02, earPos[k][2], 0);
      const outer = [_col[0], _col[1], _col[2]];
      for (let i = 0; i < E.w; i++) for (let jj = 0; jj < E.h; jj++) putTexel(data, E.x + i, E.y + jj, i < E.w / 2 ? outer : innerC);
    }
    atlas.texture.needsUpdate = true;
  })();
  st.init = false; // the first real update snaps to its posture
  st.breath = rnd(2) * TAU;

  // ------------------------------------------------------------------------------------- anchors, picking
  const HEAD_ANCHORS = {
    head: [0, 0, 0],
    mouth: [0, mouthAt[1] - 0.004, mouthAt[2] + 0.004],
    nose: [0, noseAt[1], noseAt[2] + 0.004],
    crown: [0, HEAD.ry + 0.006, -0.004],
  };
  const RIG_ANCHORS = { back: 3, rump: 4, tailTip: 6, pawFL: 7, pawFR: 8, chest: 9 };

  function getAnchor(name, out) {
    const h = HEAD_ANCHORS[name];
    if (h) return out.set(h[0], h[1], h[2]).applyMatrix4(head.matrixWorld);
    const slot = RIG_ANCHORS[name];
    if (slot === undefined) return out.set(0, 0, 0).applyMatrix4(head.matrixWorld);
    return out.set(A[slot * 3], A[slot * 3 + 1], A[slot * 3 + 2]).applyMatrix4(rig.matrixWorld);
  }

  const hits = [];
  function pick(raycaster) {
    skinGeo.boundingBox = null; // the skin is rebuilt every frame; never trust a cached box
    hits.length = 0;
    raycaster.intersectObject(rig, true, hits);
    const hit = hits[0];
    if (!hit) return null;
    let zone = hit.object.userData.zone ?? 'back';
    if (hit.object === skin) {
      const part = faceTube[hit.faceIndex] ?? 0;
      if (part === 5) zone = 'tail';
      else if (part >= 1) {
        // upper legs read as the body; the paws are the lower half
        const tube = legs[part - 1];
        let first = 0;
        for (let i = 0; i < part; i++) first += (parts[i].tube.rings - 1) * parts[i].tube.segs * 2;
        const ring = Math.floor((hit.faceIndex - first) / (tube.segs * 2));
        zone = tube.tParam[Math.min(ring, tube.rings - 1)] > 1.3 ? 'paw' : part >= 3 ? 'rump' : 'back';
      } else {
        const ring = Math.floor(hit.faceIndex / (torso.segs * 2));
        const seg = Math.floor(hit.faceIndex / 2) % torso.segs;
        const t = torso.tParam[Math.min(ring, torso.rings - 1)];
        const around = (seg + 0.5) / torso.segs;
        const under = around > 0.3 && around < 0.7;
        if (t > 3.9) zone = under ? 'chin' : 'head';
        else if (under && t > 0.8) zone = 'belly';
        else zone = t < 1.35 ? 'rump' : 'back';
      }
    } else if (hit.object === headMesh) {
      _v3.copy(hit.point);
      head.worldToLocal(_v3);
      if (_v3.y < -0.045 && _v3.z > -0.02) zone = 'chin';
      else if (Math.abs(_v3.x) > 0.055 && _v3.y < 0.02) zone = 'cheek';
      else zone = 'head';
    }
    return { zone, point: hit.point.clone(), distance: hit.distance };
  }

  function dispose() {
    for (const g of geometries) g.dispose();
    furMat.dispose();
    bitsMat.dispose();
    eye.material.dispose();
    atlas.texture.dispose();
  }

  return { root, update, getAnchor, pick, dispose };
}
