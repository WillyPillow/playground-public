// The coat: a procedural 3D pattern, evaluated in the cat's rest pose and baked into a small atlas.
// Because the pattern is a function of position, stripes and patches run across torso, legs and
// tail without seams, and every pattern type is a few lines of maths seeded by genome.seed.
import * as THREE from 'three';
import { fbm3, noise3, smooth, clamp01 } from './mathx.js';

export const PART = { torso: 0, head: 1, legF: 2, legH: 3, tail: 4, ear: 5 };

// Atlas layout in texels.
export const ATLAS = {
  W: 512,
  H: 512,
  torso: { x: 0, y: 0, w: 256, h: 128 },
  head: { x: 256, y: 0, w: 256, h: 160 },
  legs: [
    { x: 0, y: 128, w: 64, h: 96 },
    { x: 64, y: 128, w: 64, h: 96 },
    { x: 128, y: 128, w: 64, h: 96 },
    { x: 192, y: 128, w: 64, h: 96 },
  ],
  tail: { x: 0, y: 224, w: 256, h: 16 },
  ears: [
    { x: 0, y: 248, w: 16, h: 8 },
    { x: 16, y: 248, w: 16, h: 8 },
  ],
};

const rgb = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b]; // linear
};

/**
 * @param {import('../../sim/types.js').CatGenome} genome
 * @returns {(out: number[], part: number, x: number, y: number, z: number, s: number) => void}
 *   linear RGB of the coat at a rest-pose point. Torso / legs / tail: rig space of a size-1 cat.
 *   Head and ears: head space (origin at the head centre). s = 0..1 along a leg or the tail.
 */
export function makeCoatFn(genome) {
  const c = genome.coat;
  const pat = c.pattern;
  const B = rgb(c.base);
  const S = rgb(c.secondary);
  const T = rgb(c.tertiary);
  const seed = (genome.seed * 7919) | 0;
  const o1 = (seed % 97) * 0.37;
  const o2 = (seed % 53) * 0.61;
  const mix = (out, a, b, t) => {
    out[0] = a[0] + (b[0] - a[0]) * t;
    out[1] = a[1] + (b[1] - a[1]) * t;
    out[2] = a[2] + (b[2] - a[2]) * t;
  };
  const over = (out, b, t) => {
    out[0] += (b[0] - out[0]) * t;
    out[1] += (b[1] - out[1]) * t;
    out[2] += (b[2] - out[2]) * t;
  };
  const light = [Math.min(1, B[0] * 1.25 + 0.03), Math.min(1, B[1] * 1.25 + 0.03), Math.min(1, B[2] * 1.25 + 0.03)];
  const tailTipWhite = seed % 2 === 0;

  return (out, part, x, y, z, s) => {
    // Shared masks.
    let under = 0; // belly / chest / chin
    let muzzle = 0;
    let paw = 0;
    let tip = 0;
    if (part === PART.torso) {
      // belly and chest; it stops short of the rump, so a sitting cat seen from behind has no pale patch
      under = smooth(0.215, 0.15, y - Math.max(0, z - 0.1) * 0.5) * smooth(-0.2, -0.11, z);
    } else if (part === PART.head) {
      const front = smooth(-0.01, 0.03, z);
      muzzle = smooth(0.052, 0.036, Math.hypot(x * 0.82, y + 0.036)) * front;
      under = smooth(-0.045, -0.062, y) * smooth(-0.04, 0.02, z);
    } else if (part === PART.legF || part === PART.legH) {
      paw = smooth(part === PART.legF ? 0.7 : 0.76, part === PART.legF ? 0.78 : 0.84, s);
    } else if (part === PART.tail) {
      tip = smooth(0.8, 0.86, s);
    }
    const pale = Math.max(under, muzzle);
    out[0] = B[0];
    out[1] = B[1];
    out[2] = B[2];

    if (pat === 'solid') {
      over(out, light, pale * 0.35);
    } else if (pat === 'tabby' || pat === 'spotted') {
      let m = 0;
      if (part === PART.torso) {
        const top = 1 - smooth(0.22, 0.16, y);
        if (pat === 'tabby') {
          const w = fbm3(x * 9 + o1, y * 9, z * 9 + o2, seed) - 0.5;
          const band = Math.sin((z + Math.abs(x) * 0.25 + (y - 0.22) * 0.3) * 86 + w * 5 + o1);
          m = smooth(0.15, 0.5, band) * top;
          m = Math.max(m, smooth(0.02, 0.012, Math.abs(x)) * smooth(0.25, 0.28, y)); // dorsal line
        } else {
          const n = noise3(x * 34 + o1, y * 34 + o2, z * 30, seed);
          m = smooth(0.6, 0.68, n) * top;
        }
      } else if (part === PART.legF || part === PART.legH) {
        m = smooth(0.35, 0.7, Math.sin(s * 30 + o1 + x * 20)) * smooth(0.18, 0.3, s) * (1 - paw) * (pat === 'tabby' ? 1 : 0.8);
      } else if (part === PART.tail) {
        m = Math.max(smooth(0.2, 0.6, Math.sin(s * 34 + o2)), smooth(0.86, 0.92, s));
        tip = 0;
      } else if (part === PART.head) {
        // forehead "M": bars running back over the skull, and a cheek stripe from the eye corner
        const bars = smooth(0.2, 0.6, Math.cos(x * 165)) * smooth(0.04, 0.058, y + z * 0.3) * smooth(0.075, 0.05, Math.abs(x));
        const cheek = smooth(0.3, 0.7, Math.sin((y + 0.02) * 150 + Math.abs(x) * 30)) * smooth(0.07, 0.085, Math.abs(x)) * smooth(0.03, -0.01, y) * smooth(-0.06, -0.03, y) * smooth(-0.03, 0.02, z);
        m = Math.max(bars, cheek * 0.9);
        if (pat === 'spotted') m = Math.max(bars * 0.8, smooth(0.62, 0.7, noise3(x * 40 + o1, y * 40, z * 40, seed)) * smooth(-0.01, -0.04, z));
      } else if (part === PART.ear) {
        m = 0.35;
      }
      over(out, S, m * 0.92);
      over(out, T, Math.max(pale, paw * 0.6) * 0.9);
    } else if (pat === 'tuxedo') {
      let w = 0;
      if (part === PART.torso) w = Math.max(smooth(0.19, 0.17, y), smooth(0.02, 0.0, y - 0.215 - (z - 0.12) * 1.3 + Math.abs(x) * 0.9));
      else if (part === PART.head) {
        const blaze = smooth(0.016, 0.01, Math.abs(x) - Math.max(0, 0.01 - y) * 0.5) * smooth(0.055, 0.035, y) * smooth(0, 0.03, z);
        w = Math.max(muzzle, under, blaze);
      } else if (part === PART.legF || part === PART.legH) w = paw;
      else if (part === PART.tail) w = tailTipWhite ? smooth(0.88, 0.92, s) : 0;
      mix(out, B, T, w);
    } else if (part === PART.ear && pat !== 'point' && pat !== 'calico' && pat !== 'tortie') {
      // plain ear
    } else if (pat === 'bicolor') {
      let w = 0;
      if (part === PART.torso) w = smooth(0.012, -0.012, y - 0.225 - (fbm3(x * 7 + o1, y * 3, z * 7 + o2, seed) - 0.5) * 0.12 + Math.max(0, z - 0.08) * 0.5);
      else if (part === PART.head) w = Math.max(muzzle, under, smooth(0.006, -0.006, y + 0.012 - Math.abs(x) * 0.75 + Math.max(0, -z) * 2), smooth(0.02, 0.012, Math.abs(x)) * smooth(0, 0.03, z));
      else if (part === PART.legF || part === PART.legH) w = smooth(0.3, 0.4, s + (fbm3(x * 9, y * 9 + o1, z * 9, seed) - 0.5) * 0.3);
      else if (part === PART.tail) w = smooth(0.84, 0.9, s);
      mix(out, B, T, w);
    } else if (pat === 'calico') {
      // base is the white; secondary and tertiary are the patches
      let px = x;
      let py = y;
      let pz = z;
      let f = 8;
      if (part === PART.head || part === PART.ear) {
        f = 13;
        px += 3.1;
        py += 1.7;
      } else if (part === PART.tail) {
        f = 5;
        px = s * 0.5;
        py = 0.3;
        pz = 0.1;
      }
      const a = fbm3(px * f + o1, py * f + o2, pz * f, seed);
      const b = fbm3(px * f + 31.4 + o2, py * f + 5.2, pz * f + o1, seed + 5);
      const keep = (1 - pale) * (1 - paw);
      const wa = smooth(0.54, 0.57, a) * keep;
      const wb = smooth(0.58, 0.61, b) * keep;
      over(out, S, wa);
      over(out, T, wb);
    } else if (pat === 'tortie') {
      let px = x;
      let py = y;
      let pz = z;
      if (part === PART.head || part === PART.ear) {
        px += 2.3;
        pz += 1.1;
      } else if (part === PART.tail) {
        px = s * 0.4;
        py = 0.1;
        pz = 0.2;
      }
      const a = fbm3(px * 21 + o1, py * 21 + o2, pz * 21, seed);
      const b = fbm3(px * 15 + 13.7, py * 15 + o1, pz * 15 + o2, seed + 9);
      over(out, S, smooth(0.47, 0.55, a) * 0.95);
      over(out, T, smooth(0.6, 0.66, b) * 0.9);
      if (part === PART.head) over(out, S, smooth(0.004, 0.012, x) * smooth(0.06, 0.03, Math.abs(x)) * smooth(-0.04, 0.0, y) * smooth(0, 0.03, z) * 0.7); // split face
    } else if (pat === 'point') {
      let w = 0;
      if (part === PART.head) w = smooth(0.105, 0.04, Math.hypot(x, y + 0.012, z - 0.085));
      else if (part === PART.ear) w = 1;
      else if (part === PART.legF || part === PART.legH) w = smooth(0.4, 0.8, s);
      else if (part === PART.tail) w = smooth(0.0, 0.3, s);
      else w = smooth(0.26, 0.31, y) * 0.18;
      mix(out, B, S, clamp01(w));
    }
  };
}

/**
 * Bakes the atlas. `sample(part, rect)` callbacks give the rest position of every texel.
 * @returns {{ texture: THREE.DataTexture, data: Uint8Array }}
 */
export function createAtlas() {
  const data = new Uint8Array(ATLAS.W * ATLAS.H * 4);
  const texture = new THREE.DataTexture(data, ATLAS.W, ATLAS.H, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return { texture, data };
}

const toSRGB = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));

export function putTexel(data, x, y, col) {
  const k = (y * ATLAS.W + x) * 4;
  data[k] = toSRGB(clamp01(col[0]));
  data[k + 1] = toSRGB(clamp01(col[1]));
  data[k + 2] = toSRGB(clamp01(col[2]));
  data[k + 3] = 255;
}
