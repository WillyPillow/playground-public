// The shell of the loft: four fading walls (the back one with a real window opening, frame, curtains and
// decorations), the plank floor texture, the painted backdrop outside the window, and the toy bird.
// Everything is positioned from layout.room and layout.window.
import * as THREE from 'three';
import { PALETTE } from '../palette.js';
import { GeoBuilder, col, hash2 } from './kit.js';

export const WALL_T = 0.12; // wall thickness, outside the room
// The painted view outside. Its top stays well under the wall top and it sits close behind the wall, so a
// camera looking down over the back wall never sees it peeking above the coping.
export const BACKDROP = Object.freeze({ width: 3.4, height: 1.7, behind: 0.42, bottom: 0.45 });
const PAINT_H = 2.0; // the painting is laid out on a 2 m tall sheet; the backdrop shows its lower part

const WALL = col('wall');
const WALL_CAP = col('wall', 1, 'trim', 0.35);
const TRIM = col('trim', 0.97);
const TRIM_SHADE = col('trim', 0.9, 'wall', 0.2);
const WOOD_DARK = col('woodDark');
const CURTAIN = col('trim', 0.96, 'wall', 0.28);
const LEAF = col('toys.catnip', 0.95, 'wall', 0.3);
const LEAF_DARK = col('toys.catnip', 0.8, 'sofa', 0.35);
const POT = col('trim', 0.95, 'rug', 0.25);
const INK = col('fx.ink', 1, 'woodDark', 0.3);

const WALL_FRAMES = {
  back: (r) => [0, 0, -r.depth / 2, 0, r.width],
  left: (r) => [-r.width / 2, 0, 0, Math.PI / 2, r.depth],
  front: (r) => [0, 0, r.depth / 2, Math.PI, r.width],
  right: (r) => [r.width / 2, 0, 0, -Math.PI / 2, r.depth],
};

/** A framed picture: frame, cream mat and a few bold flat shapes. Local frame: wall plane, +z into the room. */
function picture(b, x, y, w, h, kind) {
  b.box(WOOD_DARK, w, h, 0.035, x, y - h / 2, 0.018, { r: 0.012 });
  b.box(TRIM, w - 0.07, h - 0.07, 0.01, x, y - h / 2 + 0.035, 0.037, { r: 0.003 });
  const iw = w - 0.16;
  const ih = h - 0.16;
  const z = 0.043;
  if (kind === 'hills') {
    b.box(col('fx.sleep', 1, 'trim', 0.35), iw, ih, 0.008, x, y - ih / 2, z, { r: 0 });
    b.cyl(col('cushion', 1, 'trim', 0.45), 0.07, 0.07, 0.008, x + iw * 0.2, y + ih * 0.14, z + 0.006, { rx: Math.PI / 2, seg: 16 });
    b.box(col('sofa', 1, 'wall', 0.45), iw, ih * 0.34, 0.008, x, y - ih / 2, z + 0.008, { r: 0 });
    b.cyl(col('sofa', 1, 'wall', 0.25), iw * 0.3, iw * 0.3, 0.008, x - iw * 0.2, y - ih * 0.5 + iw * 0.12, z + 0.012, { rx: -Math.PI / 2, seg: 3, sz: 0.8 });
  } else if (kind === 'cat') {
    b.box(col('wall', 0.9, 'sofa', 0.25), iw, ih, 0.008, x, y - ih / 2, z, { r: 0 });
    // a sitting-cat silhouette from three blobs, in cream
    b.cyl(TRIM, iw * 0.3, iw * 0.3, 0.008, x, y - ih * 0.2, z + 0.006, { rx: Math.PI / 2, seg: 14, sz: 1.25 });
    b.cyl(TRIM, iw * 0.2, iw * 0.2, 0.008, x, y + ih * 0.16, z + 0.008, { rx: Math.PI / 2, seg: 14 });
    for (const s of [-1, 1]) b.cyl(TRIM, iw * 0.09, iw * 0.09, 0.008, x + s * iw * 0.13, y + ih * 0.3, z + 0.008, { rx: -Math.PI / 2, seg: 3 });
  } else {
    b.box(col('trim', 0.94, 'cushion', 0.3), iw, ih, 0.008, x, y - ih / 2, z, { r: 0 });
    b.cyl(col('rug', 1, 'trim', 0.35), iw * 0.26, iw * 0.26, 0.008, x - iw * 0.1, y + ih * 0.08, z + 0.006, { rx: Math.PI / 2, seg: 16 });
    b.cyl(col('sofa', 1, 'wall', 0.4), iw * 0.2, iw * 0.2, 0.008, x + iw * 0.16, y - ih * 0.14, z + 0.01, { rx: Math.PI / 2, seg: 16 });
  }
}

function hangingPlant(b, x, yTop, small) {
  // bracket, cord, pot and a few chunky leaf blobs trailing down
  b.box(WOOD_DARK, 0.04, 0.04, 0.2, x, yTop, 0.1, { r: 0.01 });
  b.cyl(TRIM_SHADE, 0.008, 0.008, 0.3, x, yTop - 0.3, 0.17, { seg: 6 });
  const py = yTop - 0.44;
  b.cyl(POT, 0.095, 0.07, 0.15, x, py, 0.17, { seg: 14 });
  const leaves = [
    [0, 0.2, 0, 0.1], [-0.08, 0.17, 0.03, 0.08], [0.09, 0.16, -0.01, 0.085], [0.03, 0.15, 0.08, 0.075],
    [-0.12, 0.06, 0.05, 0.06], [0.13, 0.03, 0.03, 0.06], [-0.13, -0.06, 0.05, 0.05], [0.14, -0.09, 0.04, 0.05], [-0.14, -0.17, 0.05, 0.042],
  ];
  leaves.forEach(([lx, ly, lz, r], i) => {
    if (small && i > 5) return;
    b.sph(i % 2 ? LEAF_DARK : LEAF, r, x + lx, py + ly, 0.17 + lz, { seg: 8, rows: 6, sy: 0.8 });
  });
}

/**
 * Builds the four wall geometries (wall slab, baseboard, and for the back wall the window and decorations).
 * @returns {{ back: THREE.BufferGeometry, left: THREE.BufferGeometry, front: THREE.BufferGeometry, right: THREE.BufferGeometry }}
 */
export function buildWalls(layout, quality) {
  const room = layout.room;
  const win = layout.window;
  const out = {};
  for (const name of Object.keys(WALL_FRAMES)) {
    const [x, y, z, yaw, len] = WALL_FRAMES[name](room);
    const b = new GeoBuilder();
    b.frame(x, y, z, yaw);
    const along = name === 'back' || name === 'front'; // these two cover the corners
    const L = len + (along ? 2 * WALL_T : 0);
    const hasWindow = win && win.wall === name;
    if (hasWindow) {
      const wx = name === 'back' ? win.x : -win.x;
      const shape = new THREE.Shape();
      shape.moveTo(-L / 2, 0);
      shape.lineTo(L / 2, 0);
      shape.lineTo(L / 2, room.height);
      shape.lineTo(-L / 2, room.height);
      shape.closePath();
      const hole = new THREE.Path();
      const x0 = wx - win.width / 2;
      const x1 = wx + win.width / 2;
      const y0 = win.sill;
      const y1 = win.sill + win.height;
      hole.moveTo(x0, y0);
      hole.lineTo(x0, y1);
      hole.lineTo(x1, y1);
      hole.lineTo(x1, y0);
      hole.closePath();
      shape.holes.push(hole);
      b.put(new THREE.ExtrudeGeometry(shape, { depth: WALL_T, bevelEnabled: false }), WALL, 0, 0, -WALL_T);
      buildWindow(b, wx, win);
    } else {
      b.box(WALL, L, room.height, WALL_T, 0, 0, -WALL_T / 2, { r: 0.012 });
    }
    b.box(WALL_CAP, L + 0.008, 0.03, WALL_T + 0.008, 0, room.height - 0.022, -WALL_T / 2, { r: 0 }); // a pale coping on the cut edge
    b.box(TRIM, len, 0.11, 0.026, 0, 0, 0.013, { r: 0.01 });
    if (name === 'back') {
      // right of the window: a picture over the wall shelf; left: a hanging plant
      picture(b, 1.2, 1.9, 0.56, 0.46, 'hills');
      hangingPlant(b, -1.82, 2.34, quality === 'low');
    } else if (name === 'left') {
      // over the sofa (local +x runs toward the back wall)
      picture(b, -0.72, 1.6, 0.62, 0.48, 'shapes');
      picture(b, -0.05, 1.62, 0.36, 0.44, 'cat');
    }
    out[name] = b.build();
  }
  return out;
}

function buildWindow(b, wx, win) {
  const { width: w, height: h, sill } = win;
  const fw = 0.085; // frame width
  const zc = -WALL_T / 2;
  const fd = WALL_T + 0.06; // frame depth: stands 3 cm proud of the wall inside
  const top = sill + h;
  // the frame sits inside the opening
  b.box(TRIM, w, fw, fd, wx, top - fw, zc, { r: 0.016 });
  b.box(TRIM, w, fw, fd, wx, sill, zc, { r: 0.016 });
  for (const s of [-1, 1]) b.box(TRIM, fw, h, fd, wx + s * (w / 2 - fw / 2), sill, zc, { r: 0.016 });
  // mullions: one upright and one bar
  b.box(TRIM, 0.055, h - fw, 0.06, wx, sill + fw / 2, zc, { r: 0.014 });
  b.box(TRIM, w - fw, 0.055, 0.06, wx, sill + h * 0.56, zc, { r: 0.014 });
  // inner sill board and the outside ledge where the bird lands
  b.box(TRIM, w + 0.16, 0.04, 0.13, wx, sill - 0.04, 0.045, { r: 0.014 });
  b.box(TRIM_SHADE, w + 0.2, 0.05, 0.24, wx, sill - 0.045, -WALL_T - 0.09, { r: 0.014 });
  // curtain rod and soft pleated curtains
  const rodY = top + 0.17;
  b.cyl(WOOD_DARK, 0.018, 0.018, w + 0.86, wx, rodY - (w + 0.86) / 2, 0.085, { rz: Math.PI / 2, seg: 8 });
  for (const s of [-1, 1]) {
    b.sph(WOOD_DARK, 0.035, wx + s * (w / 2 + 0.43), rodY, 0.085, { seg: 8, rows: 6 });
    for (let i = 0; i < 4; i++) {
      const k = hash2(i * 3.7 + s, wx);
      const cx = wx + s * (w / 2 + 0.035 + i * 0.082);
      const bottom = sill - 0.3 + k * 0.03;
      b.cyl(i % 2 ? CURTAIN : TRIM, 0.04, 0.056, rodY + 0.012 - bottom, cx, bottom, 0.085 + (i % 2 ? 0.012 : 0), { seg: 10, sz: 0.85 });
    }
    // tie-back band
    b.box(col('cushion', 0.95, 'trim', 0.35), 0.36, 0.05, 0.12, wx + s * (w / 2 + 0.16), sill + 0.25, 0.085, { r: 0.02 });
  }
}

// ---------------------------------------------------------------------------------------------- textures

const _c1 = new THREE.Color();
const _c2 = new THREE.Color();
/** CSS colour between two hex colours (blended in sRGB, like paint). */
export function mixHex(a, b, t) {
  _c1.set(a);
  _c2.set(b);
  const f = (x, y) => Math.round((x + (y - x) * t) * 255);
  const A = [_c1.r, _c1.g, _c1.b].map((v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
  const B = [_c2.r, _c2.g, _c2.b].map((v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
  return `rgb(${f(A[0], B[0])},${f(A[1], B[1])},${f(A[2], B[2])})`;
}

/** Oak planks as a near-white multiply map (the floor colour itself comes from the palette pair). */
export function makeFloorTexture(room, size = 1024) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const line = '#e4d7c6';
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, size, size);
  const rows = Math.round(room.depth / 0.2);
  const rh = size / rows;
  const mPerPx = room.width / size;
  for (let r = 0; r < rows; r++) {
    let x = -hash2(r, 3.3) * 0.9 / mPerPx;
    let i = 0;
    while (x < size) {
      const len = (0.9 + hash2(r * 5.1, i * 2.7) * 0.8) / mPerPx;
      const tone = 0.925 + hash2(r * 1.7 + 0.3, i * 9.1) * 0.075;
      const v = Math.round(tone * 255);
      g.fillStyle = `rgb(${v},${Math.round(v * 0.992)},${Math.round(v * 0.975)})`;
      g.fillRect(x, r * rh, len, rh);
      g.fillStyle = line;
      g.fillRect(x + len - 1.5, r * rh, 3, rh);
      x += len;
      i++;
    }
    g.fillStyle = line;
    g.fillRect(0, r * rh - 1.5, size, 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The painted view outside: day in the left half of the canvas, evening in the right half. */
export function makeBackdropTexture() {
  const H = 512;
  const c = document.createElement('canvas');
  c.width = H * 2;
  c.height = H;
  const g = c.getContext('2d');
  const W = BACKDROP.width;
  const Ht = BACKDROP.height;
  const paint = (mode, ox) => {
    const P = PALETTE[mode];
    const eve = mode === 'evening';
    g.save();
    g.beginPath();
    g.rect(ox, 0, H, H);
    g.clip();
    g.translate(ox, 0);
    g.scale(H / W, H / Ht); // now in metres, y down
    g.translate(0, Ht - PAINT_H);
    const sky = g.createLinearGradient(0, 0, 0, PAINT_H);
    sky.addColorStop(0, P.skyTop);
    sky.addColorStop(eve ? 0.3 : 0.25, P.skyTop);
    sky.addColorStop(eve ? 0.62 : 0.7, P.skyHorizon);
    sky.addColorStop(1, P.skyHorizon);
    g.fillStyle = sky;
    g.fillRect(0, 0, W, PAINT_H);
    const blob = (x, y, rx, ry, fill) => {
      g.fillStyle = fill;
      g.beginPath();
      g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
    };
    if (eve) {
      blob(2.25, 0.5, 0.11, 0.11, mixHex(P.trim, P.skyHorizon, 0.15));
      blob(1.2, 0.86, 0.5, 0.06, mixHex(P.skyHorizon, P.skyTop, 0.45));
    } else {
      const cloud = mixHex(P.skyHorizon, P.trim, 0.6);
      blob(0.95, 0.62, 0.36, 0.11, cloud);
      blob(1.2, 0.55, 0.24, 0.12, cloud);
      blob(2.35, 0.8, 0.3, 0.09, cloud);
    }
    // two rows of rooftops
    const far = eve ? mixHex(P.skyTop, P.wall, 0.28) : mixHex(P.skyHorizon, P.sofa, 0.22);
    const near = eve ? mixHex(P.skyTop, PALETTE.fx.ink, 0.35) : mixHex(P.skyTop, P.sofa, 0.42);
    const roof = eve ? mixHex(P.skyTop, PALETTE.fx.ink, 0.6) : mixHex(P.rug, P.wall, 0.55);
    const house = (x, w, top, body, cap, lit) => {
      g.fillStyle = body;
      g.fillRect(x, top, w, PAINT_H - top);
      g.fillStyle = cap;
      g.beginPath();
      g.moveTo(x - 0.04, top + 0.01);
      g.lineTo(x + w / 2, top - w * 0.3);
      g.lineTo(x + w + 0.04, top + 0.01);
      g.closePath();
      g.fill();
      if (lit !== null) {
        g.fillStyle = lit;
        g.fillRect(x + w * 0.2, top + 0.1, 0.1, 0.13);
        g.fillRect(x + w * 0.62, top + 0.1, 0.1, 0.13);
      }
    };
    house(0.1, 0.55, 1.12, far, far, null);
    house(0.9, 0.7, 1.2, far, far, null);
    house(1.75, 0.5, 1.08, far, far, null);
    house(2.4, 0.75, 1.18, far, far, null);
    const win = eve ? P.lamp : mixHex(P.skyHorizon, P.trim, 0.5);
    house(1.25, 0.62, 1.34, near, roof, win);
    house(2.05, 0.8, 1.42, near, roof, win);
    g.fillStyle = near;
    g.fillRect(1.6, 1.12, 0.09, 0.3); // chimney
    // a tree on the left, in big soft blobs
    const trunk = eve ? mixHex(P.woodDark, P.skyTop, 0.6) : mixHex(P.woodDark, P.skyTop, 0.2);
    const leaf = eve ? mixHex(PALETTE.toys.catnip, P.skyTop, 0.72) : mixHex(PALETTE.toys.catnip, P.skyTop, 0.3);
    const leaf2 = eve ? mixHex(PALETTE.toys.catnip, P.skyTop, 0.82) : mixHex(PALETTE.toys.catnip, P.sofa, 0.3);
    g.fillStyle = trunk;
    g.fillRect(0.66, 1.0, 0.1, 1.0);
    blob(0.5, 1.0, 0.36, 0.3, leaf2);
    blob(0.86, 0.86, 0.34, 0.3, leaf);
    blob(0.62, 0.7, 0.3, 0.26, leaf);
    blob(1.02, 1.1, 0.22, 0.18, leaf2);
    g.restore();
  };
  paint('day', 0);
  paint('evening', H);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  return t;
}

// ------------------------------------------------------------------------------------------------- bird

/** A tiny round toy bird: { body, head } geometries around the body centre, facing +z. */
export function buildBird() {
  const back = col('woodDark', 1, 'fx.ink', 0.25);
  const breast = col('fx.heart');
  const beak = col('toys.feather');
  const body = new GeoBuilder();
  body.sph(back, 0.052, 0, 0, 0, { seg: 12, rows: 9, sy: 0.92, sz: 1.12 });
  body.sph(breast, 0.044, 0, -0.006, 0.02, { seg: 12, rows: 8, sy: 0.9 });
  body.box(back, 0.04, 0.014, 0.07, 0, 0.0, -0.085, { r: 0.006, rx: 0.5 });
  for (const s of [-1, 1]) body.sph(back, 0.03, s * 0.04, 0.004, -0.012, { seg: 8, rows: 6, sx: 0.45, sz: 1.3 });
  for (const s of [-1, 1]) body.cyl(beak, 0.006, 0.006, 0.03, s * 0.018, -0.07, 0.005, { seg: 5 });
  const head = new GeoBuilder();
  head.sph(back, 0.037, 0, 0.012, 0, { seg: 12, rows: 9 });
  head.sph(breast, 0.028, 0, 0.0, 0.014, { seg: 10, rows: 7 });
  head.put(new THREE.ConeGeometry(0.013, 0.032, 6), beak, 0, 0.012, 0.046, { rx: Math.PI / 2 });
  for (const s of [-1, 1]) head.sph(INK, 0.0075, s * 0.02, 0.022, 0.028, { seg: 6, rows: 5 });
  return { body: body.build(), head: head.build() };
}
