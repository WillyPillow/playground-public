// The things the player and the cats handle: throwables, treats, loose props, the laser dot, the feather wand
// and catnip. Mirrors sim.toys every frame and never changes it.
import * as THREE from 'three';
import { PALETTE } from './palette.js';
import { makeGround } from './fx/ground.js';

const T = PALETTE.toys;
const INK = PALETTE.fx.ink;
const CREAM = PALETTE.day.trim;

const _c1 = new THREE.Color();
const _c2 = new THREE.Color();
/** css colour between two palette colours */
function mix(a, b, t) {
  _c1.set(a);
  _c2.set(b);
  _c1.lerp(_c2, t);
  return `#${_c1.getHexString()}`;
}

function hash01(str, salt = 0) {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
function hashN(a, b, c) {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

const UP = new THREE.Vector3(0, 1, 0);
const WAND_ROD = 0.55;
const STRING_WIDTH = 0.009;
const CATNIP_FLAKES = 16;
const CATNIP_MAX = 8;
const BEAM_LENGTH = 0.9;

// How a kind lies once it has come to rest: 'ball' keeps rolling orientation, 'up' rights itself (+Y up),
// 'flat' lies on either face, 'side' lies with its axis horizontal.
const REST = { ball: 'ball', yarn: 'ball', mouse: 'up', treat: 'flat', mug: 'side', cup: 'side', pencilCup: 'side', pot: 'side', vase: 'side', remote: 'flat' };

/**
 * @param {{ sim: import('../sim/sim.js').Sim }} opts
 */
export function createToyViews({ sim, zoneLift = true }) {
  const visible = makeGround(sim.world, zoneLift);
  const group = new THREE.Group();
  group.name = 'toys';
  /** @type {Array<{ dispose: () => void }>} */
  const trash = [];
  const keep = (x) => {
    trash.push(x);
    return x;
  };
  const geos = new Map();
  const mats = new Map();
  const geo = (key, make) => {
    let g = geos.get(key);
    if (!g) geos.set(key, (g = keep(make())));
    return g;
  };
  const matte = (color, extra) => {
    const key = color + (extra ? JSON.stringify(extra) : '');
    let m = mats.get(key);
    if (!m) mats.set(key, (m = keep(new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, ...extra }))));
    return m;
  };
  const canvasTex = (w, h, draw) => {
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    draw(cv.getContext('2d'), w, h);
    const t = keep(new THREE.CanvasTexture(cv));
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const mesh = (g, m, parent, shadow = true) => {
    const o = new THREE.Mesh(g, m);
    o.castShadow = shadow;
    if (parent) parent.add(o);
    return o;
  };

  // ------------------------------------------------------------------------------------------- textures

  let ballMat = null;
  const getBallMat = () => {
    if (ballMat) return ballMat;
    const map = canvasTex(256, 128, (g, w, h) => {
      g.fillStyle = T.ball;
      g.fillRect(0, 0, w, h);
      g.fillStyle = mix(T.ball, CREAM, 0.35);
      g.fillRect(0, 0, w, h * 0.16);
      g.fillRect(0, h * 0.84, w, h * 0.16);
      // the slots: long dark openings round the middle with the brass bell glinting inside each
      const n = 4;
      for (let i = 0; i < n; i++) {
        const cx = ((i + 0.5) / n) * w;
        g.fillStyle = mix(T.ball, INK, 0.72);
        roundRect(g, cx - w * 0.085, h * 0.36, w * 0.17, h * 0.28, h * 0.14);
        g.fill();
        g.fillStyle = T.feather;
        g.beginPath();
        g.ellipse(cx, h * 0.5, w * 0.038, h * 0.105, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = mix(T.feather, CREAM, 0.7);
        g.beginPath();
        g.ellipse(cx - w * 0.012, h * 0.47, w * 0.012, h * 0.035, 0, 0, Math.PI * 2);
        g.fill();
      }
    });
    ballMat = keep(new THREE.MeshStandardMaterial({ map, roughness: 0.8, metalness: 0 }));
    return ballMat;
  };

  let yarnMat = null;
  const getYarnMat = () => {
    if (yarnMat) return yarnMat;
    const map = canvasTex(256, 128, (g, w, h) => {
      g.fillStyle = T.yarn;
      g.fillRect(0, 0, w, h);
      // wound strands: two crossing families of bands
      g.lineCap = 'butt';
      for (let pass = 0; pass < 2; pass++) {
        g.lineWidth = 9;
        g.strokeStyle = pass ? mix(T.yarn, CREAM, 0.32) : mix(T.yarn, INK, 0.22);
        for (let i = -4; i < 12; i++) {
          const x = (i / 8) * w + pass * 14;
          g.beginPath();
          g.moveTo(x, pass ? 0 : h);
          g.lineTo(x + w * 0.25, pass ? h : 0);
          g.stroke();
        }
      }
    });
    map.wrapS = THREE.RepeatWrapping;
    yarnMat = keep(new THREE.MeshStandardMaterial({ map, roughness: 0.95, metalness: 0 }));
    return yarnMat;
  };

  // ------------------------------------------------------------------------------------------- builders

  function buildBall(toy, inner) {
    const m = mesh(geo('sphere', () => new THREE.SphereGeometry(1, 28, 18)), getBallMat(), inner);
    m.scale.setScalar(toy.radius);
  }

  function buildYarn(toy, inner) {
    const r = toy.radius;
    const m = mesh(geo('sphere', () => new THREE.SphereGeometry(1, 28, 18)), getYarnMat(), inner);
    m.scale.setScalar(r * 0.96);
    // two proud wraps so the silhouette is not a perfect sphere
    const wrap = geo('yarnWrap', () => new THREE.TorusGeometry(0.93, 0.13, 8, 28));
    const light = matte(mix(T.yarn, CREAM, 0.25), { roughness: 0.95 });
    const dark = matte(mix(T.yarn, INK, 0.16), { roughness: 0.95 });
    const a = mesh(wrap, light, inner);
    a.scale.setScalar(r);
    a.rotation.set(0.5, 0.3, 0);
    const b = mesh(wrap, dark, inner);
    b.scale.setScalar(r);
    b.rotation.set(1.9, 1.2, 0.4);
    // the loose end
    const tail = geo('yarnEnd', () => {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.75, 0.55, 0.1),
        new THREE.Vector3(1.25, 0.5, 0.25),
        new THREE.Vector3(1.6, 0.05, 0.1),
        new THREE.Vector3(2.05, -0.2, -0.3),
        new THREE.Vector3(2.3, -0.1, -0.75),
      ]);
      return new THREE.TubeGeometry(curve, 16, 0.12, 6, false);
    });
    const t = mesh(tail, matte(T.yarn, { roughness: 0.95 }), inner);
    t.scale.setScalar(r);
  }

  function buildMouse(toy, inner) {
    const r = toy.radius;
    const body = geo('mouseBody', () => {
      // teardrop along +Z: round rump, pointed nose
      const pts = [];
      const prof = [
        [0.0, -1.0],
        [0.42, -0.92],
        [0.7, -0.62],
        [0.8, -0.2],
        [0.74, 0.25],
        [0.55, 0.7],
        [0.3, 1.08],
        [0.12, 1.3],
        [0.0, 1.36],
      ];
      for (const [x, y] of prof) pts.push(new THREE.Vector2(x, y));
      const g = new THREE.LatheGeometry(pts, 20);
      g.rotateX(Math.PI / 2);
      g.scale(1, 0.82, 1);
      return g;
    });
    const grey = matte(T.mouse, { roughness: 0.95 });
    const b = mesh(body, grey, inner);
    b.scale.setScalar(r);
    const earG = geo('mouseEar', () => {
      const g = new THREE.SphereGeometry(1, 14, 10);
      g.scale(1, 1, 0.3);
      return g;
    });
    const pink = matte(T.mouseEar, { roughness: 0.95 });
    for (const s of [-1, 1]) {
      const e = mesh(earG, pink, inner);
      e.scale.setScalar(r * 0.42);
      e.position.set(s * r * 0.5, r * 0.62, r * 0.42);
      e.rotation.set(-0.25, s * 0.5, 0);
    }
    const dot = geo('sphereLow', () => new THREE.SphereGeometry(1, 10, 8));
    const nose = mesh(dot, pink, inner, false);
    nose.scale.setScalar(r * 0.14);
    nose.position.set(0, r * 0.02, r * 1.36);
    const ink = matte(INK, { roughness: 0.8 });
    for (const s of [-1, 1]) {
      const e = mesh(dot, ink, inner, false);
      e.scale.setScalar(r * 0.11);
      e.position.set(s * r * 0.3, r * 0.33, r * 0.98);
    }
    const tail = geo('mouseTail', () => {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.2, -0.9),
        new THREE.Vector3(0.1, -0.45, -1.5),
        new THREE.Vector3(0.55, -0.6, -1.95),
        new THREE.Vector3(1.0, -0.6, -2.1),
        new THREE.Vector3(1.35, -0.5, -1.8),
      ]);
      return new THREE.TubeGeometry(curve, 16, 0.085, 6, false);
    });
    const t = mesh(tail, matte(T.string), inner);
    t.scale.setScalar(r);
  }

  function buildTreat(toy, inner) {
    // a fish-shaped biscuit, drawn a little larger than its collision sphere so it reads at play distance
    const g = geo('treat', () => {
      const s = new THREE.Shape();
      s.moveTo(1.0, 0);
      s.bezierCurveTo(0.85, 0.62, 0.0, 0.72, -0.45, 0.18);
      s.lineTo(-1.0, 0.62);
      s.lineTo(-0.82, 0);
      s.lineTo(-1.0, -0.62);
      s.lineTo(-0.45, -0.18);
      s.bezierCurveTo(0.0, -0.72, 0.85, -0.62, 1.0, 0);
      const e = new THREE.ExtrudeGeometry(s, { depth: 0.26, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.1, bevelSegments: 2, curveSegments: 8 });
      e.translate(0, 0, -0.13);
      e.rotateX(-Math.PI / 2);
      return e;
    });
    const m = mesh(g, matte(T.treat), inner);
    const k = toy.radius * 2;
    m.scale.setScalar(k);
    const eye = mesh(geo('sphereLow', () => new THREE.SphereGeometry(1, 10, 8)), matte(mix(T.treat, INK, 0.55)), inner, false);
    eye.scale.setScalar(k * 0.13);
    eye.position.set(k * 0.5, k * 0.22, -k * 0.12);
    return { height: k * 0.46, bodyR: k * 0.23 };
  }

  const lathe = (pts, seg = 20) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);

  // Props are built with the origin at the centre of the base and +Y up, in real metres.
  function buildProp(toy, inner) {
    const kind = toy.propKind;
    const r = toy.radius;
    const h = toy.height ?? 0.1;
    const color = toy.color || T.ball;
    const main = matte(color);
    const dark = matte(mix(color, INK, 0.5));
    const key = `${kind}:${r}:${h}`;
    let bodyR = r;
    if (kind === 'mug') {
      bodyR = r * 0.84;
      const b = bodyR;
      mesh(geo(key, () => lathe([[0, 0], [b * 0.86, 0], [b, b * 0.16], [b, h - 0.006], [b * 0.96, h], [b * 0.82, h], [b * 0.8, h - 0.012], [0, h - 0.012]])), main, inner);
      const top = mesh(geo(key + 'in', () => new THREE.CircleGeometry(b * 0.8, 20).rotateX(-Math.PI / 2)), dark, inner, false);
      top.position.y = h - 0.011;
      const handle = mesh(geo(key + 'h', () => new THREE.TorusGeometry(h * 0.27, h * 0.085, 8, 14, Math.PI)), main, inner);
      handle.rotation.z = -Math.PI / 2;
      handle.position.set(b * 0.96, h * 0.5, 0);
    } else if (kind === 'cup' || kind === 'pencilCup') {
      bodyR = r * 0.9;
      const b = bodyR;
      mesh(geo(key, () => lathe([[0, 0], [b * 0.88, 0], [b, b * 0.14], [b, h], [b * 0.84, h], [b * 0.84, h * 0.6], [0, h * 0.6]])), main, inner);
      const pg = geo('pencil', () => new THREE.CylinderGeometry(0.008, 0.008, 1, 6).translate(0, 0.5, 0));
      const tipG = geo('pencilTip', () => new THREE.ConeGeometry(0.008, 0.018, 6).translate(0, 0.009, 0));
      const cols = [T.feather, T.featherTip, T.ball];
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.4;
        const len = h * (1.25 + 0.14 * i);
        const p = new THREE.Group();
        p.position.set(Math.cos(a) * b * 0.3, h * 0.2, Math.sin(a) * b * 0.3);
        p.rotation.set(Math.sin(a) * 0.22, 0, -Math.cos(a) * 0.22);
        const s = mesh(pg, matte(cols[i]), p);
        s.scale.y = len;
        const tip = mesh(tipG, matte(mix(PALETTE.day.wood, CREAM, 0.2)), p, false);
        tip.position.y = len;
        inner.add(p);
      }
    } else if (kind === 'pot') {
      bodyR = r * 0.86;
      const b = r;
      mesh(geo(key, () => lathe([[0, 0], [b * 0.62, 0], [b * 0.7, 0.008], [b * 0.9, h * 0.72], [b, h * 0.74], [b, h], [b * 0.82, h], [b * 0.82, h * 0.86], [0, h * 0.86]])), main, inner);
      const soil = mesh(geo(key + 'soil', () => new THREE.CircleGeometry(b * 0.82, 16).rotateX(-Math.PI / 2)), matte(mix(PALETTE.day.woodDark, INK, 0.45)), inner, false);
      soil.position.y = h * 0.87;
      const leafG = geo('potLeaf', () => {
        const g = new THREE.SphereGeometry(1, 12, 8);
        g.scale(0.55, 1, 0.3);
        g.translate(0, 0.9, 0);
        return g;
      });
      const green = [T.catnip, mix(T.catnip, T.feather, 0.3), mix(T.catnip, PALETTE.day.sofa, 0.35)];
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.3;
        const leaf = mesh(leafG, matte(green[i % 3]), inner);
        leaf.scale.setScalar(h * (i === 0 ? 0.5 : 0.4));
        leaf.position.set(Math.cos(a) * b * 0.18, h * 0.84, Math.sin(a) * b * 0.18);
        leaf.rotation.set(0, -a, i === 0 ? 0.08 : -0.55, 'YXZ');
      }
    } else if (kind === 'vase') {
      bodyR = r;
      const b = r;
      mesh(geo(key, () => lathe([[0, 0], [b * 0.55, 0], [b * 0.66, 0.006], [b * 0.98, h * 0.26], [b, h * 0.38], [b * 0.82, h * 0.6], [b * 0.44, h * 0.8], [b * 0.42, h * 0.9], [b * 0.6, h], [b * 0.46, h], [b * 0.3, h * 0.9], [0, h * 0.9]], 24)), main, inner);
      const band = mesh(geo(key + 'band', () => new THREE.CylinderGeometry(b * 1.01, b * 1.01, h * 0.07, 24, 1, true)), matte(mix(color, CREAM, 0.55)), inner, false);
      band.position.y = h * 0.34;
    } else {
      // remote (and anything unknown): a soft-cornered slab lying flat
      const len = Math.max(r * 4, 0.1);
      const wid = Math.max(r * 1.45, 0.04);
      bodyR = h / 2;
      const g = geo(key, () => {
        const s = new THREE.Shape();
        const hw = wid / 2 - 0.004;
        const hl = len / 2 - 0.004;
        const cr = Math.min(hw, 0.014);
        s.moveTo(-hw + cr, -hl);
        s.lineTo(hw - cr, -hl);
        s.quadraticCurveTo(hw, -hl, hw, -hl + cr);
        s.lineTo(hw, hl - cr);
        s.quadraticCurveTo(hw, hl, hw - cr, hl);
        s.lineTo(-hw + cr, hl);
        s.quadraticCurveTo(-hw, hl, -hw, hl - cr);
        s.lineTo(-hw, -hl + cr);
        s.quadraticCurveTo(-hw, -hl, -hw + cr, -hl);
        const e = new THREE.ExtrudeGeometry(s, { depth: h - 0.008, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2, curveSegments: 4 });
        e.translate(0, 0, 0.004);
        e.rotateX(-Math.PI / 2);
        return e;
      });
      mesh(g, main, inner);
      const btn = geo('remoteBtn', () => new THREE.CylinderGeometry(1, 1, 0.004, 12));
      const cols = [T.laser, T.feather, T.ball, CREAM];
      for (let i = 0; i < 4; i++) {
        const d = mesh(btn, matte(cols[i]), inner, false);
        const big = i === 0;
        d.scale.set(big ? wid * 0.2 : wid * 0.16, 1, big ? wid * 0.2 : wid * 0.16);
        d.position.set(0, h + 0.001, -len * 0.34 + i * len * 0.2);
      }
    }
    return { height: h, bodyR };
  }

  // ------------------------------------------------------------------------------------------- toy items

  /** @type {Map<object, any>} */
  const byToy = new Map();
  /** @type {any[]} */
  const views = [];
  let stamp = 0;

  function addView(toy) {
    const outer = new THREE.Group();
    const inner = new THREE.Group();
    outer.add(inner);
    const kind = toy.kind === 'prop' ? toy.propKind : toy.kind;
    let dims = null;
    if (toy.kind === 'ball') buildBall(toy, inner);
    else if (toy.kind === 'yarn') buildYarn(toy, inner);
    else if (toy.kind === 'mouse') buildMouse(toy, inner);
    else if (toy.kind === 'treat') dims = buildTreat(toy, inner);
    else dims = buildProp(toy, inner);
    const isProp = toy.kind === 'prop';
    const rest = REST[kind] || (isProp ? 'flat' : 'ball');
    const height = dims ? dims.height : toy.radius * 2;
    const v = {
      toy,
      outer,
      inner,
      isProp,
      rest,
      height,
      // height of the centre above the ground once lying at rest
      restHalf: rest === 'side' ? dims.bodyR : rest === 'flat' ? height / 2 : rest === 'up' ? toy.radius * 0.66 : toy.radius,
      free: isProp && !toy.fallen ? 0 : 1,
      settle: 0,
      q: new THREE.Quaternion(toy.rot.x, toy.rot.y, toy.rot.z, toy.rot.w),
      upright: new THREE.Quaternion().setFromAxisAngle(UP, hash01(toy.id) * Math.PI * 2),
      stamp: 0,
    };
    if (toy.kind === 'treat') v.upright.setFromAxisAngle(UP, hash01(toy.id) * Math.PI * 2);
    // props and treats are modelled from the base up; pivot them about their middle
    inner.position.y = dims ? -height / 2 : 0;
    if (toy.kind === 'treat') inner.position.y = 0;
    if (toy.kind === 'mouse') inner.position.y = 0;
    group.add(outer);
    byToy.set(toy, v);
    views.push(v);
    return v;
  }

  const _q = new THREE.Quaternion();
  const _qt = new THREE.Quaternion();
  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _v = new THREE.Vector3();
  const _w = new THREE.Vector3();

  function updateItem(v, dt) {
    const toy = v.toy;
    const p = toy.pos;
    const r = toy.radius;
    _q.set(toy.rot.x, toy.rot.y, toy.rot.z, toy.rot.w);
    // the rug has thickness but no collision: keep the toy's underside on its visible top
    const lift = Math.max(0, visible.zoneTop(p.x, p.z) + r - p.y);
    if (v.rest === 'ball') {
      v.outer.position.set(p.x, p.y + lift, p.z);
      v.outer.quaternion.copy(_q);
      return;
    }
    const held = !!toy.heldBy;
    const resting = toy.resting && !held;
    const wantFree = v.isProp && !toy.fallen && !held ? 0 : 1;
    v.free += (wantFree - v.free) * (1 - Math.exp(-14 * dt));
    if (Math.abs(wantFree - v.free) < 0.002) v.free = wantFree;
    const wantSettle = resting ? 1 : 0;
    v.settle += (wantSettle - v.settle) * (1 - Math.exp(-(resting ? 10 : 30) * dt));
    // where the free-tumbling orientation wants to come to rest
    _qt.copy(_q);
    if (resting || v.settle > 0.01) {
      _a.set(0, 1, 0).applyQuaternion(_q);
      if (v.rest === 'side') {
        _b.set(_a.x, 0, _a.z);
        if (_b.lengthSq() < 1e-4) _b.set(1, 0, 0);
        _b.normalize();
      } else if (v.rest === 'up') _b.set(0, 1, 0);
      else _b.set(0, _a.y < 0 ? -1 : 1, 0);
      _qt.setFromUnitVectors(_a, _b).multiply(_q);
    }
    if (resting) v.q.slerp(_qt, 1 - Math.exp(-12 * dt));
    else v.q.slerp(_q, 1 - Math.exp(-40 * dt));
    const y = p.y + (1 - v.free) * (v.height / 2 - r) + v.free * v.settle * (v.restHalf - r);
    v.outer.position.set(p.x, y + lift, p.z);
    if (v.free >= 1) v.outer.quaternion.copy(v.q);
    else v.outer.quaternion.copy(v.upright).slerp(v.q, v.free);
  }

  // ------------------------------------------------------------------------------------------- laser

  const laser = new THREE.Group();
  laser.visible = false;
  group.add(laser);
  const dotTex = canvasTex(64, 64, (g, w) => {
    const grd = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    grd.addColorStop(0, mix(T.laser, CREAM, 0.9));
    grd.addColorStop(0.28, mix(T.laser, CREAM, 0.6));
    grd.addColorStop(0.6, T.laser);
    grd.addColorStop(0.8, T.laser);
    grd.addColorStop(1, 'rgba(255,59,59,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, w);
  });
  const glowTex = canvasTex(64, 64, (g, w) => {
    const grd = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    grd.addColorStop(0, 'rgba(255,59,59,0.85)');
    grd.addColorStop(0.25, 'rgba(255,59,59,0.42)');
    grd.addColorStop(0.6, 'rgba(255,59,59,0.1)');
    grd.addColorStop(1, 'rgba(255,59,59,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, w);
  });
  const quad = keep(new THREE.PlaneGeometry(1, 1));
  const dotMat = keep(new THREE.MeshBasicMaterial({ map: dotTex, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  const glowMat = keep(new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  const laserGlow = new THREE.Mesh(quad, glowMat);
  const laserDot = new THREE.Mesh(quad, dotMat);
  laserGlow.renderOrder = 6;
  laserDot.renderOrder = 7;
  laser.add(laserGlow, laserDot);
  // the beam: a camera-facing sliver from the dot toward the pointer, brightest at the dot
  const beamGeo = keep(new THREE.BufferGeometry());
  const beamPos = new Float32Array(12);
  beamGeo.setAttribute('position', new THREE.BufferAttribute(beamPos, 3).setUsage(THREE.DynamicDrawUsage));
  beamGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2));
  beamGeo.setIndex([0, 1, 2, 2, 1, 3]);
  const beamTex = canvasTex(16, 64, (g, w, h) => {
    const grd = g.createLinearGradient(0, h, 0, 0);
    grd.addColorStop(0, 'rgba(255,59,59,0.38)');
    grd.addColorStop(0.35, 'rgba(255,59,59,0.14)');
    grd.addColorStop(1, 'rgba(255,59,59,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
    // soft sides
    g.globalCompositeOperation = 'destination-in';
    const side = g.createLinearGradient(0, 0, w, 0);
    side.addColorStop(0, 'rgba(0,0,0,0)');
    side.addColorStop(0.5, 'rgba(0,0,0,1)');
    side.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = side;
    g.fillRect(0, 0, w, h);
  });
  const beamMat = keep(new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.frustumCulled = false;
  beam.visible = false;
  beam.renderOrder = 6;
  group.add(beam);

  function updateLaser(time, camera) {
    const l = sim.toys.laser;
    laser.visible = l.on;
    beam.visible = l.on && !!camera;
    if (!l.on) return;
    _a.set(l.normal.x, l.normal.y, l.normal.z);
    if (_a.lengthSq() < 1e-6) _a.set(0, 1, 0);
    _a.normalize();
    // a very slight shimmer in size and place, like a hand-held pointer
    const jx = Math.sin(time * 37.1) * 0.0012 + Math.sin(time * 91.7) * 0.0006;
    const jz = Math.cos(time * 43.3) * 0.0012 + Math.sin(time * 77.9) * 0.0006;
    const ly = _a.y > 0.5 ? Math.max(l.pos.y, visible.zoneTop(l.pos.x, l.pos.z)) : l.pos.y;
    laser.position.set(l.pos.x + _a.x * 0.001, ly + _a.y * 0.001, l.pos.z + _a.z * 0.001);
    laser.quaternion.setFromUnitVectors(_w.set(0, 0, 1), _a);
    laserDot.position.set(jx, jz, 0);
    laserGlow.position.set(jx, jz, 0);
    const pulse = 1 + Math.sin(time * 29) * 0.05 + Math.sin(time * 53) * 0.03;
    laserDot.scale.setScalar(0.046 * pulse);
    laserGlow.scale.setScalar(0.15 * (2 - pulse));
    if (!camera) return;
    // beam direction: up from the surface, leaning toward the camera
    _v.copy(camera.position).sub(laser.position);
    const dist = _v.length() || 1;
    _v.multiplyScalar(1 / dist);
    _b.copy(_a).multiplyScalar(0.35).add(_w.set(0, 0.55, 0)).addScaledVector(_v, 0.55).normalize();
    // widen across the view
    _w.crossVectors(_b, _v);
    if (_w.lengthSq() < 1e-6) _w.set(1, 0, 0);
    _w.normalize();
    const len = Math.min(BEAM_LENGTH, dist * 0.6);
    const w0 = 0.006;
    const w1 = 0.02;
    const x = laser.position.x + jx;
    const y = laser.position.y;
    const z = laser.position.z + jz;
    beamPos[0] = x - _w.x * w0;
    beamPos[1] = y - _w.y * w0;
    beamPos[2] = z - _w.z * w0;
    beamPos[3] = x + _w.x * w0;
    beamPos[4] = y + _w.y * w0;
    beamPos[5] = z + _w.z * w0;
    beamPos[6] = x + _b.x * len - _w.x * w1;
    beamPos[7] = y + _b.y * len - _w.y * w1;
    beamPos[8] = z + _b.z * len - _w.z * w1;
    beamPos[9] = x + _b.x * len + _w.x * w1;
    beamPos[10] = y + _b.y * len + _w.y * w1;
    beamPos[11] = z + _b.z * len + _w.z * w1;
    beamGeo.attributes.position.needsUpdate = true;
  }

  // ------------------------------------------------------------------------------------------- wand

  const wand = new THREE.Group();
  wand.visible = false;
  group.add(wand);
  const rod = mesh(keep(new THREE.CylinderGeometry(0.011, 0.007, 1, 8).translate(0, 0.5, 0)), matte(T.wandRod), wand);
  rod.scale.y = WAND_ROD;
  const grip = mesh(keep(new THREE.CylinderGeometry(0.016, 0.016, 0.14, 10).translate(0, WAND_ROD - 0.07, 0)), matte(T.featherTip), wand);
  grip.quaternion.copy(rod.quaternion);
  const nNodes = sim.toys.wand.nodes.length;
  const stringGeo = keep(new THREE.BufferGeometry());
  const stringPos = new Float32Array((nNodes + 1) * 2 * 3);
  stringGeo.setAttribute('position', new THREE.BufferAttribute(stringPos, 3).setUsage(THREE.DynamicDrawUsage));
  {
    const idx = [];
    for (let i = 0; i < nNodes; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    stringGeo.setIndex(idx);
  }
  // unlit (the ribbon has no normals), so it is dimmed by hand in the evening
  const stringDay = new THREE.Color(mix(T.string, PALETTE.day.woodDark, 0.12));
  const stringEvening = new THREE.Color(mix(T.string, PALETTE.evening.background, 0.5));
  const stringMat = keep(new THREE.MeshBasicMaterial({ color: stringDay, side: THREE.DoubleSide }));
  const stringMesh = new THREE.Mesh(stringGeo, stringMat);
  stringMesh.frustumCulled = false;
  stringMesh.visible = false;
  group.add(stringMesh);

  const featherTex = canvasTex(128, 256, (g, w, h) => {
    const vane = (color, y0, y1, half) => {
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(w / 2, y0);
      g.bezierCurveTo(w / 2 + half * 1.25, y0 + (y1 - y0) * 0.25, w / 2 + half, y0 + (y1 - y0) * 0.8, w / 2, y1);
      g.bezierCurveTo(w / 2 - half, y0 + (y1 - y0) * 0.8, w / 2 - half * 1.25, y0 + (y1 - y0) * 0.25, w / 2, y0);
      g.fill();
    };
    // image y grows downward; the knot is at the bottom of the image (v = 0), the tip at the top
    vane(T.feather, 12, h - 28, w * 0.44);
    g.save();
    g.beginPath();
    g.rect(0, 0, w, h * 0.36);
    g.clip();
    vane(T.featherTip, 12, h - 28, w * 0.44);
    g.restore();
    // notches and the quill
    g.globalCompositeOperation = 'destination-out';
    g.lineWidth = 7;
    g.lineCap = 'round';
    for (const [x, y, dx] of [[w * 0.86, h * 0.44, -1], [w * 0.14, h * 0.6, 1], [w * 0.84, h * 0.7, -1]]) {
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + dx * w * 0.2, y + h * 0.07);
      g.stroke();
    }
    g.globalCompositeOperation = 'source-over';
    g.strokeStyle = mix(T.feather, CREAM, 0.6);
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(w / 2, 26);
    g.lineTo(w / 2, h);
    g.stroke();
  });
  const featherMat = keep(new THREE.MeshLambertMaterial({ map: featherTex, alphaTest: 0.5, side: THREE.DoubleSide }));
  const featherGeo = keep(new THREE.PlaneGeometry(0.1, 0.2).translate(0, 0.1, 0));
  const feather = new THREE.Group();
  feather.visible = false;
  for (let i = 0; i < 3; i++) {
    const f = mesh(featherGeo, featherMat, feather);
    f.rotation.set(i === 0 ? 0 : 0.28, (i * Math.PI * 2) / 3, 0, 'YXZ');
    if (i) f.scale.setScalar(0.82);
  }
  const bead = mesh(geo('sphereLow', () => new THREE.SphereGeometry(1, 10, 8)), matte(T.featherTip), feather);
  bead.scale.setScalar(0.014);
  group.add(feather);
  const featherDir = new THREE.Vector3(0, -1, 0);
  let wandWasActive = false;

  function updateWand(dt, camera) {
    const w = sim.toys.wand;
    wand.visible = stringMesh.visible = feather.visible = w.active;
    if (!w.active) {
      wandWasActive = false;
      return;
    }
    stringMat.color.lerp(sim.env && sim.env.mode === 'evening' ? stringEvening : stringDay, dt > 0 ? 1 - Math.exp(-4 * dt) : 0);
    const h = w.handle;
    // rod: from the tip up and toward the camera, where the player's hand would be
    _a.set(0, 1, 0);
    if (camera) {
      _b.set(camera.position.x - h.x, 0, camera.position.z - h.z);
      if (_b.lengthSq() > 1e-6) _a.addScaledVector(_b.normalize(), 0.75);
      _a.normalize();
    }
    wand.position.set(h.x, h.y, h.z);
    wand.quaternion.setFromUnitVectors(UP, _a);
    // string ribbon through handle + nodes
    const n = w.nodes.length;
    for (let i = 0; i <= n; i++) {
      const p = i === 0 ? h : w.nodes[i - 1].pos;
      const prev = i <= 1 ? h : w.nodes[i - 2].pos;
      const next = i >= n ? w.nodes[n - 1].pos : w.nodes[i].pos;
      _a.set(next.x - prev.x, next.y - prev.y, next.z - prev.z);
      if (camera) _b.set(camera.position.x - p.x, camera.position.y - p.y, camera.position.z - p.z);
      else _b.set(0, 0, 1);
      _v.crossVectors(_a, _b);
      if (_v.lengthSq() < 1e-10) _v.set(1, 0, 0);
      _v.normalize().multiplyScalar(STRING_WIDTH / 2);
      const o = i * 6;
      stringPos[o] = p.x - _v.x;
      stringPos[o + 1] = p.y - _v.y;
      stringPos[o + 2] = p.z - _v.z;
      stringPos[o + 3] = p.x + _v.x;
      stringPos[o + 4] = p.y + _v.y;
      stringPos[o + 5] = p.z + _v.z;
    }
    stringGeo.attributes.position.needsUpdate = true;
    // feather: hangs along the string, streams behind its velocity
    const f = w.feather;
    const last = w.nodes[n - 1].pos;
    const before = n > 1 ? w.nodes[n - 2].pos : h;
    _a.set(last.x - before.x, last.y - before.y, last.z - before.z);
    if (_a.lengthSq() < 1e-8) _a.set(0, -1, 0);
    _a.normalize();
    const sp = Math.hypot(f.vel.x, f.vel.y, f.vel.z);
    if (sp > 0.05) {
      const k = Math.min(1, sp / 1.5);
      _a.multiplyScalar(1 - k * 0.85).addScaledVector(_b.set(f.vel.x, f.vel.y, f.vel.z), (-k * 0.85) / sp);
      _a.y -= 0.15;
      if (_a.lengthSq() < 1e-6) _a.set(0, -1, 0);
      _a.normalize();
    }
    if (!wandWasActive) featherDir.copy(_a);
    else featherDir.lerp(_a, 1 - Math.exp(-12 * dt)).normalize();
    wandWasActive = true;
    feather.position.set(f.pos.x, f.pos.y, f.pos.z);
    feather.quaternion.setFromUnitVectors(UP, featherDir);
  }

  // ------------------------------------------------------------------------------------------- catnip

  const leafTex = canvasTex(64, 64, (g, w) => {
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(w * 0.5, w * 0.04);
    g.bezierCurveTo(w * 0.98, w * 0.3, w * 0.86, w * 0.8, w * 0.5, w * 0.96);
    g.bezierCurveTo(w * 0.14, w * 0.8, w * 0.02, w * 0.3, w * 0.5, w * 0.04);
    g.fill();
    g.strokeStyle = 'rgba(200,200,200,1)';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(w * 0.5, w * 0.14);
    g.lineTo(w * 0.5, w * 0.9);
    g.stroke();
  });
  const leafGeo = keep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const leafMat = keep(new THREE.MeshLambertMaterial({ map: leafTex, alphaTest: 0.5, side: THREE.DoubleSide }));
  const catnip = new THREE.InstancedMesh(leafGeo, leafMat, CATNIP_MAX * CATNIP_FLAKES);
  catnip.count = 0;
  catnip.frustumCulled = false;
  catnip.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  {
    const greens = [new THREE.Color(T.catnip), new THREE.Color(mix(T.catnip, T.feather, 0.28)), new THREE.Color(mix(T.catnip, PALETTE.day.sofa, 0.3))];
    for (let i = 0; i < CATNIP_MAX * CATNIP_FLAKES; i++) catnip.setColorAt(i, greens[i % 3]);
  }
  group.add(catnip);
  const _m = new THREE.Matrix4();
  const _e = new THREE.Euler();
  const _s = new THREE.Vector3();

  function updateCatnip() {
    const list = sim.toys.catnip;
    let n = 0;
    const patches = Math.min(list.length, CATNIP_MAX);
    for (let pi = 0; pi < patches; pi++) {
      const c = list[list.length - patches + pi];
      const s = c.strength;
      // flakes shrink a little and thin out as the patch loses its strength
      const shown = Math.max(3, Math.ceil(CATNIP_FLAKES * Math.min(1, s * 1.6)));
      const size = 0.02 + 0.03 * Math.min(1, s * 2.5);
      for (let i = 0; i < shown; i++) {
        const a = hashN(c.pos.x, c.pos.z, i) * Math.PI * 2;
        const d = 0.03 + Math.sqrt(hashN(c.pos.z, c.pos.x, i + 31)) * 0.2;
        const k = 0.7 + hashN(c.pos.x + 3, c.pos.z, i + 7) * 0.6;
        _e.set((hashN(i, c.pos.x, 3) - 0.5) * 0.5, hashN(i, c.pos.z, 9) * Math.PI * 2, (hashN(i, c.pos.x, 5) - 0.5) * 0.5, 'YXZ');
        _q.setFromEuler(_e);
        const fx = c.pos.x + Math.cos(a) * d;
        const fz = c.pos.z + Math.sin(a) * d;
        _v.set(fx, Math.max(c.pos.y, visible.zoneTop(fx, fz)) + 0.004 + (i % 4) * 0.0012, fz);
        _s.set(size * k * 0.72, 1, size * k);
        _m.compose(_v, _q, _s);
        catnip.setMatrixAt(n++, _m);
      }
    }
    if (n || catnip.count) catnip.instanceMatrix.needsUpdate = true;
    catnip.count = n;
  }

  // ------------------------------------------------------------------------------------------- api

  function update(dt, env = {}) {
    const camera = env.camera || null;
    const time = env.time ?? sim.time;
    const items = sim.toys.items;
    stamp++;
    for (let i = 0; i < items.length; i++) {
      const toy = items[i];
      const v = byToy.get(toy) || addView(toy);
      v.stamp = stamp;
      updateItem(v, dt);
    }
    if (views.length !== items.length) {
      for (let i = views.length - 1; i >= 0; i--) {
        const v = views[i];
        if (v.stamp === stamp) continue;
        group.remove(v.outer);
        byToy.delete(v.toy);
        views.splice(i, 1);
      }
    }
    updateLaser(time, camera);
    updateWand(dt, camera);
    updateCatnip();
  }

  const _pc = new THREE.Vector3();
  /**
   * Nearest throwable, treat or prop under the ray.
   * @param {THREE.Raycaster} raycaster
   * @returns {{ toy: object, point: THREE.Vector3, distance: number } | null}
   */
  function pick(raycaster) {
    const ray = raycaster.ray;
    let best = null;
    let bestT = Infinity;
    let bestR = 0;
    for (let i = 0; i < views.length; i++) {
      const v = views[i];
      const toy = v.toy;
      // generous: fingers are fat
      const pr = Math.max(toy.radius * 1.7, v.height * 0.6, 0.07);
      _pc.copy(v.outer.position);
      _a.copy(_pc).sub(ray.origin);
      const t = _a.dot(ray.direction);
      if (t < 0) continue;
      const d2 = _a.lengthSq() - t * t;
      if (d2 > pr * pr) continue;
      const hit = t - Math.sqrt(pr * pr - d2);
      if (hit < bestT) {
        bestT = hit;
        best = toy;
        bestR = Math.sqrt(Math.max(0, d2));
      }
    }
    if (!best) return null;
    const v = byToy.get(best);
    // the point reported is on the toy itself: the closest approach of the ray to its middle
    _a.copy(v.outer.position).sub(ray.origin);
    const t = Math.max(0, _a.dot(ray.direction));
    void bestR;
    return { toy: best, point: ray.origin.clone().addScaledVector(ray.direction, t), distance: t };
  }

  function dispose() {
    for (const d of trash) d.dispose();
    trash.length = 0;
    catnip.dispose();
    views.length = 0;
    byToy.clear();
    geos.clear();
    mats.clear();
    group.clear();
    if (group.parent) group.parent.remove(group);
  }

  return { group, update, pick, dispose };
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + w - r, y);
  g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r);
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r);
  g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}
