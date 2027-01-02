// Geometry and colour helpers for the room: palette pairs (day + evening per vertex), a chamfered box,
// a merged-geometry builder, and the "paint" material that crossfades the two vertex colours with one uniform.
import * as THREE from 'three';
import { PALETTE } from '../palette.js';

// ------------------------------------------------------------------------------------------------ colour

const _a = new THREE.Color();
const _b = new THREE.Color();
const lin = (hex) => {
  _a.set(hex);
  return [_a.r, _a.g, _a.b];
};
// Tokens without an evening value (toys.*, fx.*) are dimmed the way the cream trim dims at dusk.
const DUSK = (() => {
  const d = lin(PALETTE.day.trim);
  const e = lin(PALETTE.evening.trim);
  return [e[0] / d[0], e[1] / d[1], e[2] / d[2]];
})();

function resolve(token) {
  if (token.includes('.')) {
    const [group, key] = token.split('.');
    const d = lin(PALETTE[group][key]);
    return { d, e: [d[0] * DUSK[0], d[1] * DUSK[1], d[2] * DUSK[2]] };
  }
  return { d: lin(PALETTE.day[token]), e: lin(PALETTE.evening[token]) };
}

const cache = new Map();
/**
 * A day/evening colour pair from palette tokens. k scales brightness; (mix, t) blends toward a second token.
 * @returns {{ d: number[], e: number[] }} linear RGB triples
 */
export function col(token, k = 1, mix = null, t = 0) {
  const key = `${token}|${k}|${mix}|${t}`;
  let c = cache.get(key);
  if (c) return c;
  const a = resolve(token);
  const b = mix ? resolve(mix) : a;
  const f = (x, y) => (x + (y - x) * t) * k;
  c = { d: a.d.map((v, i) => f(v, b.d[i])), e: a.e.map((v, i) => f(v, b.e[i])) };
  cache.set(key, c);
  return c;
}

/** Deterministic 0..1 hash from two numbers (positions, indices). */
export function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// --------------------------------------------------------------------------------------------- geometry

const _p = new THREE.Vector3();
const _n = new THREE.Vector3();

/** A box with chamfered, smooth-shaded edges (seg 1 = one bevel facet, 2+ = rounder). Centred on the origin. */
export function roundedBox(w, h, d, r = 0.02, seg = 1) {
  r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  if (!(r > 0.001)) return new THREE.BoxGeometry(w, h, d).toNonIndexed();
  const s = seg * 2 + 1;
  const src = new THREE.BoxGeometry(1, 1, 1, s, s, s);
  const g = src.toNonIndexed();
  src.dispose();
  const half = 0.5 / s;
  const bx = w / 2 - r;
  const by = h / 2 - r;
  const bz = d / 2 - r;
  const pos = g.attributes.position.array;
  const nor = g.attributes.normal.array;
  for (let i = 0; i < pos.length; i += 3) {
    _p.set(pos[i], pos[i + 1], pos[i + 2]);
    _n.set(_p.x - Math.sign(_p.x) * half, _p.y - Math.sign(_p.y) * half, _p.z - Math.sign(_p.z) * half).normalize();
    pos[i] = bx * Math.sign(_p.x) + _n.x * r;
    pos[i + 1] = by * Math.sign(_p.y) + _n.y * r;
    pos[i + 2] = bz * Math.sign(_p.z) + _n.z * r;
    nor[i] = _n.x;
    nor[i + 1] = _n.y;
    nor[i + 2] = _n.z;
  }
  g.deleteAttribute('uv');
  return g;
}

/** A rope-wrapped post: a lathe with a scalloped profile. Base at y = 0. */
export function sisalPost(r, h, seg = 12) {
  const pts = [];
  const rows = Math.max(4, Math.round(h / 0.03));
  for (let i = 0; i <= rows * 2; i++) {
    const y = (h * i) / (rows * 2);
    pts.push(new THREE.Vector2(i % 2 ? r + 0.006 : r - 0.004, y));
  }
  return new THREE.LatheGeometry(pts, seg);
}

/** Rounded rectangle outline as a THREE.Shape (in the XY plane, centred). */
export function roundRectShape(w, h, r, target = new THREE.Shape()) {
  const x = -w / 2;
  const y = -h / 2;
  r = Math.min(r, w / 2, h / 2);
  target.moveTo(x + r, y);
  target.lineTo(x + w - r, y);
  target.quadraticCurveTo(x + w, y, x + w, y + r);
  target.lineTo(x + w, y + h - r);
  target.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  target.lineTo(x + r, y + h);
  target.quadraticCurveTo(x, y + h, x, y + h - r);
  target.lineTo(x, y + r);
  target.quadraticCurveTo(x, y, x + r, y);
  return target;
}

const _v = new THREE.Vector3();
const _nm = new THREE.Matrix3();

/** Collects transformed geometry with a day and an evening colour per vertex and merges it into one mesh. */
export class GeoBuilder {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.cd = [];
    this.ce = [];
    this.base = new THREE.Matrix4();
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._t = new THREE.Vector3();
    this._s = new THREE.Vector3();
  }

  /** Sets the frame (matrix) that following pieces are placed in. */
  frame(x = 0, y = 0, z = 0, yaw = 0) {
    this.base.makeRotationY(yaw).setPosition(x, y, z);
    return this;
  }

  /** Adds (and disposes) a geometry under base * matrix. */
  add(geo, matrix, c) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!g.attributes.normal) g.computeVertexNormals();
    const p = g.attributes.position;
    const n = g.attributes.normal;
    _nm.getNormalMatrix(matrix);
    const flip = matrix.determinant() < 0;
    const start = this.pos.length;
    for (let i = 0; i < p.count; i++) {
      _v.fromBufferAttribute(p, i).applyMatrix4(matrix);
      this.pos.push(_v.x, _v.y, _v.z);
      _v.fromBufferAttribute(n, i).applyMatrix3(_nm).normalize();
      this.nor.push(_v.x, _v.y, _v.z);
      this.cd.push(c.d[0], c.d[1], c.d[2]);
      this.ce.push(c.e[0], c.e[1], c.e[2]);
    }
    if (flip) {
      // keep the winding outward-facing under mirrored transforms
      for (let i = start; i < this.pos.length; i += 9) {
        for (const arr of [this.pos, this.nor]) {
          for (let k = 0; k < 3; k++) {
            const t = arr[i + 3 + k];
            arr[i + 3 + k] = arr[i + 6 + k];
            arr[i + 6 + k] = t;
          }
        }
      }
    }
    if (g !== geo) g.dispose();
    geo.dispose();
  }

  put(geo, c, x, y, z, o = {}) {
    this._m.compose(this._t.set(x, y, z), this._q.setFromEuler(this._e.set(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ')), this._s.set(o.sx ?? 1, o.sy ?? 1, o.sz ?? 1));
    this._m.premultiply(this.base);
    this.add(geo, this._m, c);
  }

  /** Chamfered box with its BOTTOM at y (before any rotation, which is about the box centre). */
  box(c, w, h, d, x, y, z, o = {}) {
    this.put(roundedBox(w, h, d, o.r ?? 0.02, o.seg ?? 1), c, x, y + h / 2, z, o);
  }

  /** Cylinder / cone frustum with its bottom at y. */
  cyl(c, rTop, rBottom, h, x, y, z, o = {}) {
    this.put(new THREE.CylinderGeometry(rTop, rBottom, h, o.seg ?? 16, 1, !!o.open), c, x, y + h / 2, z, o);
  }

  sph(c, r, x, y, z, o = {}) {
    this.put(new THREE.SphereGeometry(r, o.seg ?? 14, o.rows ?? 10), c, x, y, z, o);
  }

  get triangles() {
    return this.pos.length / 9;
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.cd, 3));
    g.setAttribute('colorB', new THREE.Float32BufferAttribute(this.ce, 3));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    this.pos = this.nor = this.cd = this.ce = null;
    return g;
  }
}

// --------------------------------------------------------------------------------------------- material

/**
 * Matte vertex-coloured material whose colour is mix(color, colorB, uEve). All paint materials share the
 * one `eve` uniform object, so the whole room crossfades by writing eve.value.
 */
export function paintMaterial(eve, opts = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, ...opts });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uEve = eve;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 colorB;\nuniform float uEve;')
      .replace('#include <color_vertex>', '#include <color_vertex>\n#ifdef USE_COLOR\n\tvColor.rgb = mix( vColor.rgb, colorB, uEve );\n#endif');
  };
  m.customProgramCacheKey = () => 'room-paint';
  return m;
}
