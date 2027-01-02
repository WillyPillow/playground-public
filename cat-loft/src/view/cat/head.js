// The rigid, sculpted parts of the cat: head, ears, eye lenses, nose / whiskers and the mouth.
// Head space: origin at the centre of the skull, +Z out through the nose, +Y through the crown, +X the cat's left.
import * as THREE from 'three';
import { TAU } from './mathx.js';

export const HEAD = { rx: 0.097, ry: 0.083, rz: 0.088 };
export const EYE = { lon: 0.5, lat: -0.1, r: 0.034 };

/**
 * A point on the head surface for a direction given as longitude (0 = nose, + toward the left ear)
 * and latitude. `fluff` fills out the cheek ruff.
 */
export function headPoint(lon, lat, fluff, out) {
  const cl = Math.cos(lat);
  const dx = Math.sin(lon) * cl;
  const dy = Math.sin(lat);
  const dz = Math.cos(lon) * cl;
  let x = dx * HEAD.rx;
  let y = dy * (dy < 0 ? HEAD.ry * 0.94 : HEAD.ry);
  let z = dz * HEAD.rz;
  if (dz > 0) {
    // muzzle: a soft bump low on the face
    const m = Math.exp(-((dx * dx) / 0.07 + ((dy + 0.4) * (dy + 0.4)) / 0.045)) * dz;
    z += 0.03 * m;
    y -= 0.003 * m;
  }
  // cheeks: widest below the eye line
  const ck = Math.exp(-(((Math.abs(dx) - 0.8) * (Math.abs(dx) - 0.8)) / 0.16 + ((dy + 0.38) * (dy + 0.38)) / 0.1)) * (0.5 + 0.5 * Math.max(dz, -0.2));
  x *= 1 + ck * (0.1 + 0.12 * fluff);
  y -= ck * (0.004 + 0.008 * fluff);
  out[0] = x;
  out[1] = y;
  out[2] = z;
  return out;
}

const _a = [0, 0, 0];
const _b = [0, 0, 0];
const _c = [0, 0, 0];

/** Outward unit normal of the head surface at (lon, lat). */
function headNormal(lon, lat, fluff, out) {
  headPoint(lon, lat, fluff, _a);
  headPoint(lon + 0.02, lat, fluff, _b);
  headPoint(lon, lat + 0.02, fluff, _c);
  const ux = _b[0] - _a[0];
  const uy = _b[1] - _a[1];
  const uz = _b[2] - _a[2];
  const vx = _c[0] - _a[0];
  const vy = _c[1] - _a[1];
  const vz = _c[2] - _a[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  let l = Math.hypot(nx, ny, nz);
  if (l < 1e-9 || nx * _a[0] + ny * _a[1] + nz * _a[2] < 0) {
    nx = _a[0];
    ny = _a[1];
    nz = _a[2];
    l = Math.hypot(nx, ny, nz);
  }
  out[0] = nx / l;
  out[1] = ny / l;
  out[2] = nz / l;
  return out;
}

/** Head mesh geometry; uv covers `rect` of the atlas (u = longitude, v = latitude). */
export function buildHeadGeometry(fluff, rect, atlasW, atlasH) {
  const U = 30;
  const V = 20;
  const pos = [];
  const nor = [];
  const uv = [];
  const idx = [];
  for (let j = 0; j <= V; j++) {
    const lat = (j / V - 0.5) * Math.PI * 0.9999;
    for (let i = 0; i <= U; i++) {
      const lon = (i / U - 0.5) * TAU;
      headPoint(lon, lat, fluff, _a);
      headPoint(lon + 0.02, lat, fluff, _b);
      headPoint(lon, lat + 0.02, fluff, _c);
      const ux = _b[0] - _a[0];
      const uy = _b[1] - _a[1];
      const uz = _b[2] - _a[2];
      const vx = _c[0] - _a[0];
      const vy = _c[1] - _a[1];
      const vz = _c[2] - _a[2];
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      let l = Math.hypot(nx, ny, nz);
      if (l < 1e-9 || nx * _a[0] + ny * _a[1] + nz * _a[2] < 0) {
        nx = _a[0];
        ny = _a[1];
        nz = _a[2];
        l = Math.hypot(nx, ny, nz);
      }
      pos.push(_a[0], _a[1], _a[2]);
      nor.push(nx / l, ny / l, nz / l);
      uv.push((rect.x + 0.5 + (i / U) * (rect.w - 1)) / atlasW, (rect.y + 0.5 + (j / V) * (rect.h - 1)) / atlasH);
    }
  }
  for (let j = 0; j < V; j++) {
    for (let i = 0; i < U; i++) {
      const a = j * (U + 1) + i;
      const b = a + U + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/**
 * One ear: a cupped triangle with a furred back and a pink inside. Base at the origin, tip along +Y,
 * opening toward +Z. uv picks the outer colour (u0) or the inner colour (u1) from two atlas chips.
 */
export function buildEarGeometry(size, rect, atlasW, atlasH) {
  const H = 0.094 * size;
  const W = 0.05 * size;
  const N = 6;
  const M = 6;
  const pos = [];
  const uv = [];
  const idx = [];
  const uOut = (rect.x + 2.5) / atlasW;
  const uIn = (rect.x + rect.w - 2.5) / atlasW;
  const vv = (rect.y + rect.h * 0.5) / atlasH;
  for (let layer = 0; layer < 2; layer++) {
    for (let j = 0; j <= M; j++) {
      const t = j / M;
      const w = W * Math.pow(1 - t, 0.75) * (1 - 0.12 * t);
      for (let i = 0; i <= N; i++) {
        const s = (i / N) * 2 - 1;
        const cup = (1 - s * s) * (1 - t) * 0.02 * size;
        const zf = -cup + s * s * 0.004; // front (inner) surface is hollow
        const zb = -cup - (1 - s * s) * (0.011 * size) * (1 - t * 0.8) - 0.004; // the back bulges
        pos.push(s * w, t * H - 0.012, layer === 0 ? zf : zb);
        const inner = layer === 0 ? Math.max(0, 1 - Math.abs(s) * 1.45) * Math.min(1, (1 - t) * 2.2) * Math.min(1, 0.4 + t * 3) : 0;
        uv.push(uOut + (uIn - uOut) * Math.min(1, inner * 1.6), vv);
      }
    }
  }
  const row = N + 1;
  const layerCount = (M + 1) * row;
  for (let layer = 0; layer < 2; layer++) {
    for (let j = 0; j < M; j++) {
      for (let i = 0; i < N; i++) {
        const a = layer * layerCount + j * row + i;
        const b = a + row;
        if (layer === 0) idx.push(a, a + 1, b, a + 1, b + 1, b);
        else idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  // close the rims between the two layers
  for (let j = 0; j < M; j++) {
    for (const i of [0, N]) {
      const a = j * row + i;
      const b = a + row;
      const c = a + layerCount;
      const d = b + layerCount;
      if (i === 0) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Both eye lenses in one geometry, moulded onto the head surface. eyeUv = -1..1 across each lens;
 * uv is the head's own atlas uv at that spot, so the eyelids take the exact fur colour beneath them.
 */
export function buildEyeGeometry(fluff, rect, atlasW, atlasH) {
  const pos = [];
  const uv = [];
  const fur = [];
  const nor = [];
  const n = [0, 0, 0];
  const side = [];
  const idx = [];
  const RINGS = 5;
  const SEG = 18;
  const p = [0, 0, 0];
  for (const sgn of [1, -1]) {
    const lon0 = sgn * EYE.lon;
    const base = pos.length / 3;
    const c0 = headPoint(lon0, EYE.lat, fluff, [0, 0, 0]);
    // tangent axes at the eye centre
    const tx = [Math.cos(lon0), 0, -Math.sin(lon0)];
    const ty = [-Math.sin(lon0) * Math.sin(EYE.lat), Math.cos(EYE.lat), -Math.cos(lon0) * Math.sin(EYE.lat)];
    const add = (a, b) => {
      const qx = c0[0] + (tx[0] * a + ty[0] * b) * EYE.r;
      const qy = c0[1] + (tx[1] * a + ty[1] * b) * EYE.r;
      const qz = c0[2] + (tx[2] * a + ty[2] * b) * EYE.r;
      const ex = qx / HEAD.rx;
      const ey = qy / HEAD.ry;
      const ez = qz / HEAD.rz;
      const lat = Math.atan2(ey, Math.hypot(ex, ez));
      const lon = Math.atan2(ex, ez);
      headPoint(lon, lat, fluff, p);
      const l = Math.hypot(p[0], p[1], p[2]);
      const lift = 0.0014 + 0.0022 * (1 - (a * a + b * b));
      pos.push(p[0] * (1 + lift / l), p[1] * (1 + lift / l), p[2] * (1 + lift / l));
      uv.push(a * sgn, b);
      if (rect) fur.push((rect.x + 0.5 + (lon / TAU + 0.5) * (rect.w - 1)) / atlasW, (rect.y + 0.5 + (lat / (Math.PI * 0.9999) + 0.5) * (rect.h - 1)) / atlasH);
      else fur.push(0, 0);
      headNormal(lon, lat, fluff, n); // the head's own normal, so the lids shade exactly like the fur around them
      nor.push(n[0], n[1], n[2]);
      side.push(sgn);
    };
    add(0, 0);
    for (let r = 1; r <= RINGS; r++) {
      for (let k = 0; k < SEG; k++) {
        const ang = (k / SEG) * TAU;
        add((Math.cos(ang) * r) / RINGS, (Math.sin(ang) * r) / RINGS);
      }
    }
    for (let k = 0; k < SEG; k++) {
      const k1 = (k + 1) % SEG;
      idx.push(base, base + 1 + k, base + 1 + k1);
    }
    for (let r = 1; r < RINGS; r++) {
      for (let k = 0; k < SEG; k++) {
        const k1 = (k + 1) % SEG;
        const a = base + 1 + (r - 1) * SEG + k;
        const b = base + 1 + (r - 1) * SEG + k1;
        const c = base + 1 + r * SEG + k;
        const d = base + 1 + r * SEG + k1;
        idx.push(a, c, b, b, c, d);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(fur, 2));
  g.setAttribute('eyeUv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('eyeSide', new THREE.Float32BufferAttribute(side, 1));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

const VERT_PARS = /* glsl */ `
attribute float eyeSide;
attribute vec2 eyeUv;
varying vec2 vEye;
varying float vEyeSide;
`;

const FRAG_PARS = /* glsl */ `
uniform float uOpen;
uniform float uPupil;
uniform float uSmile;
uniform vec2 uLook;
uniform vec3 uIris;
uniform vec3 uLidL;
uniform vec3 uLidR;
varying vec2 vEye;
varying float vEyeSide;
float gEyeInside;
bool gEyeDiscard;
vec3 gEyeGlow;
`;

// x runs toward the outer corner of each eye, y up, both -1..1 on the lens.
const FRAG_COLOR = /* glsl */ `
{
  vec2 p = vEye;
  p = vec2(p.x * 0.99 + p.y * 0.12, p.y * 0.99 - p.x * 0.12);   // outer corner sits a little higher
  float ax = clamp(abs(p.x) / 0.9, 0.0, 1.0);
  float shape = pow(max(0.0, 1.0 - ax * ax), 0.56);
  float open = clamp(uOpen, 0.0, 1.0);
  float lowFull = -0.7 * shape;
  float upFull = 0.78 * shape;
  float fullEdge = min(upFull - p.y, p.y - lowFull);
  float aa = fwidth(p.y) * 1.2 + 0.004;                         // before the discard: derivatives are undefined after it
  gEyeDiscard = fullEdge < -0.13 || shape < 0.001;             // discarded at the very end: see createEyeMaterial
  float lower = lowFull * mix(0.3, 1.0, open) + uSmile * 0.34 * shape;
  float upper = mix(lower, upFull, open);
  float edge = min(upper - p.y, p.y - lower);
  float inside = smoothstep(-aa, aa, edge) * step(0.004, open);

  vec2 c = clamp(uLook, vec2(-0.3), vec2(0.3)) * vec2(vEyeSide, 1.0);
  vec2 q = p - c;
  float d = length(q);
  float irisR = 0.86;
  vec3 iris = uIris * mix(1.45, 0.62, smoothstep(0.15, 1.0, d / irisR));
  iris = mix(iris, uIris * 0.16, smoothstep(irisR - 0.1, irisR, d));          // limbal ring
  // cats show almost no white: outside the iris the eye falls off into a dark corner
  vec3 col = mix(uIris * 0.1, iris, 1.0 - smoothstep(irisR - aa, irisR + aa, d));
  float pw = mix(0.085, 0.66, uPupil);
  float ph = mix(0.68, 0.7, uPupil);
  float pd = length(q / vec2(pw, ph));
  float pupil = 1.0 - smoothstep(1.0 - aa / pw, 1.0 + aa / pw, pd);
  col = mix(col, vec3(0.012, 0.01, 0.016), pupil);
  col *= mix(0.55, 1.0, smoothstep(0.0, 0.4, upper - p.y));                   // shade under the upper lid
  col *= mix(0.12, 1.0, smoothstep(0.0, 0.09, edge));                         // eyeliner on the eye side of the lid edge too
  vec2 g1 = p - (c * 0.35 + vec2(0.26 * vEyeSide, 0.3));
  vec2 g2 = p - (c * 0.35 + vec2(-0.22 * vEyeSide, -0.22));
  float glint = (1.0 - smoothstep(0.15, 0.2, length(g1))) + 0.5 * (1.0 - smoothstep(0.06, 0.1, length(g2)));
  gEyeGlow = (vec3(glint) * 0.95 + col * 0.3) * inside;

  #ifdef USE_MAP
  vec3 lid = diffuseColor.rgb;                                               // the fur right here
  #else
  vec3 lid = vEyeSide > 0.0 ? uLidL : uLidR;
  #endif
  // eyeliner along the lid edges; the closed part of the socket only keeps a faint crease
  float rim = (1.0 - smoothstep(0.0, 0.11, abs(edge))) * 0.9;
  float socket = (1.0 - smoothstep(-0.13, -0.03, fullEdge)) * mix(0.22, 0.9, open * open);
  socket *= smoothstep(-0.13, -0.11, fullEdge);                               // fade out into the fur
  rim = max(rim, socket);
  vec3 skin = mix(lid, lid * 0.14, rim);
  skin *= 1.0 - 0.1 * (1.0 - open) * smoothstep(0.0, 0.5, fullEdge);          // closed lids sit a touch darker
  diffuseColor.rgb = mix(skin, col, inside);
  gEyeInside = inside;
}
`;

/**
 * One lit material that paints iris, pupil, catch-lights and eyelids on the lenses.
 * @param {THREE.ColorRepresentation} irisColor
 * @param {THREE.Color[]} lids  fur colour around the left and right eye
 */
export function createEyeMaterial(irisColor, lids, map = null) {
  const uniforms = {
    uOpen: { value: 1 },
    uPupil: { value: 0.45 },
    uSmile: { value: 0 },
    uLook: { value: new THREE.Vector2() },
    uIris: { value: new THREE.Color(irisColor) },
    uLidL: { value: lids[0] },
    uLidR: { value: lids[1] },
  };
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff', map, roughness: 0.9, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEye = eyeUv;\nvEyeSide = eyeSide;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG_COLOR}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.2, gEyeInside);')
      // Discarding early leaves screen-space derivatives undefined for the neighbouring pixels, and the
      // standard shader takes derivatives of the normal later on: that drew a pale hairline round each eye.
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif (gEyeDiscard) discard;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gEyeGlow;');
  };
  material.customProgramCacheKey = () => 'cat-eye-c5';
  return { material, uniforms };
}

function pushEllipsoid(pos, col, idx, cx, cy, cz, rx, ry, rz, color, U = 8, V = 6) {
  const base = pos.length / 3;
  for (let j = 0; j <= V; j++) {
    const lat = (j / V - 0.5) * Math.PI;
    for (let i = 0; i <= U; i++) {
      const lon = (i / U) * TAU;
      pos.push(cx + Math.sin(lon) * Math.cos(lat) * rx, cy + Math.sin(lat) * ry, cz + Math.cos(lon) * Math.cos(lat) * rz);
      col.push(color.r, color.g, color.b);
    }
  }
  for (let j = 0; j < V; j++) {
    for (let i = 0; i < U; i++) {
      const a = base + j * (U + 1) + i;
      const b = a + U + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
}

/** Nose and whiskers, vertex-coloured. */
export function buildFaceGeometry(fluff, noseColor, whiskerColor) {
  const pos = [];
  const col = [];
  const idx = [];
  const nose = headPoint(0, -0.27, fluff, [0, 0, 0]);
  pushEllipsoid(pos, col, idx, 0, nose[1] + 0.002, nose[2] - 0.004, 0.0125, 0.0085, 0.008, new THREE.Color(noseColor));
  const w = new THREE.Color(whiskerColor);
  for (const sgn of [1, -1]) {
    for (let k = 0; k < 3; k++) {
      const root = headPoint(sgn * 0.44, -0.5 - k * 0.07, fluff, [0, 0, 0]);
      const len = 0.085 - k * 0.008;
      const dirx = sgn * 0.93;
      const diry = 0.06 - k * 0.17;
      const dirz = 0.12;
      const base = pos.length / 3;
      const t = 0.0014;
      // a thin three-sided spike
      pos.push(root[0], root[1] + t, root[2] - 0.004, root[0], root[1] - t, root[2] - 0.004 + t, root[0], root[1] - t, root[2] - 0.004 - t);
      pos.push(root[0] + dirx * len, root[1] + diry * len, root[2] + dirz * len);
      for (let i = 0; i < 4; i++) col.push(w.r, w.g, w.b);
      idx.push(base, base + 1, base + 3, base + 1, base + 2, base + 3, base + 2, base, base + 3, base, base + 3, base + 1, base + 1, base + 3, base + 2, base + 2, base + 3, base);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** The open mouth (dark cavity) and the tongue, each a unit blob scaled by the animation. */
export function buildBlobGeometry(color) {
  const pos = [];
  const col = [];
  const idx = [];
  pushEllipsoid(pos, col, idx, 0, 0, 0, 1, 1, 1, new THREE.Color(color), 10, 6);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
