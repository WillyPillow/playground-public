// Small effects that make interactions land: contact shadows, hearts, emote stickers, dust, sparkles ...
// One pooled particle system (instanced quads from a single canvas atlas) plus one instanced batch of
// contact shadows: two draw calls for everything here. Driven by bus events and by reading sim each frame.
import * as THREE from 'three';
import { PALETTE } from './palette.js';
import { createAtlas, CELLS, EMOTE_CELLS, GRID } from './fx/atlas.js';
import { makeGround } from './fx/ground.js';

export const MAX_PARTICLES = 400;
export const MAX_SHADOWS = 64;

// particle record layout
const PX = 0, PY = 1, PZ = 2, VX = 3, VY = 4, VZ = 5, GRAV = 6, DRAG = 7, AGE = 8, LIFE = 9, S0 = 10, S1 = 11, ASPECT = 12,
  ROT = 13, VROT = 14, CELL = 15, CR = 16, CG = 17, CB = 18, ALPHA = 19, FIN = 20, FOUT = 21, ADD = 22, FLAT = 23, SWAY = 24,
  SWAYF = 25, PHASE = 26, POP = 27, ALIVE = 28, FLOOR = 29, ALIGN = 30, BOB = 31, STRIDE = 32; // prettier-ignore

const VERT = /* glsl */ `
attribute vec3 aPos;
attribute vec4 aSR;     // width, height, rotation, atlas cell
attribute vec4 aColor;  // rgb, alpha
attribute vec2 aMode;   // additive 0..1, flat-on-the-ground 0|1
uniform vec3 uTint;
varying vec2 vUv;
varying vec4 vColor;
varying float vAdd;
void main() {
  float c = cos(aSR.z);
  float s = sin(aSR.z);
  vec2 q = vec2(position.x * aSR.x, position.y * aSR.y);
  vec2 r = vec2(q.x * c - q.y * s, q.x * s + q.y * c);
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 world = mix(aPos + right * r.x + up * r.y, aPos + vec3(r.x, 0.0, -r.y), aMode.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  float cx = mod(aSR.w, ${GRID}.0);
  float cy = floor(aSR.w / ${GRID}.0);
  vUv = vec2((cx + uv.x) / ${GRID}.0, 1.0 - (cy + 1.0 - uv.y) / ${GRID}.0);
  vColor = vec4(aColor.rgb * mix(uTint, vec3(1.0), aMode.x), aColor.a);
  vAdd = aMode.x;
}`;

const FRAG = /* glsl */ `
uniform sampler2D map;
uniform float uMultiply;
varying vec2 vUv;
varying vec4 vColor;
varying float vAdd;
void main() {
  vec4 t = texture2D(map, vUv);   // premultiplied, sRGB-encoded
  float a = t.a * vColor.a;
  if (a < 0.004) discard;
  vec3 srgb = clamp(t.rgb / max(t.a, 0.0001), 0.0, 1.0);
  vec3 lin = mix(srgb / 12.92, pow((srgb + 0.055) / 1.055, vec3(2.4)), step(0.04045, srgb));
  vec4 col = linearToOutputTexel(vec4(lin * vColor.rgb, 1.0));
  // shadows darken what is under them (dst * factor), so they can never come out lighter than a dark floor
  gl_FragColor = uMultiply > 0.5 ? vec4(mix(vec3(1.0), col.rgb, a), 1.0) : vec4(col.rgb * a, a * (1.0 - vAdd));
}`;

function makeBatch(quad, material, capacity) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  geo.setAttribute('uv', quad.attributes.uv);
  const pos = new Float32Array(capacity * 3);
  const sr = new Float32Array(capacity * 4);
  const color = new Float32Array(capacity * 4);
  const mode = new Float32Array(capacity * 2);
  const attrs = [
    ['aPos', pos, 3],
    ['aSR', sr, 4],
    ['aColor', color, 4],
    ['aMode', mode, 2],
  ].map(([name, arr, n]) => {
    const a = new THREE.InstancedBufferAttribute(arr, n);
    a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute(name, a);
    return a;
  });
  geo.instanceCount = 0;
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  return {
    geo,
    mesh,
    pos,
    sr,
    color,
    mode,
    commit(n) {
      geo.instanceCount = n;
      for (let i = 0; i < attrs.length; i++) {
        attrs[i].needsUpdate = true; // whole (small) buffers: update ranges would allocate every frame
      }
    },
  };
}

/**
 * @param {{ sim: import('../sim/sim.js').Sim, bus: import('../core/events.js').Emitter,
 *           anchorOf: (cat: object, name: string, out: THREE.Vector3) => THREE.Vector3 }} opts
 */
export function createFx({ sim, bus, anchorOf, zoneLift = true }) {
  const visible = makeGround(sim.world, zoneLift);
  const group = new THREE.Group();
  group.name = 'fx';
  const atlas = createAtlas();
  const material = new THREE.ShaderMaterial({
    uniforms: { map: { value: atlas }, uTint: { value: new THREE.Color(1, 1, 1) }, uMultiply: { value: 0 } },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    premultipliedAlpha: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  const shadowMaterial = material.clone();
  shadowMaterial.uniforms.map.value = atlas;
  shadowMaterial.uniforms.uMultiply.value = 1;
  shadowMaterial.blendSrc = THREE.DstColorFactor;
  shadowMaterial.blendDst = THREE.ZeroFactor;
  shadowMaterial.blendSrcAlpha = THREE.ZeroFactor;
  shadowMaterial.blendDstAlpha = THREE.OneFactor;
  shadowMaterial.polygonOffset = true;
  shadowMaterial.polygonOffsetFactor = -1;
  shadowMaterial.polygonOffsetUnits = -1;
  const quad = new THREE.PlaneGeometry(1, 1);
  const shadows = makeBatch(quad, shadowMaterial, MAX_SHADOWS);
  const parts = makeBatch(quad, material, MAX_PARTICLES);
  shadows.mesh.renderOrder = 2;
  parts.mesh.renderOrder = 20;
  group.add(shadows.mesh, parts.mesh);

  const P = new Float32Array(MAX_PARTICLES * STRIDE);
  /** @type {Array<object|null>} */
  const anchorCat = new Array(MAX_PARTICLES).fill(null);
  let cursor = 0;
  let live = 0;
  let reduced = false;
  const stats = { particles: 0, shadows: 0, drawCalls: 2 };
  let seed = 0x9e3779b9;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rr = (a, b) => a + (b - a) * rnd();
  const count = (n) => (reduced ? Math.max(1, Math.round(n * 0.45)) : n);

  const col = (hex) => new THREE.Color(hex);
  const C = {
    heart: col(PALETTE.fx.heart),
    sparkle: col(PALETTE.fx.sparkle),
    dust: col(PALETTE.fx.dust),
    sleep: col(PALETTE.fx.sleep),
    ink: col(PALETTE.fx.ink),
    white: new THREE.Color(1, 1, 1),
    accent: col(PALETTE.day.cushion),
    treat: col(PALETTE.toys.treat).lerp(col(PALETTE.day.trim), 0.45),
    kibble: col(PALETTE.day.woodDark).lerp(col(PALETTE.fx.ink), 0.3),
    water: col(PALETTE.day.skyTop).lerp(col(PALETTE.fx.sleep), 0.3),
    sisal: col(PALETTE.day.sisal).lerp(col(PALETTE.day.trim), 0.5),
    leaf: col(PALETTE.toys.catnip),
    leaf2: col(PALETTE.toys.catnip).lerp(col(PALETTE.toys.feather), 0.3),
    cream: col(PALETTE.day.trim),
    shadow: col(PALETTE.fx.ink).lerp(col(PALETTE.day.sofa), 0.25),
    tintDay: new THREE.Color(1, 1, 1),
    tintEvening: new THREE.Color(0.7, 0.72, 0.84),
  };
  const _col = new THREE.Color();
  /** loose ink marks follow the art direction: plum by day, cream in the evening */
  const inkNow = () => (sim.env && sim.env.mode === 'evening' ? C.cream : C.ink);
  const _v = new THREE.Vector3();
  const _right = new THREE.Vector3(1, 0, 0);
  const _up = new THREE.Vector3(0, 1, 0);

  /** Claims a particle slot and fills in the basics; returns the record offset for further tweaks. */
  function emit(cell, x, y, z, vx, vy, vz, life, s0, s1, color, alpha) {
    let slot = -1;
    for (let k = 0; k < MAX_PARTICLES; k++) {
      const i = (cursor + k) % MAX_PARTICLES;
      if (!P[i * STRIDE + ALIVE]) {
        slot = i;
        break;
      }
    }
    if (slot < 0) slot = cursor; // full: recycle the next one in line
    cursor = (slot + 1) % MAX_PARTICLES;
    const o = slot * STRIDE;
    P.fill(0, o, o + STRIDE);
    anchorCat[slot] = null;
    const k = reduced ? 0.6 : 1;
    P[o + PX] = x;
    P[o + PY] = y;
    P[o + PZ] = z;
    P[o + VX] = vx * k;
    P[o + VY] = vy * k;
    P[o + VZ] = vz * k;
    P[o + LIFE] = life;
    P[o + S0] = s0;
    P[o + S1] = s1;
    P[o + ASPECT] = 1;
    P[o + CELL] = cell;
    P[o + CR] = color.r;
    P[o + CG] = color.g;
    P[o + CB] = color.b;
    P[o + ALPHA] = alpha;
    P[o + FIN] = 0.08;
    P[o + FOUT] = 0.4;
    P[o + ALIVE] = 1;
    P[o + FLOOR] = -1e9;
    P[o + PHASE] = rnd() * 6.283;
    return o;
  }

  const ground = (x, y, z) => visible.at(x, z, y + 0.04);

  // ------------------------------------------------------------------------------------------- emitters

  function puffs(x, y, z, n, spread, size, alpha = 0.8) {
    n = count(n);
    const a0 = rnd() * 6.283;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * 6.283 + rr(-0.3, 0.3);
      const sp = spread * rr(0.6, 1.1);
      const o = emit(CELLS.puff, x + Math.cos(a) * size * 0.3, y + size * 0.3, z + Math.sin(a) * size * 0.3, Math.cos(a) * sp, rr(0.05, 0.22), Math.sin(a) * sp, rr(0.4, 0.62), size * 0.55, size * rr(1.1, 1.5), C.dust, alpha);
      P[o + DRAG] = 3.2;
      P[o + ROT] = rr(-0.6, 0.6);
      P[o + VROT] = rr(-0.8, 0.8);
      P[o + FOUT] = 0.65;
    }
  }

  function heart(x, y, z, big) {
    const o = emit(CELLS.heart, x + rr(-0.05, 0.05), y + rr(0.02, 0.06), z + rr(-0.05, 0.05), rr(-0.04, 0.04), rr(0.2, 0.3), rr(-0.04, 0.04), rr(1.1, 1.5), big ? 0.095 : 0.075, big ? 0.12 : 0.095, C.white, 1);
    P[o + SWAY] = reduced ? 0 : 0.035;
    P[o + SWAYF] = rr(3, 4.5);
    P[o + POP] = 1;
    P[o + FOUT] = 0.35;
    P[o + ROT] = rr(-0.25, 0.25);
    return o;
  }

  function sparkles(x, y, z, n, speed, size) {
    n = count(n);
    const a0 = rnd() * 6.283;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * 6.283;
      const el = rr(-0.2, 0.9);
      const sp = speed * rr(0.6, 1.15);
      const o = emit(CELLS.sparkle, x, y, z, Math.cos(a) * sp * Math.cos(el), Math.sin(el) * sp + 0.2, Math.sin(a) * sp * Math.cos(el), rr(0.45, 0.7), size * rr(0.7, 1.2), size * 0.25, i % 3 ? C.sparkle : C.cream, 1);
      P[o + DRAG] = 3.5;
      P[o + ADD] = 0.55;
      P[o + ROT] = rr(0, 1.5);
      P[o + VROT] = rr(-4, 4);
      P[o + FOUT] = 0.5;
      P[o + FIN] = 0.02;
    }
  }

  function onPet(e) {
    if (!e || !e.cat || !(e.liking > 0)) return;
    const st = stateOf(e.cat);
    if (sim.time - st.heartAt < (reduced ? 1.6 : 0.8)) return;
    st.heartAt = sim.time;
    anchorOf(e.cat, 'crown', _v);
    heart(_v.x, _v.y, _v.z, e.liking > 0.6);
  }

  function onFriendship(e) {
    if (!e || !e.cat) return;
    anchorOf(e.cat, 'crown', _v);
    const n = count(7);
    for (let i = 0; i < n; i++) {
      const o = heart(_v.x, _v.y + 0.02, _v.z, i % 2 === 0);
      const a = (i / n) * 6.283;
      P[o + VX] = Math.cos(a) * 0.32;
      P[o + VZ] = Math.sin(a) * 0.32;
      P[o + VY] = rr(0.3, 0.6);
      P[o + DRAG] = 1.6;
      P[o + AGE] = -i * 0.04;
    }
    sparkles(_v.x, _v.y + 0.08, _v.z, 6, 0.9, 0.07);
  }

  function onSwat(e) {
    if (!e || !e.pos) return;
    puffs(e.pos.x, e.pos.y, e.pos.z, 3, 0.25, 0.07, 0.7);
    // one flinch mark over the cat's head: no punctuation, just three strokes
    let x = e.pos.x;
    let y = e.pos.y + 0.12;
    let z = e.pos.z;
    if (e.cat) {
      anchorOf(e.cat, 'crown', _v);
      x = _v.x;
      y = _v.y + 0.1;
      z = _v.z;
    }
    const o = emit(CELLS.flinch, x, y, z, 0, 0.05, 0, 0.55, 0.13, 0.15, inkNow(), 1);
    P[o + POP] = 1;
    P[o + FOUT] = 0.3;
    P[o + ROT] = rr(-0.2, 0.2);
  }

  function onEmote(e) {
    if (!e || !e.cat) return;
    const cell = EMOTE_CELLS[e.emote];
    if (cell === undefined) return;
    const st = stateOf(e.cat);
    // one sticker per cat: a new one replaces the old
    if (st.sticker >= 0 && anchorCat[st.sticker] === e.cat) P[st.sticker * STRIDE + ALIVE] = 0;
    const o = emit(cell, 0, 0.17, 0, 0, 0, 0, 1.6, 0.19, 0.19, C.white, 1);
    const slot = o / STRIDE;
    anchorCat[slot] = e.cat;
    st.sticker = slot;
    P[o + POP] = 1;
    P[o + FIN] = 0.02;
    P[o + FOUT] = 0.16;
    P[o + BOB] = reduced ? 0 : 0.012;
    P[o + SWAYF] = 4.2;
  }

  function sleepZ(cat) {
    anchorOf(cat, 'crown', _v);
    const o = emit(CELLS.zed, _v.x + 0.04, _v.y + 0.04, _v.z, 0.05, 0.11, 0.01, 2.4, 0.05, 0.12, C.white, 1);
    P[o + SWAY] = reduced ? 0 : 0.03;
    P[o + SWAYF] = 1.8;
    P[o + FIN] = 0.12;
    P[o + FOUT] = 0.45;
    P[o + ROT] = -0.12;
  }

  function onLand(e) {
    if (!e || !e.pos) return;
    const k = Math.min(1, Math.max(0, e.impact ?? 0.5));
    if (k < 0.08) return;
    puffs(e.pos.x, e.pos.y, e.pos.z, 3 + Math.round(k * 5), 0.35 + k * 0.6, 0.07 + k * 0.08);
  }

  function onBounce(e) {
    if (!e || !e.pos || !(e.speed > 2.6) || e.on === 'wall' || e.on === 'toy' || e.cat) return; // dust comes off the floor and furniture
    const r = e.toy ? e.toy.radius : 0.04;
    const k = Math.min(1, (e.speed - 2.6) / 5);
    puffs(e.pos.x, e.pos.y - r, e.pos.z, 2 + Math.round(k * 2), 0.25 + k * 0.3, 0.045 + k * 0.035, 0.65);
  }

  function onPounce(e) {
    if (!e || !e.cat) return;
    const cat = e.cat;
    let dx = Math.sin(cat.yaw);
    let dz = Math.cos(cat.yaw);
    const tp = e.target && (e.target.pos || e.target);
    if (tp && Number.isFinite(tp.x)) {
      const l = Math.hypot(tp.x - cat.pos.x, tp.z - cat.pos.z);
      if (l > 0.05) {
        dx = (tp.x - cat.pos.x) / l;
        dz = (tp.z - cat.pos.z) / l;
      }
    }
    const n = count(5);
    for (let i = 0; i < n; i++) {
      const side = (i / Math.max(1, n - 1) - 0.5) * 0.34;
      const back = rr(0.2, 0.42);
      const o = emit(CELLS.streak, cat.pos.x - dx * back - dz * side, cat.pos.y + rr(0.08, 0.3), cat.pos.z - dz * back + dx * side, dx * 0.9, 0.05, dz * 0.9, rr(0.28, 0.4), 0.2, 0.3, C.cream, 0.95);
      P[o + ASPECT] = 0.42;
      P[o + ALIGN] = 1;
      P[o + DRAG] = 2;
      P[o + FIN] = 0.05;
      P[o + FOUT] = 0.6;
      P[o + AGE] = -i * 0.015;
    }
  }

  function onCatch(e) {
    if (!e || !e.pos) return;
    const y = e.pos.y + 0.05;
    const o = emit(CELLS.blob, e.pos.x, y, e.pos.z, 0, 0, 0, 0.28, 0.12, 0.42, C.sparkle, 0.75);
    P[o + ADD] = 1;
    P[o + FIN] = 0.02;
    P[o + FOUT] = 0.8;
    sparkles(e.pos.x, y, e.pos.z, 8, 1.3, 0.085);
  }

  function onMiss(e) {
    if (!e || !e.pos) return;
    const g = ground(e.pos.x, e.pos.y, e.pos.z);
    const yaw = e.cat ? e.cat.yaw : 0;
    // a skid mark on the ground and a little dust kicked forward
    const n = count(2);
    for (let i = 0; i < n; i++) {
      const o = emit(CELLS.streak, e.pos.x + rr(-0.05, 0.05), g + 0.006, e.pos.z + rr(-0.05, 0.05), 0, 0, 0, 0.7, 0.26, 0.34, C.dust, 0.85);
      P[o + FLAT] = 1;
      P[o + ASPECT] = 0.55;
      P[o + ROT] = yaw + Math.PI / 2 + (i ? 0.25 : -0.2);
      P[o + FOUT] = 0.6;
    }
    puffs(e.pos.x + Math.sin(yaw) * 0.08, g, e.pos.z + Math.cos(yaw) * 0.08, 3, 0.3, 0.055, 0.7);
  }

  function debris(cell, x, y, z, n, color, size, speed, grav, life) {
    n = count(n);
    const floor = ground(x, y, z) + size * 0.4;
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.283;
      const sp = speed * rr(0.4, 1);
      const o = emit(cell, x + rr(-0.015, 0.015), y, z + rr(-0.015, 0.015), Math.cos(a) * sp, rr(0.4, 1) * speed * 1.4, Math.sin(a) * sp, life * rr(0.8, 1.15), size * rr(0.7, 1.2), size * 0.8, color, 1);
      P[o + GRAV] = grav;
      P[o + FLOOR] = floor;
      P[o + ROT] = rnd() * 6.283;
      P[o + VROT] = rr(-9, 9);
      P[o + FOUT] = 0.25;
      P[o + FIN] = 0.01;
    }
  }

  function onBite(e) {
    if (!e || !e.pos) return;
    debris(CELLS.crumb, e.pos.x, e.pos.y, e.pos.z, 5, e.what === 'kibble' ? C.kibble : C.treat, 0.034, 0.6, 6, 0.7);
  }

  function onLap(e) {
    if (!e || !e.pos) return;
    const n = count(4);
    const floor = ground(e.pos.x, e.pos.y, e.pos.z) + 0.015;
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.283;
      const o = emit(CELLS.drop, e.pos.x, e.pos.y, e.pos.z, Math.cos(a) * 0.3, rr(0.6, 1.0), Math.sin(a) * 0.3, 0.55, 0.04, 0.03, C.water, 1);
      P[o + GRAV] = 6;
      P[o + FLOOR] = floor;
      P[o + ASPECT] = 1.25;
      P[o + FOUT] = 0.25;
    }
  }

  function onScratch(e) {
    if (!e || !e.pos) return;
    const n = count(4);
    const floor = ground(e.pos.x, e.pos.y - 0.3, e.pos.z);
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.283;
      const o = emit(CELLS.fibre, e.pos.x + rr(-0.03, 0.03), e.pos.y + rr(-0.05, 0.05), e.pos.z + rr(-0.03, 0.03), Math.cos(a) * 0.35, rr(0.1, 0.5), Math.sin(a) * 0.35, rr(0.7, 1), 0.075, 0.065, C.sisal, 1);
      P[o + GRAV] = 2.2;
      P[o + DRAG] = 1.5;
      P[o + FLOOR] = floor;
      P[o + ASPECT] = 0.6;
      P[o + ROT] = rnd() * 6.283;
      P[o + VROT] = rr(-5, 5);
      P[o + FOUT] = 0.3;
    }
  }

  function onCatnip(e) {
    if (!e || !e.pos) return;
    const n = count(10);
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.283;
      const d = Math.sqrt(rnd()) * 0.2;
      const o = emit(CELLS.leaf, e.pos.x + Math.cos(a) * d, e.pos.y + rr(0.22, 0.5), e.pos.z + Math.sin(a) * d, rr(-0.08, 0.08), -0.05, rr(-0.08, 0.08), rr(1.0, 1.5), 0.045, 0.04, i % 2 ? C.leaf : C.leaf2, 1);
      P[o + GRAV] = 0.9;
      P[o + DRAG] = 2.4;
      P[o + FLOOR] = e.pos.y + 0.015;
      P[o + ASPECT] = 1.3;
      P[o + SWAY] = reduced ? 0 : 0.05;
      P[o + SWAYF] = rr(3, 6);
      P[o + ROT] = rnd() * 6.283;
      P[o + VROT] = rr(-4, 4);
      P[o + FOUT] = 0.2;
      P[o + AGE] = -i * 0.02;
    }
  }

  function onTreat(e) {
    if (!e || !e.pos) return;
    puffs(e.pos.x, e.pos.y, e.pos.z, 2, 0.14, 0.035, 0.6);
  }

  function onPropLand(e) {
    if (!e || !e.pos) return;
    const prop = e.prop;
    const r = prop ? prop.radius : 0.04;
    const y = e.pos.y - r;
    const k = Math.min(1, (e.speed ?? 2) / 4);
    const n = count(7);
    const a0 = rnd() * 6.283;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * 6.283;
      const el = rr(0.25, 0.9);
      const sp = 1.5 + k;
      const dx = Math.cos(a) * Math.cos(el);
      const dy = Math.sin(el);
      const dz = Math.sin(a) * Math.cos(el);
      const o = emit(CELLS.streak, e.pos.x + dx * 0.07, y + 0.03 + dy * 0.07, e.pos.z + dz * 0.07, dx * sp, dy * sp, dz * sp, 0.32, 0.1, 0.17, i % 2 ? C.sparkle : C.cream, 1);
      P[o + ASPECT] = 0.26;
      P[o + ALIGN] = 1;
      P[o + DRAG] = 7;
      P[o + FIN] = 0.02;
      P[o + FOUT] = 0.5;
    }
    if (prop && prop.color) _col.set(prop.color);
    else _col.copy(C.accent);
    _col.lerp(C.cream, 0.3);
    debris(CELLS.shard, e.pos.x, y + 0.03, e.pos.z, 5, _col, 0.042, 0.75 + k * 0.4, 6, 0.9);
    puffs(e.pos.x, y, e.pos.z, 3, 0.4, 0.06, 0.7);
  }

  function onCall(e) {
    if (!e || !e.pos) return;
    const g = ground(e.pos.x, e.pos.y, e.pos.z) + 0.008;
    const n = reduced ? 1 : 2;
    for (let i = 0; i < n; i++) {
      const o = emit(CELLS.ring, e.pos.x, g, e.pos.z, 0, 0, 0, 0.9, 0.12, reduced ? 0.7 : 1.15, C.accent, 0.95);
      P[o + FLAT] = 1;
      P[o + FIN] = 0.05;
      P[o + FOUT] = 0.7;
      P[o + AGE] = -i * 0.22;
    }
  }

  function onChirp(e) {
    if (!e || !e.pos) return;
    const n = count(3);
    // the bird sits outside the glass: start the notes just inside the room so the wall never hides them
    const zin = Math.max(e.pos.z + 0.12, -sim.world.room.depth / 2 + 0.1);
    for (let i = 0; i < n; i++) {
      const o = emit(i % 2 ? CELLS.note2 : CELLS.note, e.pos.x + rr(-0.04, 0.04), e.pos.y + 0.1, zin, (i - 1) * 0.11, rr(0.18, 0.26), 0.12, 1.5, 0.12, 0.15, inkNow(), 1);
      P[o + SWAY] = reduced ? 0 : 0.03;
      P[o + SWAYF] = rr(3, 4);
      P[o + POP] = 1;
      P[o + FOUT] = 0.35;
      P[o + ROT] = rr(-0.25, 0.25);
      P[o + AGE] = -i * 0.16;
    }
  }

  const handlers = {
    'cat:pet': onPet,
    'cat:friendship': onFriendship,
    'cat:swat': onSwat,
    'cat:emote': onEmote,
    'cat:land': onLand,
    'toy:bounce': onBounce,
    'cat:pounce': onPounce,
    'cat:catch': onCatch,
    'cat:miss': onMiss,
    'cat:bite': onBite,
    'cat:lap': onLap,
    'cat:scratch': onScratch,
    'catnip:drop': onCatnip,
    'treat:drop': onTreat,
    'prop:land': onPropLand,
    call: onCall,
    'bird:chirp': onChirp,
  };
  const offs = Object.keys(handlers).map((name) => bus.on(name, handlers[name]));

  // ------------------------------------------------------------------------------------------- per-cat state

  /** @type {Map<object, { heartAt: number, zAt: number, sticker: number }>} */
  const catState = new Map();
  function stateOf(cat) {
    let st = catState.get(cat);
    if (!st) catState.set(cat, (st = { heartAt: -10, zAt: 0, sticker: -1 }));
    return st;
  }

  // ------------------------------------------------------------------------------------------- shadows

  let nShadows = 0;
  function shadow(x, y, z, w, l, rot, alpha) {
    if (nShadows >= MAX_SHADOWS || alpha <= 0.004) return;
    const i = nShadows++;
    shadows.pos[i * 3] = x;
    shadows.pos[i * 3 + 1] = y + 0.004;
    shadows.pos[i * 3 + 2] = z;
    shadows.sr[i * 4] = w;
    shadows.sr[i * 4 + 1] = l;
    shadows.sr[i * 4 + 2] = rot;
    shadows.sr[i * 4 + 3] = CELLS.shadow;
    shadows.color[i * 4] = C.shadow.r;
    shadows.color[i * 4 + 1] = C.shadow.g;
    shadows.color[i * 4 + 2] = C.shadow.b;
    shadows.color[i * 4 + 3] = alpha;
    shadows.mode[i * 2] = 0;
    shadows.mode[i * 2 + 1] = 1;
  }

  /** A blob under something whose underside is at `bottom`: smaller and fainter the higher it is. */
  function dropShadow(x, bottom, z, w, l, rot, strength) {
    const g = visible.at(x, z, bottom + 0.03);
    const h = Math.max(0, bottom - g);
    const fade = Math.max(0, 1 - h / 1.8);
    const k = Math.max(0.5, 1 - h * 0.3);
    shadow(x, g, z, w * k, l * k, rot, strength * fade * fade);
  }

  function updateShadows() {
    nShadows = 0;
    const cats = sim.cats;
    for (let i = 0; i < cats.length; i++) {
      const cat = cats[i];
      const size = (cat.genome && cat.genome.size) || 1;
      const posture = cat.pose ? cat.pose.posture : 'stand';
      let w = 0.44;
      let l = 0.86;
      if (posture === 'sit' || posture === 'rear') l = 0.6;
      else if (posture === 'loaf' || posture === 'curl') {
        w = 0.52;
        l = 0.66;
      } else if (posture === 'side' || posture === 'belly') w = 0.56;
      dropShadow(cat.pos.x, cat.pos.y, cat.pos.z, w * size, l * size, cat.yaw, 0.42);
    }
    const items = sim.toys.items;
    for (let i = 0; i < items.length; i++) {
      const t = items[i];
      const r = t.radius;
      const d = t.kind === 'treat' ? r * 4.6 : r * 3.6;
      dropShadow(t.pos.x, t.pos.y - r, t.pos.z, d, d, 0, t.kind === 'treat' ? 0.4 : 0.5);
    }
    const wand = sim.toys.wand;
    if (wand.active) dropShadow(wand.feather.pos.x, wand.feather.pos.y - 0.03, wand.feather.pos.z, 0.16, 0.16, 0, 0.36);
    shadows.commit(nShadows);
  }

  // ------------------------------------------------------------------------------------------- update

  const easeOutBack = (t) => {
    const c = 1.9;
    const u = t - 1;
    return 1 + (c + 1) * u * u * u + c * u * u;
  };

  function update(dt, env = {}) {
    const camera = env.camera || null;
    const time = env.time ?? sim.time;
    if (camera) {
      const m = camera.matrixWorld.elements;
      _right.set(m[0], m[1], m[2]);
      _up.set(m[4], m[5], m[6]);
    }
    const tint = material.uniforms.uTint.value;
    tint.lerp(sim.env && sim.env.mode === 'evening' ? C.tintEvening : C.tintDay, 1 - Math.exp(-4 * Math.max(dt, 0.001)));
    shadowMaterial.uniforms.uTint.value.setScalar(1);

    // sleeping cats breathe out slow z shapes
    const cats = sim.cats;
    for (let i = 0; i < cats.length; i++) {
      const cat = cats[i];
      if (!cat.asleep) continue;
      const st = stateOf(cat);
      if (time >= st.zAt) {
        st.zAt = time + (reduced ? 2.6 : 1.3);
        sleepZ(cat);
      }
    }

    let n = 0;
    const { pos, sr, color, mode } = parts;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const o = i * STRIDE;
      if (!P[o + ALIVE]) continue;
      let age = P[o + AGE] + dt;
      P[o + AGE] = age;
      const life = P[o + LIFE];
      if (age >= life) {
        P[o + ALIVE] = 0;
        anchorCat[i] = null;
        continue;
      }
      if (age < 0) continue;
      // motion
      const drag = P[o + DRAG];
      if (drag) {
        const k = Math.exp(-drag * dt);
        P[o + VX] *= k;
        P[o + VY] *= k;
        P[o + VZ] *= k;
      }
      P[o + VY] -= P[o + GRAV] * dt;
      P[o + PX] += P[o + VX] * dt;
      P[o + PY] += P[o + VY] * dt;
      P[o + PZ] += P[o + VZ] * dt;
      if (P[o + PY] < P[o + FLOOR]) {
        // came to rest on the ground
        P[o + PY] = P[o + FLOOR];
        P[o + VX] = P[o + VY] = P[o + VZ] = 0;
        P[o + GRAV] = 0;
        P[o + VROT] = 0;
        P[o + SWAY] = 0;
      }
      P[o + ROT] += P[o + VROT] * dt;
      const t = age / life;
      let x = P[o + PX];
      let y = P[o + PY];
      let z = P[o + PZ];
      const cat = anchorCat[i];
      if (cat) {
        anchorOf(cat, 'crown', _v);
        x += _v.x;
        y += _v.y;
        z += _v.z;
      }
      const sway = P[o + SWAY];
      if (sway) {
        const s = Math.sin(age * P[o + SWAYF] + P[o + PHASE]) * sway;
        x += _right.x * s;
        y += _right.y * s;
        z += _right.z * s;
      }
      const bob = P[o + BOB];
      if (bob) y += Math.sin(age * P[o + SWAYF]) * bob;
      let size = P[o + S0] + (P[o + S1] - P[o + S0]) * (1 - (1 - t) * (1 - t));
      if (P[o + POP] && age < 0.22) size *= easeOutBack(age / 0.22);
      let rot = P[o + ROT];
      if (P[o + ALIGN]) {
        const vx = P[o + VX];
        const vy = P[o + VY];
        const vz = P[o + VZ];
        const sx = vx * _right.x + vy * _right.y + vz * _right.z;
        const sy = vx * _up.x + vy * _up.y + vz * _up.z;
        if (sx * sx + sy * sy > 1e-8) {
          rot = Math.atan2(sy, sx);
          P[o + ROT] = rot;
        }
      }
      const a = P[o + ALPHA] * Math.min(1, t / P[o + FIN]) * Math.min(1, (1 - t) / P[o + FOUT]);
      pos[n * 3] = x;
      pos[n * 3 + 1] = y;
      pos[n * 3 + 2] = z;
      sr[n * 4] = size;
      sr[n * 4 + 1] = size * P[o + ASPECT];
      sr[n * 4 + 2] = rot;
      sr[n * 4 + 3] = P[o + CELL];
      color[n * 4] = P[o + CR];
      color[n * 4 + 1] = P[o + CG];
      color[n * 4 + 2] = P[o + CB];
      color[n * 4 + 3] = a;
      mode[n * 2] = P[o + ADD];
      mode[n * 2 + 1] = P[o + FLAT];
      n++;
    }
    live = n;
    parts.commit(n);
    updateShadows();
  }

  function setReducedMotion(on) {
    reduced = !!on;
  }

  function dispose() {
    for (const off of offs) off();
    offs.length = 0;
    shadows.geo.dispose();
    parts.geo.dispose();
    quad.dispose();
    material.dispose();
    shadowMaterial.dispose();
    atlas.dispose();
    catState.clear();
    anchorCat.fill(null);
    group.clear();
    if (group.parent) group.parent.remove(group);
  }

  return {
    group,
    update,
    setReducedMotion,
    dispose,
    /** live counts, for the debug overlay and the lab: { particles, shadows, drawCalls } (the same object every time) */
    get stats() {
      stats.particles = live;
      stats.shadows = nShadows;
      return stats;
    },
  };
}
