// One mesh builder per furniture type. Every number that matters for collision or standing comes from the
// layout (f.w / f.d / f.h, DIMS via f.params, localSize): the meshes are the visible form of the same data.
// Each builder works in the piece's local frame (+z = front, +x = width), exactly like the layout builders.
import * as THREE from 'three';
import { DIMS, facingYaw, localSize } from '../../sim/world/layout.js';
import { col, hash2, roundRectShape, sisalPost } from './kit.js';

const WOOD = col('wood');
const WOOD_LIGHT = col('wood', 1.04, 'trim', 0.25);
const WOOD_DARK = col('woodDark');
const WOOD_MID = col('wood', 1, 'woodDark', 0.45);
const CARPET = col('carpet');
const CARPET_DARK = col('carpet', 0.9, 'sisal', 0.25);
const SISAL = col('sisal');
const SOFA = col('sofa');
const SOFA_LIGHT = col('sofa', 1.0, 'wall', 0.16);
const SOFA_DARK = col('sofa', 0.82);
const MUSTARD = col('cushion');
const CARD = col('cardboard');
const CARD_IN = col('cardboardInside');
const CARD_LIGHT = col('cardboard', 1.0, 'trim', 0.22);
const CREAM = col('trim', 0.97);
const DUSTY = col('sofa', 1, 'carpet', 0.6); // muted teal-grey for soft things cats sit on
const DUSTY_BLUE = col('fx.sleep', 1, 'carpet', 0.35);
const INK_SOFT = col('fx.ink', 1, 'woodDark', 0.5);

const BOOKS = [
  col('sofa', 1, 'wall', 0.35), col('wall', 0.8), col('toys.ball', 1, 'wall', 0.4), col('fx.sleep', 0.95), col('trim', 0.92),
  col('cushion', 1, 'trim', 0.35), col('sofa', 0.9), col('rug', 1, 'trim', 0.45), col('fx.ink', 1, 'wall', 0.45), col('toys.catnip', 1, 'wall', 0.45),
];

/** Flat extruded shape lying in the XZ plane (shape drawn in X / -Z), bottom at y = 0. */
function slab(shape, thickness, curveSegments = 6) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments });
  g.rotateX(-Math.PI / 2);
  g.deleteAttribute('uv');
  return g;
}

export const FURNITURE_BUILDERS = {
  rug(b, f, d) {
    const { W, D } = localSize(f);
    b.put(slab(roundRectShape(W, D, 0.14), f.h, 5), col('rug'), 0, 0, 0);
    // a bold cream band and three diamonds: flat shapes a hair above the pile
    const band = roundRectShape(W - 0.3, D - 0.3, 0.1);
    band.holes.push(roundRectShape(W - 0.46, D - 0.46, 0.06, new THREE.Path()));
    const pattern = col('rugPattern');
    const flat = (shape) => {
      const g = new THREE.ShapeGeometry(shape, 5);
      g.rotateX(-Math.PI / 2);
      g.deleteAttribute('uv');
      return g;
    };
    b.put(flat(band), pattern, 0, f.h + 0.0015, 0);
    for (let i = -1; i <= 1; i++) {
      const g = new THREE.CircleGeometry(i === 0 ? 0.36 : 0.26, 4);
      g.rotateX(-Math.PI / 2);
      g.deleteAttribute('uv');
      (i === 0 ? b : d).put(g, pattern, i * 0.78, f.h + 0.0015, 0);
    }
    const dot = new THREE.CircleGeometry(0.16, 4);
    dot.rotateX(-Math.PI / 2);
    dot.deleteAttribute('uv');
    d.put(dot, col('rug'), 0, f.h + 0.003, 0);
  },

  sofa(b, f) {
    const { W, D } = localSize(f);
    const k = f.params;
    const backFront = -D / 2 + k.backDepth;
    const armIn = W / 2 - k.armWidth;
    const foot = 0.05;
    // feet
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.cyl(WOOD_DARK, 0.035, 0.028, foot, sx * (W / 2 - 0.09), 0, sz * (D / 2 - 0.09), { seg: 10 });
    // base between the arms, back, arms
    b.box(SOFA_DARK, 2 * armIn + 0.02, 0.27 - foot, D - k.backDepth, 0, foot, (backFront + D / 2) / 2, { r: 0.03 });
    b.box(SOFA, W, k.backY - foot, k.backDepth, 0, foot, -D / 2 + k.backDepth / 2, { r: 0.075, seg: 2 });
    for (const s of [-1, 1]) b.box(SOFA, k.armWidth, k.armY - foot, D - k.backDepth + 0.04, s * (W / 2 - k.armWidth / 2), foot, (backFront + D / 2) / 2 - 0.02, { r: 0.07, seg: 2 });
    // two seat cushions whose tops are the seat surface
    const cw = armIn;
    const seatBottom = 0.26;
    for (const s of [-1, 1]) b.box(SOFA_LIGHT, cw - 0.012, k.seatY - seatBottom, D / 2 - backFront - 0.005, s * cw / 2, seatBottom, (backFront + D / 2) / 2 + 0.003, { r: 0.05, seg: 2 });
    // two back cushions leaning on the back, in the gap behind the seat surface
    const gap = D / 2 - k.seatDepth - backFront;
    for (const s of [-1, 1]) b.box(SOFA_LIGHT, cw - 0.03, 0.34, gap + 0.035, s * cw / 2, k.seatY - 0.02, backFront + gap / 2 - 0.004, { r: 0.05, seg: 2, rx: -0.1 });
    // the mustard throw cushion, propped in the corner nearest the lamp
    b.box(MUSTARD, 0.36, 0.34, 0.13, -armIn + 0.2, k.seatY - 0.005, backFront + gap + 0.07, { r: 0.06, seg: 2, rx: -0.3, ry: 0.35, rz: 0.12 });
  },

  sideTable(b, f) {
    const { W, D } = localSize(f);
    const k = f.params;
    b.box(WOOD_LIGHT, W, k.topThickness, D, 0, f.h - k.topThickness, 0, { r: 0.018 });
    const li = W / 2 - k.legInset - 0.025;
    const lz = D / 2 - k.legInset - 0.025;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(WOOD_MID, 0.05, f.h - k.topThickness, 0.05, sx * li, 0, sz * lz, { r: 0.014 });
    b.box(WOOD, W - 0.12, 0.03, D - 0.12, 0, 0.14, 0, { r: 0.012 });
  },

  windowSeat(b, f) {
    const { W, D } = localSize(f);
    const k = f.params;
    const top = f.h - k.cushion;
    b.box(WOOD_DARK, W - 0.06, 0.05, D - 0.05, 0, 0, -0.01, { r: 0.004 });
    b.box(WOOD, W, top - 0.04, D, 0, 0.04, 0, { r: 0.025 });
    // three inset-looking panels on the front
    const pw = (W - 0.16) / 3;
    for (let i = -1; i <= 1; i++) b.box(WOOD_LIGHT, pw - 0.05, top - 0.16, 0.02, i * pw, 0.1, D / 2 - 0.004, { r: 0.008 });
    b.box(DUSTY, W - 0.03, k.cushion, D - 0.03, 0, top, 0, { r: 0.04, seg: 2 });
  },

  bookshelf(b, f, d) {
    const { W, D } = localSize(f);
    const k = f.params;
    const t = Math.max(k.board, 0.035);
    b.box(WOOD, t, f.h - t / 2, D, -W / 2 + t / 2, 0, 0, { r: 0.012 });
    b.box(WOOD, t, f.h - t / 2, D, W / 2 - t / 2, 0, 0, { r: 0.012 });
    b.box(WOOD_MID, W - t, f.h - 0.02, 0.02, 0, 0.01, -D / 2 + 0.012, { r: 0 });
    const n = k.shelves;
    const pitch = (f.h - t) / n;
    for (let i = 0; i <= n; i++) {
      const y = i === n ? f.h - t : i * pitch;
      b.box(i === n ? WOOD_LIGHT : WOOD, i === n ? W : W - t, t, i === n ? D : D - 0.02, 0, y, i === n ? 0 : 0.005, { r: 0.012 });
    }
    // rows of book blocks
    for (let row = 0; row < n; row++) {
      const y = row * pitch + t;
      const clear = pitch - t - 0.03;
      let x = -W / 2 + t + 0.012;
      const end = W / 2 - t - 0.012;
      let i = 0;
      const gapAt = Math.floor(hash2(row, f.x) * 4) + 5;
      while (x < end - 0.045) {
        const r1 = hash2(row * 7.3 + i, f.z + 1.7);
        const r2 = hash2(row * 3.1 + i * 1.9, f.x - 4.2);
        const bw = Math.min(0.048 + r1 * 0.035, end - x);
        if (i === gapAt) {
          // a small stack lying flat instead of a standing book
          const sw = Math.min(0.2, end - x);
          if (sw > 0.12) {
            for (let s = 0; s < 2; s++) b.box(BOOKS[(row * 3 + i + s * 4) % BOOKS.length], sw - s * 0.02, 0.05, D - 0.12, x + sw / 2, y + s * 0.05, 0.02, { r: 0.006 });
            x += sw + 0.012;
            i++;
            continue;
          }
        }
        const bh = clear * (0.72 + r2 * 0.26);
        const target = (row + i) % 2 ? d : b; // half the books are "small detail" and drop out on low quality
        target.box(BOOKS[(row * 5 + i * 3 + Math.floor(r1 * 3)) % BOOKS.length], bw - 0.004, bh, D - 0.11 - r2 * 0.03, x + bw / 2, y, 0.03, { r: 0.006 });
        x += bw;
        i++;
      }
    }
  },

  sideboard(b, f, d) {
    const { W, D } = localSize(f);
    const k = f.params;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.cyl(WOOD_DARK, 0.03, 0.022, k.legH + 0.01, sx * (W / 2 - 0.08), 0, sz * (D / 2 - 0.08), { seg: 10 });
    b.box(WOOD, W, f.h - k.legH - 0.015, D, 0, k.legH, 0, { r: 0.03, seg: 2 }); // stops under the top board
    b.box(WOOD_LIGHT, W + 0.02, 0.035, D + 0.01, 0, f.h - 0.035, 0, { r: 0.015 });
    // drawer fronts and knobs
    const bodyH = f.h - k.legH - 0.035;
    const cols = 2;
    const rows = 2;
    const fw = (W - 0.1) / cols;
    const fh = (bodyH - 0.07) / rows;
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        const x = (c - (cols - 1) / 2) * (fw + 0.02);
        const y = k.legH + 0.03 + r * (fh + 0.015);
        b.box(WOOD_LIGHT, fw - 0.02, fh - 0.01, 0.024, x, y, D / 2 - 0.004, { r: 0.01 });
        d.sph(WOOD_DARK, 0.024, x, y + fh / 2, D / 2 + 0.026, { seg: 10, rows: 8 });
      }
    }
  },

  catTree(b, f, d) {
    const { W, D } = localSize(f);
    const k = f.params;
    const hp = k.platform / 2;
    b.box(CARPET, W, k.baseH, D, 0, 0, 0, { r: 0.02 });
    // platforms: tops exactly at the layout levels
    k.levels.forEach((y, i) => {
      const [cx, cz] = k.centres[i];
      b.box(CARPET, k.platform, k.slab, k.platform, cx, y - k.slab, cz, { r: 0.018 });
      if (i === 2) {
        // the top bed: a low bolster on three sides
        const rim = 0.05;
        b.box(CARPET_DARK, k.platform, rim, 0.06, cx, y - 0.005, cz - hp + 0.03, { r: 0.024, seg: 2 });
        for (const s of [-1, 1]) b.box(CARPET_DARK, 0.06, rim, k.platform - 0.05, cx + s * (hp - 0.03), y - 0.005, cz + 0.025, { r: 0.024, seg: 2 });
      }
    });
    // the cubby under the first platform: three walls, and a front with a round door
    const [cx, cz] = k.centres[0];
    const roof = k.levels[0] - k.slab;
    const t = k.cubbyWall;
    const ch = roof - k.baseH;
    for (const s of [-1, 1]) b.box(CARPET, t, ch, k.platform, cx + s * (hp - t / 2), k.baseH, cz, { r: 0.008 });
    b.box(CARPET, k.platform - 2 * t, ch, t, cx, k.baseH, cz - hp + t / 2, { r: 0.008 });
    b.box(CARPET_DARK, k.platform - 2 * t, 0.012, k.platform - t, cx, k.baseH, cz + t / 2, { r: 0 });
    const door = roundRectShape(k.platform - 2 * t + 0.002, ch, 0.01);
    const hole = new THREE.Path();
    hole.absarc(0, -0.02, Math.min(0.17, ch / 2 - 0.04), 0, Math.PI * 2, true);
    door.holes.push(hole);
    const front = new THREE.ExtrudeGeometry(door, { depth: t, bevelEnabled: false, curveSegments: 20 });
    front.deleteAttribute('uv');
    b.put(front, CARPET, cx, k.baseH + ch / 2, cz + hp - t);
    // sisal posts
    for (const [px, pz, level] of k.posts) {
      b.put(sisalPost(k.postR, k.levels[level] - k.slab - k.baseH), SISAL, px, k.baseH, pz);
    }
    // a pom-pom dangling under the middle platform (decoration only)
    {
      const [mx, mz] = k.centres[1];
      const under = k.levels[1] - k.slab;
      d.cyl(CREAM, 0.007, 0.007, 0.2, mx + hp - 0.07, under - 0.2, mz + hp - 0.05, { seg: 5 });
      d.sph(col('toys.yarn', 1, 'trim', 0.25), 0.042, mx + hp - 0.07, under - 0.23, mz + hp - 0.05, { seg: 10, rows: 8 });
    }
    // carpet collars where posts meet the base and the platforms
    for (const [px, pz, level] of k.posts) {
      b.cyl(CARPET_DARK, k.postR + 0.018, k.postR + 0.018, 0.03, px, k.baseH, pz, { seg: 12 });
      b.cyl(CARPET_DARK, k.postR + 0.018, k.postR + 0.018, 0.03, px, k.levels[level] - k.slab - 0.03, pz, { seg: 12 });
    }
  },

  scratchPost(b, f) {
    const { W, D } = localSize(f);
    const k = f.params;
    b.box(CARPET, W, k.baseH, D, 0, 0, 0, { r: 0.018 });
    const capH = 0.06;
    b.put(sisalPost(k.postR - 0.006, f.h - k.baseH - capH), SISAL, 0, k.baseH, 0);
    b.cyl(CARPET_DARK, k.postR + 0.012, k.postR + 0.012, 0.03, 0, k.baseH, 0, { seg: 14 });
    b.box(CARPET, k.postR * 2 + 0.03, capH, k.postR * 2 + 0.03, 0, f.h - capH, 0, { r: 0.028, seg: 2 });
  },

  box(b, f) {
    const { W, D } = localSize(f);
    const k = f.params;
    const t = k.wall;
    b.box(CARD_IN, W - 0.004, k.floorY, D - 0.004, 0, 0, 0, { r: 0 });
    b.box(CARD, t, f.h, D, -W / 2 + t / 2, 0, 0, { r: 0.006 });
    b.box(CARD, t, f.h, D, W / 2 - t / 2, 0, 0, { r: 0.006 });
    b.box(CARD, W - 2 * t, f.h, t, 0, 0, -D / 2 + t / 2, { r: 0.006 });
    b.box(CARD, W - 2 * t, f.h, t, 0, 0, D / 2 - t / 2, { r: 0.006 });
    // darker liners so the inside reads as inside
    const lt = 0.004;
    b.box(CARD_IN, lt, f.h - 0.012, D - 2 * t, -W / 2 + t + lt / 2, k.floorY, 0, { r: 0 });
    b.box(CARD_IN, lt, f.h - 0.012, D - 2 * t, W / 2 - t - lt / 2, k.floorY, 0, { r: 0 });
    b.box(CARD_IN, W - 2 * t, f.h - 0.012, lt, 0, k.floorY, -D / 2 + t + lt / 2, { r: 0 });
    b.box(CARD_IN, W - 2 * t, f.h - 0.012, lt, 0, k.floorY, D / 2 - t - lt / 2, { r: 0 });
    // four flaps folded outward, hinged on the rim
    const flap = (len, width, hx, hz, axis, angle) => {
      // the flap starts at the hinge and extends outward; angle 0 = lying flat outward, positive = drooping
      const c = Math.cos(angle) * width / 2;
      const s = Math.sin(angle) * width / 2;
      if (axis === 'x') b.box(CARD_LIGHT, len, 0.012, width, hx, f.h - 0.008 - Math.abs(s), hz + Math.sign(hz) * c, { r: 0.004, rx: Math.sign(hz) * angle });
      else b.box(CARD_LIGHT, width, 0.012, len, hx + Math.sign(hx) * c, f.h - 0.008 - Math.abs(s), hz, { r: 0.004, rz: -Math.sign(hx) * angle });
    };
    flap(W - 0.02, D * 0.46, 0, D / 2, 'x', 0.75);
    flap(W - 0.02, D * 0.46, 0, -D / 2, 'x', 0.35);
    flap(D - 0.02, D * 0.4, -W / 2, 0, 'z', 0.55);
    flap(D - 0.02, D * 0.4, W / 2, 0, 'z', 0.95);
  },

  catBed(b, f) {
    const { W } = localSize(f);
    const k = f.params;
    const tubeR = (W - k.inner) / 4;
    const R = W / 2 - tubeR;
    const torus = new THREE.TorusGeometry(R, tubeR, 10, 28);
    torus.rotateX(Math.PI / 2);
    b.put(torus, DUSTY_BLUE, 0, f.h / 2, 0, { sy: f.h / 2 / tubeR });
    // the pad: top exactly at the bed surface
    b.cyl(CREAM, k.inner / 2 + 0.02, k.inner / 2 + 0.03, k.surfaceY - 0.01, 0, 0.01, 0, { seg: 24 });
  },

  bowl(b, f, d) {
    const { W } = localSize(f);
    const r = W / 2;
    const water = f.params.contents === 'water';
    const pts = [[0.001, 0], [r, 0], [r * 0.93, f.h], [r * 0.76, f.h], [r * 0.7, f.h * 0.5], [0.001, f.h * 0.5]].map(([x, y]) => new THREE.Vector2(x, y));
    const lathe = new THREE.LatheGeometry(pts, 18);
    lathe.computeVertexNormals();
    b.put(lathe, water ? DUSTY_BLUE : CREAM, 0, 0, 0);
    const fill = new THREE.CircleGeometry(r * 0.74, 18);
    fill.rotateX(-Math.PI / 2);
    b.put(fill, water ? col('toys.ball', 1.05, 'skyTop', 0.45) : col('toys.treat'), 0, f.h * 0.78, 0);
    if (!water) {
      for (let i = 0; i < 7; i++) {
        const a = i * 2.4;
        const rr = i === 0 ? 0 : r * 0.45;
        d.sph(col('toys.treat', i % 2 ? 0.9 : 1.08), 0.02, Math.cos(a) * rr, f.h * 0.8, Math.sin(a) * rr, { seg: 6, rows: 4, sy: 0.7 });
      }
    }
  },

  lamp(b, f) {
    // base and pole only: the shade is its own glowing mesh (see room.js)
    const { W } = localSize(f);
    const k = f.params;
    b.cyl(INK_SOFT, W / 2 - 0.02, W / 2, k.baseH, 0, 0, 0, { seg: 22 });
    b.cyl(INK_SOFT, k.poleR * 0.8, k.poleR, k.shadeY + 0.12 - k.baseH, 0, k.baseH, 0, { seg: 10 });
  },

  wallShelf(b, f) {
    const { W, D } = localSize(f);
    b.box(WOOD_LIGHT, W, f.h, D, 0, 0, 0, { r: 0.012 });
    for (const s of [-1, 1]) {
      b.box(WOOD_DARK, 0.04, 0.13, 0.04, s * (W / 2 - 0.12), -0.13, -D / 2 + 0.03, { r: 0.01 });
      b.box(WOOD_DARK, 0.04, 0.035, D - 0.07, s * (W / 2 - 0.12), -0.035, -0.02, { r: 0.01 });
    }
  },

  toyBasket(b, f, d) {
    const { W } = localSize(f);
    const k = f.params;
    const r = W / 2;
    // woven-looking tub: a tapered lathe with soft horizontal bands
    const pts = [];
    const rows = 5;
    pts.push(new THREE.Vector2(0.001, 0));
    for (let i = 0; i <= rows * 2; i++) {
      const u = i / (rows * 2);
      pts.push(new THREE.Vector2(r * (0.84 + 0.14 * u) + (i % 2 ? 0.007 : 0), u * f.h));
    }
    pts.push(new THREE.Vector2(r * 0.98 - k.wall, f.h));
    pts.push(new THREE.Vector2(r * 0.8, f.h * 0.45));
    pts.push(new THREE.Vector2(0.001, f.h * 0.45));
    b.put(new THREE.LatheGeometry(pts, 18), col('sisal', 1.02, 'wood', 0.3), 0, 0, 0);
    b.put(new THREE.TorusGeometry(r * 0.98 - k.wall / 2, k.wall / 2 + 0.006, 6, 18).rotateX(Math.PI / 2), WOOD_DARK, 0, f.h - 0.005, 0);
    b.put(new THREE.CircleGeometry(r * 0.82, 16).rotateX(-Math.PI / 2), CARD_IN, 0, f.h * 0.46, 0);
    // a few muted spare toys peeking over the rim (the real, simulated toys are drawn elsewhere)
    d.sph(col('toys.ball', 1, 'trim', 0.35), 0.075, -0.05, f.h * 0.78, 0.04, { seg: 12, rows: 9 });
    d.sph(col('toys.yarn', 1, 'trim', 0.4), 0.06, 0.07, f.h * 0.8, -0.03, { seg: 10, rows: 8 });
    d.sph(col('toys.feather', 1, 'trim', 0.45), 0.05, 0.02, f.h * 0.74, 0.1, { seg: 10, rows: 8, sx: 1.3 });
  },
};

/** Builds every piece of furniture into `main` (always drawn) and `detail` (dropped on low quality). */
export function buildFurniture(layout, main, detail, floorOnly) {
  for (const f of layout.furniture) {
    const build = FURNITURE_BUILDERS[f.type];
    if (!build) continue;
    const params = { ...(DIMS[f.type] || {}), ...(f.params || {}) };
    const piece = { ...f, params };
    const yaw = facingYaw(f.facing);
    const target = f.type === 'rug' ? floorOnly : main;
    target.frame(f.x, f.y || 0, f.z, yaw);
    detail.frame(f.x, f.y || 0, f.z, yaw);
    build(target, piece, detail);
  }
  main.frame();
  detail.frame();
  floorOnly.frame();
}
