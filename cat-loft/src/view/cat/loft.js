// Lofted tubes: the torso, the legs and the tail are tubes of elliptical rings swept along a
// Catmull-Rom spline through a handful of control points. The rings are rebuilt on the CPU every
// frame from the solved skeleton, which gives a supple, seam-free body (a spine that really bends,
// knees that stay round) for about 1600 vertices of work and a single draw call.
import * as THREE from 'three';
import { TAU } from './mathx.js';

/**
 * Ring placement along a tube with `n` control points: `perSpan` rings per span, with optional
 * rounded caps. A cap of { len, rings } closes the tube over `len` spans with a quarter-ellipse profile.
 * @returns {{ t: number[], mul: number[] }} spline parameter and radius multiplier per ring
 */
export function ringLayout(n, perSpan, capStart = null, capEnd = null) {
  const t = [];
  const mul = [];
  const t0 = capStart ? capStart.len : 0;
  const t1 = n - 1 - (capEnd ? capEnd.len : 0);
  if (capStart) {
    for (let j = 0; j < capStart.rings; j++) {
      const a = ((j / capStart.rings) * Math.PI) / 2;
      t.push(capStart.len * (1 - Math.cos(a)));
      mul.push(Math.sin(a));
    }
  }
  const count = Math.max(1, Math.round((t1 - t0) * perSpan));
  for (let j = 0; j <= count; j++) {
    t.push(t0 + ((t1 - t0) * j) / count);
    mul.push(1);
  }
  if (capEnd) {
    for (let j = capEnd.rings - 1; j >= 0; j--) {
      const a = ((j / capEnd.rings) * Math.PI) / 2;
      t.push(n - 1 - capEnd.len * (1 - Math.cos(a)));
      mul.push(Math.sin(a));
    }
  }
  return { t, mul };
}

/** Uniform Catmull-Rom basis at fraction f: position weights into `w`, derivative weights into `d`. */
function catmullWeights(f, w, d, k) {
  const f2 = f * f;
  const f3 = f2 * f;
  w[k] = 0.5 * (-f3 + 2 * f2 - f);
  w[k + 1] = 0.5 * (3 * f3 - 5 * f2 + 2);
  w[k + 2] = 0.5 * (-3 * f3 + 4 * f2 + f);
  w[k + 3] = 0.5 * (f3 - f2);
  d[k] = 0.5 * (-3 * f2 + 4 * f - 1);
  d[k + 1] = 0.5 * (9 * f2 - 10 * f);
  d[k + 2] = 0.5 * (-9 * f2 + 8 * f + 1);
  d[k + 3] = 0.5 * (3 * f2 - 2 * f);
}

export class Tube {
  /**
   * @param {number} n       number of control points
   * @param {{ t: number[], mul: number[] }} layout   from ringLayout()
   * @param {number} segs    quads around the tube (the seam vertex is duplicated for the UVs)
   */
  constructor(n, layout, segs) {
    this.n = n;
    this.segs = segs;
    this.rings = layout.t.length;
    // Control points: centre, half-width (ra, along the frame's side axis), half-height above (rt) and
    // below (rb) the centre line (along the frame's up axis), and twist about the tangent.
    this.px = new Float32Array(n);
    this.py = new Float32Array(n);
    this.pz = new Float32Array(n);
    this.ra = new Float32Array(n);
    this.rt = new Float32Array(n);
    this.rb = new Float32Array(n);
    this.tw = new Float32Array(n);
    /** Up-vector hint for the first ring; it is parallel-transported along the tube from there. */
    this.up = new Float32Array([0, 1, 0]);

    const R = this.rings;
    this.tParam = Float32Array.from(layout.t);
    this.mul = Float32Array.from(layout.mul);
    this.idx = new Uint8Array(R * 4);
    this.wp = new Float32Array(R * 4);
    this.wd = new Float32Array(R * 4);
    for (let r = 0; r < R; r++) {
      const i = Math.min(Math.floor(layout.t[r]), n - 2);
      this.idx[r * 4] = Math.max(i - 1, 0);
      this.idx[r * 4 + 1] = i;
      this.idx[r * 4 + 2] = i + 1;
      this.idx[r * 4 + 3] = Math.min(i + 2, n - 1);
      catmullWeights(layout.t[r] - i, this.wp, this.wd, r * 4);
    }
    // Per-ring results of the last fill(): centre, tangent, side and up axes, radii.
    this.c = new Float32Array(R * 3);
    this.tan = new Float32Array(R * 3);
    this.side = new Float32Array(R * 3);
    this.upv = new Float32Array(R * 3);
    this.rr = new Float32Array(R * 3);
    this.twr = new Float32Array(R);
    this.cosT = new Float32Array(segs + 1);
    this.sinT = new Float32Array(segs + 1);
    for (let j = 0; j <= segs; j++) {
      this.cosT[j] = Math.cos((j / segs) * TAU);
      this.sinT[j] = Math.sin((j / segs) * TAU);
    }
    this.offset = 0; // first vertex in the shared buffers
  }

  get vertexCount() {
    return this.rings * (this.segs + 1);
  }

  /** Index of the ring nearest to spline parameter t. */
  ringAt(t) {
    let best = 0;
    for (let r = 1; r < this.rings; r++) if (Math.abs(this.tParam[r] - t) < Math.abs(this.tParam[best] - t)) best = r;
    return best;
  }

  /**
   * Rebuilds the ring vertices and normals from the control points.
   * Angle 0 is the frame's up axis (the dorsal line), a quarter turn is the side axis (the cat's left).
   * Vertices are kept at or above `ground`, so a body resting on the floor flattens against it.
   */
  fill(pos, nor, ground) {
    const { rings: R, segs, idx, wp, wd, mul, c, tan, rr, twr, side, upv, px, py, pz, ra, rt, rb, tw, cosT, sinT } = this;
    for (let r = 0; r < R; r++) {
      const k = r * 4;
      const i0 = idx[k];
      const i1 = idx[k + 1];
      const i2 = idx[k + 2];
      const i3 = idx[k + 3];
      const a0 = wp[k];
      const a1 = wp[k + 1];
      const a2 = wp[k + 2];
      const a3 = wp[k + 3];
      const d0 = wd[k];
      const d1 = wd[k + 1];
      const d2 = wd[k + 2];
      const d3 = wd[k + 3];
      const o = r * 3;
      c[o] = a0 * px[i0] + a1 * px[i1] + a2 * px[i2] + a3 * px[i3];
      c[o + 1] = a0 * py[i0] + a1 * py[i1] + a2 * py[i2] + a3 * py[i3];
      c[o + 2] = a0 * pz[i0] + a1 * pz[i1] + a2 * pz[i2] + a3 * pz[i3];
      const tx = d0 * px[i0] + d1 * px[i1] + d2 * px[i2] + d3 * px[i3];
      const ty = d0 * py[i0] + d1 * py[i1] + d2 * py[i2] + d3 * py[i3];
      const tz = d0 * pz[i0] + d1 * pz[i1] + d2 * pz[i2] + d3 * pz[i3];
      const tl = 1 / Math.sqrt(tx * tx + ty * ty + tz * tz + 1e-14);
      tan[o] = tx * tl;
      tan[o + 1] = ty * tl;
      tan[o + 2] = tz * tl;
      const m = mul[r];
      rr[o] = m * (a0 * ra[i0] + a1 * ra[i1] + a2 * ra[i2] + a3 * ra[i3]);
      rr[o + 1] = m * (a0 * rt[i0] + a1 * rt[i1] + a2 * rt[i2] + a3 * rt[i3]);
      rr[o + 2] = m * (a0 * rb[i0] + a1 * rb[i1] + a2 * rb[i2] + a3 * rb[i3]);
      twr[r] = a0 * tw[i0] + a1 * tw[i1] + a2 * tw[i2] + a3 * tw[i3];
    }

    let ux = this.up[0];
    let uy = this.up[1];
    let uz = this.up[2];
    let v = this.offset * 3;
    for (let r = 0; r < R; r++) {
      const o = r * 3;
      const tx = tan[o];
      const ty = tan[o + 1];
      const tz = tan[o + 2];
      // Parallel transport: keep the previous up vector, minus whatever now points along the tangent.
      const d = ux * tx + uy * ty + uz * tz;
      const nx = ux - tx * d;
      const ny = uy - ty * d;
      const nz = uz - tz * d;
      const l2 = nx * nx + ny * ny + nz * nz;
      if (l2 > 1e-8) {
        const l = 1 / Math.sqrt(l2);
        ux = nx * l;
        uy = ny * l;
        uz = nz * l;
      } else {
        // The hint is parallel to the tangent: fall back to any perpendicular axis.
        const ax = Math.abs(tx) < 0.8 ? 1 : 0;
        const az = ax ? 0 : 1;
        const dd = ax * tx + az * tz;
        const bx = ax - tx * dd;
        const by = -ty * dd;
        const bz = az - tz * dd;
        const l = 1 / Math.sqrt(bx * bx + by * by + bz * bz);
        ux = bx * l;
        uy = by * l;
        uz = bz * l;
      }
      let sx = uy * tz - uz * ty;
      let sy = uz * tx - ux * tz;
      let sz = ux * ty - uy * tx;
      let Ux = ux;
      let Uy = uy;
      let Uz = uz;
      const a = twr[r];
      if (a !== 0) {
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const qx = sx * ca + ux * sa;
        const qy = sy * ca + uy * sa;
        const qz = sz * ca + uz * sa;
        Ux = ux * ca - sx * sa;
        Uy = uy * ca - sy * sa;
        Uz = uz * ca - sz * sa;
        sx = qx;
        sy = qy;
        sz = qz;
      }
      side[o] = sx;
      side[o + 1] = sy;
      side[o + 2] = sz;
      upv[o] = Ux;
      upv[o + 1] = Uy;
      upv[o + 2] = Uz;

      // How fast the tube widens along its length; tilts the normals on tapers and caps.
      const p = (r > 0 ? r - 1 : r) * 3;
      const q = (r < R - 1 ? r + 1 : r) * 3;
      const ex = c[q] - c[p];
      const ey = c[q + 1] - c[p + 1];
      const ez = c[q + 2] - c[p + 2];
      const dist = Math.sqrt(ex * ex + ey * ey + ez * ez);
      const rq = rr[q] * 0.5 + (rr[q + 1] + rr[q + 2]) * 0.25;
      const rp = rr[p] * 0.5 + (rr[p + 1] + rr[p + 2]) * 0.25;
      const slope = dist > 1e-7 ? (rq - rp) / dist : 0;

      const A = rr[o];
      const Bt = rr[o + 1];
      const Bb = rr[o + 2];
      const cx = c[o];
      const cy = c[o + 1];
      const cz = c[o + 2];
      for (let j = 0; j <= segs; j++) {
        const cs = cosT[j];
        const sn = sinT[j];
        const B = cs >= 0 ? Bt : Bb;
        const os = sn * A;
        const ou = cs * B;
        const y = cy + sy * os + Uy * ou;
        pos[v] = cx + sx * os + Ux * ou;
        pos[v + 1] = y < ground ? ground : y;
        pos[v + 2] = cz + sz * os + Uz * ou;
        let ns = sn * B;
        let nu = cs * A;
        const nl = Math.sqrt(ns * ns + nu * nu);
        if (nl > 1e-9) {
          ns /= nl;
          nu /= nl;
        }
        const Nx = sx * ns + Ux * nu - tx * slope;
        const Ny = sy * ns + Uy * nu - ty * slope;
        const Nz = sz * ns + Uz * nu - tz * slope;
        const il = 1 / Math.sqrt(Nx * Nx + Ny * Ny + Nz * Nz + 1e-14);
        nor[v] = Nx * il;
        nor[v + 1] = Ny * il;
        nor[v + 2] = Nz * il;
        v += 3;
      }
    }
  }

  /**
   * A point on the tube surface for the control points as they are now, assuming the tube lies in a
   * plane of constant x (true for every tube in the rest pose). Used to bake the coat texture.
   * @param {number} along   0..1 along the tube (uniform in spline parameter)
   * @param {number} around  0..1 around it, starting at the up axis
   * @param {Float32Array} out  xyz
   */
  restPoint(along, around, out) {
    const { n, px, py, pz, ra, rt, rb } = this;
    const t = along * (n - 1);
    const i = Math.min(Math.floor(t), n - 2);
    catmullWeights(t - i, _w, _d, 0);
    const i0 = Math.max(i - 1, 0);
    const i2 = i + 1;
    const i3 = Math.min(i + 2, n - 1);
    const cx = _w[0] * px[i0] + _w[1] * px[i] + _w[2] * px[i2] + _w[3] * px[i3];
    const cy = _w[0] * py[i0] + _w[1] * py[i] + _w[2] * py[i2] + _w[3] * py[i3];
    const cz = _w[0] * pz[i0] + _w[1] * pz[i] + _w[2] * pz[i2] + _w[3] * pz[i3];
    let ty = _d[0] * py[i0] + _d[1] * py[i] + _d[2] * py[i2] + _d[3] * py[i3];
    let tz = _d[0] * pz[i0] + _d[1] * pz[i] + _d[2] * pz[i2] + _d[3] * pz[i3];
    const tl = 1 / Math.sqrt(ty * ty + tz * tz + 1e-14);
    ty *= tl;
    tz *= tl;
    const A = _w[0] * ra[i0] + _w[1] * ra[i] + _w[2] * ra[i2] + _w[3] * ra[i3];
    const cs = Math.cos(around * TAU);
    const sn = Math.sin(around * TAU);
    const B = cs >= 0 ? _w[0] * rt[i0] + _w[1] * rt[i] + _w[2] * rt[i2] + _w[3] * rt[i3] : _w[0] * rb[i0] + _w[1] * rb[i] + _w[2] * rb[i2] + _w[3] * rb[i3];
    // side = +X, up = tangent x side = (0, tz, -ty)
    out[0] = cx + sn * A;
    out[1] = cy + tz * cs * B;
    out[2] = cz - ty * cs * B;
    return out;
  }
}

const _w = new Float32Array(4);
const _d = new Float32Array(4);

/**
 * Packs several tubes into one indexed BufferGeometry (positions and normals are dynamic).
 * @param {{ tube: Tube, rect: { x: number, y: number, w: number, h: number } }[]} parts  rect = texels in the atlas
 * @returns {{ geometry: THREE.BufferGeometry, faceTube: Uint8Array }} faceTube maps triangle -> index into parts
 */
export function buildSkin(parts, atlasW, atlasH) {
  let verts = 0;
  let tris = 0;
  for (const { tube } of parts) {
    tube.offset = verts;
    verts += tube.vertexCount;
    tris += (tube.rings - 1) * tube.segs * 2;
  }
  const pos = new Float32Array(verts * 3);
  const nor = new Float32Array(verts * 3);
  const uv = new Float32Array(verts * 2);
  const index = new Uint16Array(tris * 3);
  const faceTube = new Uint8Array(tris);
  let ii = 0;
  let fi = 0;
  parts.forEach(({ tube, rect }, partIndex) => {
    const cols = tube.segs + 1;
    for (let r = 0; r < tube.rings; r++) {
      const along = tube.tParam[r] / (tube.n - 1);
      for (let j = 0; j <= tube.segs; j++) {
        const k = (tube.offset + r * cols + j) * 2;
        uv[k] = (rect.x + 0.5 + along * (rect.w - 1)) / atlasW;
        uv[k + 1] = (rect.y + 0.5 + (j / tube.segs) * (rect.h - 1)) / atlasH;
      }
    }
    for (let r = 0; r < tube.rings - 1; r++) {
      for (let j = 0; j < tube.segs; j++) {
        const a = tube.offset + r * cols + j;
        const b = a + cols;
        index[ii++] = a;
        index[ii++] = b;
        index[ii++] = a + 1;
        index[ii++] = a + 1;
        index[ii++] = b;
        index[ii++] = b + 1;
        faceTube[fi++] = partIndex;
        faceTube[fi++] = partIndex;
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pos, 3);
  const norAttr = new THREE.BufferAttribute(nor, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  norAttr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('normal', norAttr);
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return { geometry, faceTube };
}
