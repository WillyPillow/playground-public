// The default loft as pure data: a furniture list, and small per-type helpers that derive every piece's
// collision solids, standable surfaces, named spots and loose props. No three.js, no DOM.
//
// Builders work in the piece's LOCAL frame (local +z = its front, local +x = its left-to-right width) and
// `place()` rotates that into the room by `facing` (0 = +z, 1 = +x, 2 = -z, 3 = -x), so the dimensions live in
// one place: DIMS below, which the view imports to build matching meshes.
//
// Extra fields beyond the typedefs in ../types.js (all optional, all plain data):
//   Surface.stepOn   true: so low that cats just walk onto it from the floor (the cat bed); navigation treats it as floor
//   Surface.rim      height (world y) of the walls around an enclosed surface that a jump in or out must clear
//   Surface.entry    '+x' | '-x' | '+z' | '-z': the only side an enclosed surface can be entered from (the cubby)
//   Layout.zones     soft floor zones with no collision: [{ id, kind: 'rug', minX, maxX, minZ, maxZ, y }]
//   Layout.rug       the rug rectangle { minX, maxX, minZ, maxZ, y } (the play area the camera frames by default)
//   Layout.window.z  z of the wall plane the window is in

import { SPOT_NAMES } from '../types.js';

export const ROOM = Object.freeze({ width: 5.2, depth: 4.4, height: 2.6 });

/** Per-type dimensions shared by the collision shapes and the meshes. Metres. */
export const DIMS = Object.freeze({
  sofa: Object.freeze({ seatY: 0.42, seatDepth: 0.6, backDepth: 0.22, backY: 0.8, armWidth: 0.18, armY: 0.58 }),
  rug: Object.freeze({ thickness: 0.02 }),
  sideTable: Object.freeze({ topThickness: 0.04, legInset: 0.05 }),
  windowSeat: Object.freeze({ cushion: 0.09 }),
  bookshelf: Object.freeze({ shelves: 4, board: 0.03 }),
  sideboard: Object.freeze({ legH: 0.08 }),
  catTree: Object.freeze({
    baseH: 0.05,
    slab: 0.04,
    platform: 0.5,
    levels: Object.freeze([0.55, 1.0, 1.45]),
    cubbyWall: 0.03,
    postR: 0.05,
    // platform centres in the local frame (x, z); platform 0 is the roof of the cubby, 2 is the top bed
    centres: Object.freeze([Object.freeze([-0.125, 0.125]), Object.freeze([0.125, -0.125]), Object.freeze([-0.125, -0.125])]),
    posts: Object.freeze([Object.freeze([0.25, -0.25, 1]), Object.freeze([-0.3, -0.3, 2])]), // local x, z, platform index it carries
  }),
  scratchPost: Object.freeze({ baseH: 0.04, postR: 0.07, spotDistance: 0.4 }),
  box: Object.freeze({ wall: 0.02, floorY: 0.01 }),
  catBed: Object.freeze({ surfaceY: 0.1, inner: 0.56 }),
  bowl: Object.freeze({ spotDistance: 0.32 }),
  lamp: Object.freeze({ baseH: 0.04, poleR: 0.03, shadeY: 1.2 }),
  wallShelf: Object.freeze({ thickness: 0.04 }),
  toyBasket: Object.freeze({ wall: 0.03, spotDistance: 0.48 }),
});

/** The furniture of the default loft. x, z are footprint centres; w is along world x, d along world z. */
export const FURNITURE = Object.freeze([
  { id: 'rug', type: 'rug', x: 0.15, z: 0.35, y: 0, w: 2.8, d: 2.0, h: 0.02, facing: 0 },
  { id: 'sofa', type: 'sofa', x: -2.15, z: 0.35, y: 0, w: 0.9, d: 1.8, h: 0.8, facing: 1 },
  { id: 'sideTable', type: 'sideTable', x: -2.2, z: -0.95, y: 0, w: 0.5, d: 0.5, h: 0.5, facing: 1 },
  { id: 'windowSeat', type: 'windowSeat', x: -0.3, z: -1.925, y: 0, w: 1.7, d: 0.55, h: 0.5, facing: 0 },
  { id: 'bookshelf', type: 'bookshelf', x: -2.4, z: -1.75, y: 0, w: 0.4, d: 0.9, h: 1.45, facing: 1 },
  { id: 'sideboard', type: 'sideboard', x: 1.25, z: -1.95, y: 0, w: 1.1, d: 0.5, h: 0.72, facing: 0 },
  { id: 'catTree', type: 'catTree', x: 2.2, z: -1.8, y: 0, w: 0.75, d: 0.75, h: 1.5, facing: 0 },
  { id: 'scratchPost', type: 'scratchPost', x: 2.2, z: 0.2, y: 0, w: 0.42, d: 0.42, h: 0.85, facing: 3 },
  { id: 'box', type: 'box', x: 1.0, z: 1.35, y: 0, w: 0.62, d: 0.5, h: 0.32, facing: 0 },
  { id: 'catBed', type: 'catBed', x: -1.3, z: 1.75, y: 0, w: 0.8, d: 0.8, h: 0.14, facing: 0 },
  { id: 'foodBowl', type: 'bowl', x: 2.35, z: 1.15, y: 0, w: 0.22, d: 0.22, h: 0.07, facing: 3, params: { spot: 'food', contents: 'kibble' } },
  { id: 'waterBowl', type: 'bowl', x: 2.35, z: 1.5, y: 0, w: 0.22, d: 0.22, h: 0.07, facing: 3, params: { spot: 'water', contents: 'water' } },
  { id: 'lamp', type: 'lamp', x: -2.3, z: 1.85, y: 0, w: 0.35, d: 0.35, h: 1.55, facing: 1 },
  { id: 'wallShelfA', type: 'wallShelf', x: -1.75, z: -2.06, y: 0.96, w: 0.7, d: 0.28, h: 0.04, facing: 0 },
  { id: 'wallShelfB', type: 'wallShelf', x: 1.2, z: -2.06, y: 1.3, w: 0.7, d: 0.28, h: 0.04, facing: 0 },
  { id: 'toyBasket', type: 'toyBasket', x: 2.3, z: 1.95, y: 0, w: 0.4, d: 0.4, h: 0.28, facing: 3 },
]);

/** The window: on the back wall. */
export const WINDOW = Object.freeze({ x: -0.3, z: -ROOM.depth / 2, width: 1.5, height: 1.15, sill: 0.95, wall: 'back' });

/** Loose props: where each starts (on which surface) and what it looks like. */
export const PROPS = Object.freeze([
  { id: 'mug1', kind: 'mug', surface: 'sideTable.top', x: -2.04, z: -1.08, radius: 0.045, height: 0.095, color: '#e9785f' },
  { id: 'remote', kind: 'remote', surface: 'sideTable.top', x: -2.06, z: -0.8, radius: 0.035, height: 0.025, color: '#3b3f4a' },
  { id: 'pencilCup', kind: 'cup', surface: 'sideboard.top', x: 0.84, z: -1.8, radius: 0.04, height: 0.11, color: '#6fa8c9' },
  { id: 'pot', kind: 'pot', surface: 'sideboard.top', x: 1.3, z: -1.79, radius: 0.055, height: 0.1, color: '#c9764d' },
  { id: 'mug2', kind: 'mug', surface: 'sideboard.top', x: 1.68, z: -1.81, radius: 0.045, height: 0.095, color: '#f2c14e' },
  { id: 'vase', kind: 'vase', surface: 'bookshelf.top', x: -2.3, z: -1.42, radius: 0.04, height: 0.16, color: '#8fb9a8' },
]);

const HALF_PI = Math.PI / 2;
const DIR_NAMES = ['+z', '+x', '-z', '-x'];

/** Yaw of a piece's front direction. */
export const facingYaw = (facing) => [0, HALF_PI, Math.PI, -HALF_PI][facing & 3];

/** Local point (lx, lz) of furniture f -> world { x, z }. */
export function localToWorld(f, lx, lz) {
  switch (f.facing & 3) {
    case 1: return { x: f.x + lz, z: f.z - lx };
    case 2: return { x: f.x - lx, z: f.z - lz };
    case 3: return { x: f.x - lz, z: f.z + lx };
    default: return { x: f.x + lx, z: f.z + lz };
  }
}

/** Size of a piece in its local frame: W along local x, D along local z (front at +D/2). */
export function localSize(f) {
  return f.facing & 1 ? { W: f.d, D: f.w } : { W: f.w, D: f.d };
}

/** Local rectangle -> world { minX, maxX, minZ, maxZ }. */
function place(f, lx0, lx1, lz0, lz1) {
  const a = localToWorld(f, lx0, lz0);
  const b = localToWorld(f, lx1, lz1);
  return { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z) };
}

const r3 = (v) => Math.round(v * 1e6) / 1e6;

function solid(out, f, name, rect, minY, maxY, blocksFloor, soft = false) {
  const s = { id: `${f.id}.${name}`, furniture: f.id, minX: r3(rect.minX), maxX: r3(rect.maxX), minY, maxY, minZ: r3(rect.minZ), maxZ: r3(rect.maxZ), blocksFloor };
  if (soft) s.soft = true;
  out.solids.push(s);
  return s;
}

function surface(out, f, name, rect, y, kind, comfort, extra) {
  const s = { id: `${f.id}.${name}`, furniture: f.id, y, minX: r3(rect.minX), maxX: r3(rect.maxX), minZ: r3(rect.minZ), maxZ: r3(rect.maxZ), kind, comfort, ...extra };
  out.surfaces.push(s);
  return s;
}

function spot(out, name, f, lx, lz, y, yaw, surfaceId) {
  const p = localToWorld(f, lx, lz);
  const s = { x: r3(p.x), z: r3(p.z), y, yaw };
  if (surfaceId) s.surface = surfaceId;
  out.spots[name] = s;
}

/** One builder per furniture type: (out, furniture) -> pushes solids / surfaces / spots. */
export const BUILDERS = {
  rug(out, f) {
    const r = place(f, -f.w / 2, f.w / 2, -f.d / 2, f.d / 2);
    out.rug = { minX: r3(r.minX), maxX: r3(r.maxX), minZ: r3(r.minZ), maxZ: r3(r.maxZ), y: f.h };
    out.zones.push({ id: f.id, kind: 'rug', ...out.rug });
  },

  sofa(out, f) {
    const { W, D } = localSize(f);
    const k = DIMS.sofa;
    const backFront = -D / 2 + k.backDepth;
    const armIn = W / 2 - k.armWidth;
    solid(out, f, 'back', place(f, -W / 2, W / 2, -D / 2, backFront), 0, k.backY, true, true);
    solid(out, f, 'armL', place(f, -W / 2, -armIn, backFront, D / 2), 0, k.armY, true, true);
    solid(out, f, 'armR', place(f, armIn, W / 2, backFront, D / 2), 0, k.armY, true, true);
    solid(out, f, 'base', place(f, -armIn, armIn, backFront, D / 2), 0, k.seatY, true, true);
    surface(out, f, 'seat', place(f, -armIn, armIn, D / 2 - k.seatDepth, D / 2), k.seatY, 'seat', 0.8);
    surface(out, f, 'back', place(f, -W / 2, W / 2, -D / 2, backFront), k.backY, 'top', 0.3);
    surface(out, f, 'armL', place(f, -W / 2, -armIn, backFront, D / 2), k.armY, 'top', 0.2);
    surface(out, f, 'armR', place(f, armIn, W / 2, backFront, D / 2), k.armY, 'top', 0.2);
  },

  sideTable(out, f) {
    const { W, D } = localSize(f);
    const rect = place(f, -W / 2, W / 2, -D / 2, D / 2);
    solid(out, f, 'body', rect, 0, f.h, true);
    surface(out, f, 'top', rect, f.h, 'top', 0.1);
  },

  windowSeat(out, f) {
    const { W, D } = localSize(f);
    const rect = place(f, -W / 2, W / 2, -D / 2, D / 2);
    solid(out, f, 'body', rect, 0, f.h, true, true);
    surface(out, f, 'top', rect, f.h, 'seat', 0.8);
    // sitting at the middle of the cushion, nose to the glass
    spot(out, 'windowWatch', f, 0, -0.04, f.h, facingYaw(f.facing) + Math.PI, `${f.id}.top`);
  },

  bookshelf(out, f) {
    const { W, D } = localSize(f);
    const rect = place(f, -W / 2, W / 2, -D / 2, D / 2);
    solid(out, f, 'body', rect, 0, f.h, true);
    surface(out, f, 'top', rect, f.h, 'top', 0.2);
  },

  sideboard(out, f) {
    const { W, D } = localSize(f);
    const rect = place(f, -W / 2, W / 2, -D / 2, D / 2);
    solid(out, f, 'body', rect, 0, f.h, true);
    surface(out, f, 'top', rect, f.h, 'top', 0.1);
  },

  catTree(out, f) {
    const { W, D } = localSize(f);
    const k = DIMS.catTree;
    const hp = k.platform / 2;
    solid(out, f, 'base', place(f, -W / 2, W / 2, -D / 2, D / 2), 0, k.baseH, true, true);
    const names = ['p1', 'p2', 'top'];
    k.levels.forEach((y, i) => {
      const [cx, cz] = k.centres[i];
      const rect = place(f, cx - hp, cx + hp, cz - hp, cz + hp);
      solid(out, f, names[i], rect, y - k.slab, y, false, true);
      surface(out, f, names[i], rect, y, i === 2 ? 'bed' : 'platform', i === 2 ? 0.9 : 0.4);
    });
    // the cubby: three walls under the first platform, open at the front
    const [cx, cz] = k.centres[0];
    const roof = k.levels[0] - k.slab;
    const t = k.cubbyWall;
    solid(out, f, 'cubbyL', place(f, cx - hp, cx - hp + t, cz - hp, cz + hp), k.baseH, roof, false, true);
    solid(out, f, 'cubbyR', place(f, cx + hp - t, cx + hp, cz - hp, cz + hp), k.baseH, roof, false, true);
    solid(out, f, 'cubbyBack', place(f, cx - hp + t, cx + hp - t, cz - hp, cz - hp + t), k.baseH, roof, false, true);
    surface(out, f, 'cubby', place(f, cx - hp + t, cx + hp - t, cz - hp + t, cz + hp), k.baseH, 'boxFloor', 0.7, {
      enclosed: true,
      entry: DIR_NAMES[f.facing & 3],
    });
    for (const [px, pz, level] of k.posts) {
      solid(out, f, `post${level}`, place(f, px - k.postR, px + k.postR, pz - k.postR, pz + k.postR), k.baseH, k.levels[level] - k.slab, false);
    }
  },

  scratchPost(out, f) {
    const { W, D } = localSize(f);
    const k = DIMS.scratchPost;
    solid(out, f, 'base', place(f, -W / 2, W / 2, -D / 2, D / 2), 0, k.baseH, false);
    solid(out, f, 'post', place(f, -k.postR, k.postR, -k.postR, k.postR), k.baseH, f.h, true);
    spot(out, 'scratch', f, 0, k.spotDistance, 0, facingYaw(f.facing) + Math.PI);
  },

  box(out, f) {
    const { W, D } = localSize(f);
    const k = DIMS.box;
    const t = k.wall;
    solid(out, f, 'bottom', place(f, -W / 2, W / 2, -D / 2, D / 2), 0, k.floorY, true);
    solid(out, f, 'wallL', place(f, -W / 2, -W / 2 + t, -D / 2, D / 2), 0, f.h, true);
    solid(out, f, 'wallR', place(f, W / 2 - t, W / 2, -D / 2, D / 2), 0, f.h, true);
    solid(out, f, 'wallBack', place(f, -W / 2 + t, W / 2 - t, -D / 2, -D / 2 + t), 0, f.h, true);
    solid(out, f, 'wallFront', place(f, -W / 2 + t, W / 2 - t, D / 2 - t, D / 2), 0, f.h, true);
    surface(out, f, 'floor', place(f, -W / 2 + t, W / 2 - t, -D / 2 + t, D / 2 - t), k.floorY, 'boxFloor', 0.6, { enclosed: true, rim: f.h });
    spot(out, 'box', f, 0, 0, k.floorY, 0.7, `${f.id}.floor`);
  },

  catBed(out, f) {
    const { W, D } = localSize(f);
    const k = DIMS.catBed;
    solid(out, f, 'cushion', place(f, -W / 2, W / 2, -D / 2, D / 2), 0, k.surfaceY, false, true);
    surface(out, f, 'top', place(f, -k.inner / 2, k.inner / 2, -k.inner / 2, k.inner / 2), k.surfaceY, 'bed', 1.0, { stepOn: true });
    spot(out, 'bed', f, 0, 0, k.surfaceY, 0.6, `${f.id}.top`);
  },

  bowl(out, f) {
    const { W, D } = localSize(f);
    solid(out, f, 'body', place(f, -W / 2, W / 2, -D / 2, D / 2), 0, f.h, true);
    spot(out, f.params.spot, f, 0, DIMS.bowl.spotDistance, 0, facingYaw(f.facing) + Math.PI);
  },

  lamp(out, f) {
    const { W, D } = localSize(f);
    const k = DIMS.lamp;
    solid(out, f, 'base', place(f, -W / 2, W / 2, -D / 2, D / 2), 0, k.baseH, true);
    solid(out, f, 'pole', place(f, -k.poleR, k.poleR, -k.poleR, k.poleR), k.baseH, k.shadeY, false);
    solid(out, f, 'shade', place(f, -W / 2, W / 2, -D / 2, D / 2), k.shadeY, f.h, false, true);
  },

  wallShelf(out, f) {
    const { W, D } = localSize(f);
    const rect = place(f, -W / 2, W / 2, -D / 2, D / 2);
    solid(out, f, 'board', rect, f.y, f.y + f.h, false);
    surface(out, f, 'top', rect, f.y + f.h, 'shelf', 0.3);
  },

  toyBasket(out, f) {
    const { W, D } = localSize(f);
    solid(out, f, 'body', place(f, -W / 2, W / 2, -D / 2, D / 2), 0, f.h, true, true);
    spot(out, 'toyBasket', f, 0, DIMS.toyBasket.spotDistance, 0, facingYaw(f.facing) + Math.PI);
  },
};

/**
 * Builds the default loft.
 * @returns {import('../types.js').Layout & { zones: object[], rug: object }}
 */
export function createLayout() {
  const out = { solids: [], surfaces: [], spots: {}, zones: [], rug: null };
  const furniture = FURNITURE.map((f) => ({ ...f, params: { ...(DIMS[f.type] || {}), ...(f.params || {}) } }));
  for (const f of furniture) {
    const build = BUILDERS[f.type];
    if (!build) throw new Error(`layout: no builder for furniture type "${f.type}"`);
    build(out, f);
  }
  for (const name of SPOT_NAMES) {
    if (!out.spots[name]) throw new Error(`layout: spot "${name}" is missing`);
  }
  const props = PROPS.map((p) => ({ ...p }));
  for (const p of props) {
    if (!out.surfaces.some((s) => s.id === p.surface)) throw new Error(`layout: prop "${p.id}" names unknown surface "${p.surface}"`);
  }
  return {
    room: { ...ROOM },
    furniture,
    solids: out.solids,
    surfaces: out.surfaces,
    spots: out.spots,
    props,
    zones: out.zones,
    rug: out.rug,
    window: { ...WINDOW },
  };
}
