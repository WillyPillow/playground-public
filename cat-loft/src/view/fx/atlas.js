// The one texture every effect is drawn from: an 8 x 8 grid of canvas-drawn cells. Shapes are drawn in
// near-white and tinted per particle; the emote stickers are drawn in their final palette colours.
import * as THREE from 'three';
import { PALETTE } from '../palette.js';

export const GRID = 8;
const CELL = 128;

/** Cell indices (row * 8 + column). */
export const CELLS = Object.freeze({
  blob: 0,
  puff: 1,
  heart: 2,
  sparkle: 3,
  zed: 4,
  note: 5,
  note2: 6,
  streak: 7,
  ring: 8,
  leaf: 9,
  crumb: 10,
  drop: 11,
  fibre: 12,
  shard: 13,
  flinch: 14,
  dot: 15,
  shadow: 16,
  // stickers
  alert: 24,
  question: 25,
  heartSticker: 26,
  sleep: 27,
  music: 28,
  anger: 29,
  sparkleSticker: 30,
  hungry: 31,
  dizzy: 32,
});

/** EmoteKind -> cell */
export const EMOTE_CELLS = Object.freeze({
  alert: CELLS.alert,
  question: CELLS.question,
  heart: CELLS.heartSticker,
  sleep: CELLS.sleep,
  music: CELLS.music,
  anger: CELLS.anger,
  sparkle: CELLS.sparkleSticker,
  hungry: CELLS.hungry,
  dizzy: CELLS.dizzy,
});

const W = '#ffffff';

function heartPath(g, cx, cy, s) {
  g.beginPath();
  g.moveTo(cx, cy + s * 0.9);
  g.bezierCurveTo(cx - s * 1.5, cy - s * 0.1, cx - s * 0.75, cy - s * 1.25, cx, cy - s * 0.42);
  g.bezierCurveTo(cx + s * 0.75, cy - s * 1.25, cx + s * 1.5, cy - s * 0.1, cx, cy + s * 0.9);
  g.closePath();
}

function starPath(g, cx, cy, r, pinch = 0.34) {
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
    const rr = i % 2 ? r * pinch : r;
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    if (i) g.lineTo(x, y);
    else g.moveTo(x, y);
  }
  g.closePath();
}

function zedPath(g, cx, cy, s) {
  g.beginPath();
  g.moveTo(cx - s, cy - s);
  g.lineTo(cx + s, cy - s);
  g.lineTo(cx - s, cy + s);
  g.lineTo(cx + s, cy + s);
}

function notePath(g, x, y, s, color) {
  // one eighth note: head, stem, flag
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.ellipse(x, y, s * 0.42, s * 0.32, -0.4, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = s * 0.2;
  g.beginPath();
  g.moveTo(x + s * 0.36, y - s * 0.05);
  g.lineTo(x + s * 0.36, y - s * 1.35);
  g.quadraticCurveTo(x + s * 0.95, y - s * 1.15, x + s * 0.9, y - s * 0.6);
  g.stroke();
}

function note2Path(g, x, y, s, color) {
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const [dx, dy] of [[-0.55, 0.12], [0.55, -0.12]]) {
    g.beginPath();
    g.ellipse(x + dx * s, y + dy * s, s * 0.36, s * 0.27, -0.4, 0, Math.PI * 2);
    g.fill();
  }
  g.lineWidth = s * 0.18;
  g.beginPath();
  g.moveTo(x - s * 0.24, y + s * 0.1);
  g.lineTo(x - s * 0.24, y - s * 1.15);
  g.lineTo(x + s * 0.86, y - s * 1.4);
  g.lineTo(x + s * 0.86, y - s * 0.14);
  g.stroke();
  g.lineWidth = s * 0.3;
  g.beginPath();
  g.moveTo(x - s * 0.24, y - s * 1.1);
  g.lineTo(x + s * 0.86, y - s * 1.35);
  g.stroke();
}

function fishPath(g, cx, cy, s) {
  g.beginPath();
  g.moveTo(cx + s, cy);
  g.bezierCurveTo(cx + s * 0.85, cy - s * 0.62, cx, cy - s * 0.72, cx - s * 0.45, cy - s * 0.18);
  g.lineTo(cx - s, cy - s * 0.62);
  g.lineTo(cx - s * 0.82, cy);
  g.lineTo(cx - s, cy + s * 0.62);
  g.lineTo(cx - s * 0.45, cy + s * 0.18);
  g.bezierCurveTo(cx, cy + s * 0.72, cx + s * 0.85, cy + s * 0.62, cx + s, cy);
  g.closePath();
}

/** @returns {THREE.CanvasTexture} */
export function createAtlas() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = GRID * CELL;
  const g = cv.getContext('2d');
  const fx = PALETTE.fx;
  const ink = fx.ink;
  const cream = PALETTE.day.trim;
  const accent = PALETTE.day.cushion;

  const cell = (index, draw) => {
    const x = (index % GRID) * CELL;
    const y = Math.floor(index / GRID) * CELL;
    g.save();
    g.beginPath();
    g.rect(x + 2, y + 2, CELL - 4, CELL - 4);
    g.clip();
    g.translate(x + CELL / 2, y + CELL / 2);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    draw(g);
    g.restore();
  };
  const R = CELL / 2 - 8; // usable half-size

  cell(CELLS.blob, () => {
    const grd = g.createRadialGradient(0, 0, 0, 0, 0, R);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.35, 'rgba(255,255,255,0.6)');
    grd.addColorStop(0.7, 'rgba(255,255,255,0.15)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(-R, -R, R * 2, R * 2);
  });
  cell(CELLS.shadow, () => {
    const grd = g.createRadialGradient(0, 0, 0, 0, 0, R);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.3, 'rgba(255,255,255,0.92)');
    grd.addColorStop(0.55, 'rgba(255,255,255,0.5)');
    grd.addColorStop(0.8, 'rgba(255,255,255,0.12)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(-R, -R, R * 2, R * 2);
  });
  cell(CELLS.puff, () => {
    // a chunky little cloud: overlapping soft-edged discs
    const lobes = [[0, 6, 30], [-24, 10, 22], [24, 12, 21], [-10, -14, 22], [14, -12, 20]];
    for (const [x, y, r] of lobes) {
      const grd = g.createRadialGradient(x, y, r * 0.55, x, y, r * 1.12);
      grd.addColorStop(0, 'rgba(255,255,255,1)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.beginPath();
      g.arc(x, y, r * 1.12, 0, Math.PI * 2);
      g.fill();
    }
  });
  // hearts and z shapes carry their own colours (emit them white): a cream rim keeps them readable on the coral rug
  cell(CELLS.heart, () => {
    g.fillStyle = cream;
    g.strokeStyle = cream;
    g.lineWidth = 16;
    heartPath(g, 0, 4, R * 0.66);
    g.fill();
    g.stroke();
    g.fillStyle = fx.heart;
    heartPath(g, 0, 4, R * 0.66);
    g.fill();
  });
  cell(CELLS.sparkle, () => {
    g.fillStyle = W;
    starPath(g, 0, 0, R, 0.3);
    g.fill();
  });
  cell(CELLS.zed, () => {
    g.strokeStyle = cream;
    g.lineWidth = 34;
    zedPath(g, 0, 0, R * 0.56);
    g.stroke();
    g.strokeStyle = fx.sleep;
    g.lineWidth = 18;
    zedPath(g, 0, 0, R * 0.56);
    g.stroke();
  });
  cell(CELLS.note, () => notePath(g, -10, 30, R * 0.72, W));
  cell(CELLS.note2, () => note2Path(g, -6, 32, R * 0.66, W));
  cell(CELLS.streak, () => {
    // tapered dash, thick at +x (the leading end)
    g.fillStyle = W;
    g.beginPath();
    g.moveTo(-R, 0);
    g.quadraticCurveTo(R * 0.3, -11, R - 9, -9);
    g.arc(R - 9, 0, 9, -Math.PI / 2, Math.PI / 2);
    g.quadraticCurveTo(R * 0.3, 11, -R, 0);
    g.fill();
  });
  cell(CELLS.ring, () => {
    g.strokeStyle = W;
    g.lineWidth = 9;
    g.beginPath();
    g.arc(0, 0, R - 6, 0, Math.PI * 2);
    g.stroke();
  });
  cell(CELLS.leaf, () => {
    g.fillStyle = W;
    g.beginPath();
    g.moveTo(0, -R);
    g.bezierCurveTo(R * 1.0, -R * 0.4, R * 0.75, R * 0.6, 0, R);
    g.bezierCurveTo(-R * 0.75, R * 0.6, -R * 1.0, -R * 0.4, 0, -R);
    g.fill();
    g.strokeStyle = 'rgba(205,205,205,1)';
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(0, -R * 0.7);
    g.lineTo(0, R * 0.8);
    g.stroke();
  });
  cell(CELLS.crumb, () => {
    g.fillStyle = W;
    g.beginPath();
    const pts = [[-0.7, -0.35], [-0.1, -0.8], [0.65, -0.5], [0.8, 0.2], [0.25, 0.75], [-0.55, 0.6]];
    pts.forEach(([x, y], i) => (i ? g.lineTo(x * R, y * R) : g.moveTo(x * R, y * R)));
    g.closePath();
    g.fill();
    g.strokeStyle = W;
    g.lineWidth = 14;
    g.stroke();
  });
  cell(CELLS.drop, () => {
    g.fillStyle = W;
    g.beginPath();
    g.moveTo(0, -R);
    g.bezierCurveTo(R * 0.2, -R * 0.3, R * 0.72, 0, R * 0.72, R * 0.36);
    g.arc(0, R * 0.36, R * 0.72, 0, Math.PI);
    g.bezierCurveTo(-R * 0.72, 0, -R * 0.2, -R * 0.3, 0, -R);
    g.fill();
  });
  cell(CELLS.fibre, () => {
    g.strokeStyle = W;
    g.lineWidth = 20;
    g.beginPath();
    g.moveTo(-R * 0.85, R * 0.3);
    g.quadraticCurveTo(0, -R * 0.75, R * 0.85, R * 0.1);
    g.stroke();
  });
  cell(CELLS.shard, () => {
    g.fillStyle = W;
    g.strokeStyle = W;
    g.lineWidth = 12;
    g.beginPath();
    g.moveTo(-R * 0.6, R * 0.55);
    g.lineTo(R * 0.05, -R * 0.75);
    g.lineTo(R * 0.7, R * 0.4);
    g.closePath();
    g.fill();
    g.stroke();
  });
  cell(CELLS.flinch, () => {
    // three short strokes fanning up and out: a comic flinch mark
    g.strokeStyle = W;
    g.lineWidth = 15;
    for (const a of [-0.75, 0, 0.75]) {
      const dx = Math.sin(a);
      const dy = -Math.cos(a);
      g.beginPath();
      g.moveTo(dx * R * 0.3, R * 0.55 + dy * R * 0.3);
      g.lineTo(dx * R * (a ? 0.95 : 1.15), R * 0.55 + dy * R * (a ? 0.95 : 1.15));
      g.stroke();
    }
  });
  cell(CELLS.dot, () => {
    g.fillStyle = W;
    g.beginPath();
    g.arc(0, 0, R * 0.8, 0, Math.PI * 2);
    g.fill();
  });

  // ---- stickers: cream disc, short hard shadow, bold icon ----
  const sticker = (index, icon) =>
    cell(index, () => {
      const r = R - 5;
      g.fillStyle = 'rgba(59,42,51,0.3)';
      g.beginPath();
      g.arc(0, 5, r, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = cream;
      g.beginPath();
      g.arc(0, -1, r, 0, Math.PI * 2);
      g.fill();
      g.translate(0, -1);
      icon(r);
    });

  sticker(CELLS.alert, (r) => {
    // a drawn exclamation: wedge and dot
    g.fillStyle = fx.heart;
    g.beginPath();
    g.moveTo(-r * 0.2, -r * 0.62);
    g.quadraticCurveTo(0, -r * 0.78, r * 0.2, -r * 0.62);
    g.lineTo(r * 0.09, r * 0.14);
    g.quadraticCurveTo(0, r * 0.22, -r * 0.09, r * 0.14);
    g.closePath();
    g.fill();
    g.beginPath();
    g.arc(0, r * 0.5, r * 0.15, 0, Math.PI * 2);
    g.fill();
  });
  sticker(CELLS.question, (r) => {
    g.strokeStyle = ink;
    g.lineWidth = r * 0.22;
    g.beginPath();
    g.arc(0, -r * 0.3, r * 0.3, Math.PI * 1.02, Math.PI * 2.38);
    g.quadraticCurveTo(0, r * 0.04, 0, r * 0.2);
    g.stroke();
    g.fillStyle = ink;
    g.beginPath();
    g.arc(0, r * 0.54, r * 0.14, 0, Math.PI * 2);
    g.fill();
  });
  sticker(CELLS.heartSticker, (r) => {
    g.fillStyle = fx.heart;
    heartPath(g, 0, r * 0.08, r * 0.52);
    g.fill();
  });
  sticker(CELLS.sleep, (r) => {
    g.strokeStyle = fx.sleep;
    g.lineWidth = r * 0.16;
    zedPath(g, -r * 0.2, r * 0.18, r * 0.3);
    g.stroke();
    g.lineWidth = r * 0.12;
    zedPath(g, r * 0.36, -r * 0.34, r * 0.18);
    g.stroke();
  });
  sticker(CELLS.music, (r) => note2Path(g, -r * 0.08, r * 0.42, r * 0.5, ink));
  sticker(CELLS.anger, (r) => {
    // the comic "vein": four hooked corners around an empty cross
    g.strokeStyle = PALETTE.toys.laser;
    g.lineWidth = r * 0.2;
    for (let i = 0; i < 4; i++) {
      g.save();
      g.rotate((i * Math.PI) / 2);
      g.beginPath();
      g.moveTo(r * 0.16, -r * 0.56);
      g.quadraticCurveTo(r * 0.16, -r * 0.16, r * 0.56, -r * 0.16);
      g.stroke();
      g.restore();
    }
  });
  sticker(CELLS.sparkleSticker, (r) => {
    g.fillStyle = accent;
    starPath(g, -r * 0.1, r * 0.06, r * 0.56, 0.32);
    g.fill();
    starPath(g, r * 0.42, -r * 0.42, r * 0.24, 0.32);
    g.fill();
  });
  sticker(CELLS.hungry, (r) => {
    g.fillStyle = PALETTE.toys.treat;
    fishPath(g, 0, 0, r * 0.6);
    g.fill();
    g.fillStyle = cream;
    g.beginPath();
    g.arc(r * 0.3, -r * 0.1, r * 0.07, 0, Math.PI * 2);
    g.fill();
  });
  sticker(CELLS.dizzy, (r) => {
    g.strokeStyle = ink;
    g.lineWidth = r * 0.15;
    g.beginPath();
    for (let i = 0; i <= 60; i++) {
      const t = i / 60;
      const a = t * Math.PI * 4.6;
      const rr = r * (0.06 + t * 0.56);
      const x = Math.cos(a) * rr;
      const y = Math.sin(a) * rr;
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();
  });

  const tex = new THREE.CanvasTexture(cv);
  // Uploaded premultiplied and undecoded: the shader divides the alpha back out and decodes sRGB itself, so
  // filtered and mip-mapped edges never pick up the black that hides in a canvas's transparent pixels.
  tex.colorSpace = THREE.NoColorSpace;
  tex.premultiplyAlpha = true;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 2;
  return tex;
}
