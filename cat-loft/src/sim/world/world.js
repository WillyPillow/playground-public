// The room as the simulation sees it: collision queries, floor navigation (grid A* + smoothing),
// jump links between the floor and furniture tops, routes that chain walking and jumping, and raycasts.
// Pure data in, plain objects out. No three.js, no DOM.

import { clamp } from '../../core/math.js';
import { planJump, JUMP_LIMITS } from './jump.js';

/** Collision radius of a cat on the ground. */
export const CAT_RADIUS = 0.16;
/** Clearance the path planner keeps from blocking solids and walls (a little more than the cat). */
export const NAV_RADIUS = 0.18;
const CELL = 0.15;
const STEP_MAX_Y = 0.16; // non-blocking solids up to this height are simply walked over
const SQRT2 = Math.SQRT2;

/**
 * @typedef {import('../types.js').Surface} Surface
 * @typedef {import('../types.js').Solid} Solid
 * @typedef {{ x: number, y: number, z: number, surface: string|null }} JumpEnd
 * @typedef {{ from: JumpEnd, to: JumpEnd, cost: number, minApex?: number }} JumpLink
 * @typedef {{ type: 'walk', surface: string|null, to: { x: number, z: number } }
 *          | { type: 'jump', from: {x:number,y:number,z:number}, to: {x:number,y:number,z:number}, toSurface: string|null, minApex?: number }} RouteStep
 */

const _sight = { x: 0, y: 0, z: 0 };

export class World {
  /** @param {import('../types.js').Layout} layout */
  constructor(layout) {
    this.layout = layout;
    this.room = layout.room;
    /** @type {Solid[]} */
    this.solids = layout.solids;
    /** @type {Surface[]} */
    this.surfaces = layout.surfaces;
    this.spots = layout.spots;
    this.props = layout.props;
    this.zones = layout.zones || [];
    const hw = this.room.width / 2;
    const hd = this.room.depth / 2;
    /** Walkable floor rectangle: the room inset by a cat radius. */
    this.bounds = { minX: -hw + CAT_RADIUS, maxX: hw - CAT_RADIUS, minZ: -hd + CAT_RADIUS, maxZ: hd - CAT_RADIUS };

    this._surfById = new Map(this.surfaces.map((s) => [s.id, s]));
    this._blockers = this.solids.filter((s) => s.blocksFloor);
    this._steps = this.solids.filter((s) => !s.blocksFloor && s.minY <= 0.001 && s.maxY <= STEP_MAX_Y);
    this._stepOns = this.surfaces.filter((s) => s.stepOn);
    this._buildGrid();
    /** @type {JumpLink[]} */
    this.jumpLinks = [];
    this._buildJumpLinks();
    this._buildRouteNodes();
  }

  // ------------------------------------------------------------------------------------------- surfaces

  /** @returns {Surface|null} */
  surfaceById(id) {
    return (id != null && this._surfById.get(id)) || null;
  }

  /**
   * The surface under (x, z) at about height y. null means the floor (or nothing there).
   * @returns {Surface|null}
   */
  surfaceAt(x, z, y, tolerance = 0.08) {
    let best = null;
    let bestD = tolerance;
    const e = 0.02;
    for (const s of this.surfaces) {
      if (x < s.minX - e || x > s.maxX + e || z < s.minZ - e || z > s.maxZ + e) continue;
      const d = Math.abs(s.y - y);
      if (d <= bestD) {
        best = s;
        bestD = d;
      }
    }
    return best;
  }

  /** Highest solid or surface top at or below maxY under (x, z); 0 for bare floor. */
  groundHeight(x, z, maxY = Infinity) {
    let y = 0;
    for (const s of this.solids) {
      if (s.maxY > y && s.maxY <= maxY && x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ) y = s.maxY;
    }
    for (const s of this.surfaces) {
      if (s.y > y && s.y <= maxY && x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ) y = s.y;
    }
    return y;
  }

  /** Height of the walked-on floor at (x, z): 0, or the top of a low step-over piece (cat bed, scratch-post base). */
  floorHeight(x, z) {
    let y = 0;
    for (const s of this._steps) {
      if (s.maxY > y && x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ) y = s.maxY;
    }
    return y;
  }

  /** The step-on surface (e.g. the cat bed) under a floor point, or null. */
  stepSurfaceAt(x, z) {
    for (const s of this._stepOns) {
      if (x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ) return s;
    }
    return null;
  }

  /** Navigation id of a surface: null for the floor, for unknown ids and for step-on surfaces. */
  navSurfaceId(surfaceId) {
    const s = this.surfaceById(surfaceId);
    return s && !s.stepOn ? s.id : null;
  }

  // ------------------------------------------------------------------------------------------- walkability

  _floorClear(x, z, r) {
    const hw = this.room.width / 2;
    const hd = this.room.depth / 2;
    if (!(x >= -hw + r && x <= hw - r && z >= -hd + r && z <= hd - r)) return false;
    const b = this._blockers;
    for (let i = 0; i < b.length; i++) {
      const s = b[i];
      if (x > s.minX - r && x < s.maxX + r && z > s.minZ - r && z < s.maxZ + r) return false;
    }
    return true;
  }

  /**
   * On the floor (surfaceId null): clear of blocking solids and walls by `radius`.
   * On a surface: inside its rectangle (a small margin in from the edge).
   */
  isWalkable(x, z, surfaceId = null, radius = CAT_RADIUS) {
    const s = this.surfaceById(surfaceId);
    if (!s) return this._floorClear(x, z, radius);
    const mx = Math.min(radius * 0.5, (s.maxX - s.minX) / 2);
    const mz = Math.min(radius * 0.5, (s.maxZ - s.minZ) / 2);
    const e = 1e-6;
    if (x < s.minX + mx - e || x > s.maxX - mx + e || z < s.minZ + mz - e || z > s.maxZ - mz + e) return false;
    return s.stepOn ? this._floorClear(x, z, radius) : true;
  }

  /** Nearest valid standing point on the floor (null) or within the named surface. Returns a new { x, z }. */
  clampToWalkable(x, z, surfaceId = null) {
    const s = this.surfaceById(surfaceId);
    if (s) {
      const mx = Math.min(CAT_RADIUS * 0.5, (s.maxX - s.minX) / 2);
      const mz = Math.min(CAT_RADIUS * 0.5, (s.maxZ - s.minZ) / 2);
      const p = { x: clamp(x, s.minX + mx, s.maxX - mx), z: clamp(z, s.minZ + mz, s.maxZ - mz) };
      if (!s.stepOn || this._floorClear(p.x, p.z, NAV_RADIUS)) return p;
      x = p.x;
      z = p.z;
    }
    if (!Number.isFinite(x)) x = 0;
    if (!Number.isFinite(z)) z = 0;
    if (this._floorClear(x, z, NAV_RADIUS) && this._nearMain(x, z)) return { x, z };
    const c = this._nearestFreeCell(x, z);
    return { x: this._cx(c % this._cols), z: this._cz((c / this._cols) | 0) };
  }

  /**
   * Pushes a floor point out of blocking solids and back inside the walls (mutates and returns `pos`).
   * Used every tick by the cat motor, so it never allocates.
   */
  resolveFloor(pos, r = CAT_RADIUS) {
    const b = this._blockers;
    for (let pass = 0; pass < 2; pass++) {
      let moved = false;
      for (let i = 0; i < b.length; i++) {
        const s = b[i];
        const l = pos.x - (s.minX - r);
        const rr = s.maxX + r - pos.x;
        const n = pos.z - (s.minZ - r);
        const f = s.maxZ + r - pos.z;
        if (l <= 0 || rr <= 0 || n <= 0 || f <= 0) continue;
        const m = Math.min(l, rr, n, f);
        if (m === l) pos.x = s.minX - r;
        else if (m === rr) pos.x = s.maxX + r;
        else if (m === n) pos.z = s.minZ - r;
        else pos.z = s.maxZ + r;
        moved = true;
      }
      const bd = this.bounds;
      pos.x = clamp(pos.x, bd.minX - CAT_RADIUS + r, bd.maxX + CAT_RADIUS - r);
      pos.z = clamp(pos.z, bd.minZ - CAT_RADIUS + r, bd.maxZ + CAT_RADIUS - r);
      if (!moved) break;
    }
    return pos;
  }

  /**
   * A walkable point: on the floor (optionally within `radius` of `near`) or on the named surface.
   * @param {import('../../core/rng.js').Rng} rng
   * @returns {{ x: number, z: number }}
   */
  randomPoint(rng, { near = null, radius = Infinity, surfaceId = null } = {}) {
    const s = this.surfaceById(surfaceId);
    if (s && !s.stepOn) {
      const mx = Math.min(CAT_RADIUS * 0.6, (s.maxX - s.minX) / 2);
      const mz = Math.min(CAT_RADIUS * 0.6, (s.maxZ - s.minZ) / 2);
      return { x: rng.range(s.minX + mx, s.maxX - mx), z: rng.range(s.minZ + mz, s.maxZ - mz) };
    }
    const b = this.bounds;
    for (let i = 0; i < 40; i++) {
      let x;
      let z;
      if (s) {
        x = rng.range(s.minX, s.maxX);
        z = rng.range(s.minZ, s.maxZ);
      } else if (near && Number.isFinite(radius)) {
        const a = rng.range(0, Math.PI * 2);
        const d = radius * Math.sqrt(rng.next());
        x = near.x + Math.sin(a) * d;
        z = near.z + Math.cos(a) * d;
      } else {
        x = rng.range(b.minX, b.maxX);
        z = rng.range(b.minZ, b.maxZ);
      }
      if (this._floorClear(x, z, NAV_RADIUS) && this._nearMain(x, z)) return { x, z };
    }
    const p = near || (s ? { x: (s.minX + s.maxX) / 2, z: (s.minZ + s.maxZ) / 2 } : { x: 0, z: 0 });
    return this.clampToWalkable(p.x, p.z, null);
  }

  // ------------------------------------------------------------------------------------------- floor grid

  _cx(i) {
    return -this.room.width / 2 + (i + 0.5) * CELL;
  }

  _cz(j) {
    return -this.room.depth / 2 + (j + 0.5) * CELL;
  }

  _cellAt(x, z) {
    const i = clamp(Math.floor((x + this.room.width / 2) / CELL), 0, this._cols - 1);
    const j = clamp(Math.floor((z + this.room.depth / 2) / CELL), 0, this._rows - 1);
    return j * this._cols + i;
  }

  _buildGrid() {
    const cols = (this._cols = Math.ceil(this.room.width / CELL));
    const rows = (this._rows = Math.ceil(this.room.depth / CELL));
    const n = cols * rows;
    const open = new Uint8Array(n);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) open[j * cols + i] = this._floorClear(this._cx(i), this._cz(j), NAV_RADIUS) ? 1 : 0;
    // keep only the largest connected region, so every free cell can reach every other
    const label = new Int32Array(n);
    const stack = new Int32Array(n);
    let bestLabel = 0;
    let bestSize = 0;
    let next = 0;
    for (let start = 0; start < n; start++) {
      if (!open[start] || label[start]) continue;
      const id = ++next;
      let size = 0;
      let top = 0;
      stack[top++] = start;
      label[start] = id;
      while (top) {
        const c = stack[--top];
        size++;
        const ci = c % cols;
        const cj = (c / cols) | 0;
        if (ci > 0 && open[c - 1] && !label[c - 1]) (label[c - 1] = id), (stack[top++] = c - 1);
        if (ci < cols - 1 && open[c + 1] && !label[c + 1]) (label[c + 1] = id), (stack[top++] = c + 1);
        if (cj > 0 && open[c - cols] && !label[c - cols]) (label[c - cols] = id), (stack[top++] = c - cols);
        if (cj < rows - 1 && open[c + cols] && !label[c + cols]) (label[c + cols] = id), (stack[top++] = c + cols);
      }
      if (size > bestSize) (bestSize = size), (bestLabel = id);
    }
    const free = (this._free = new Uint8Array(n));
    for (let c = 0; c < n; c++) free[c] = label[c] === bestLabel && bestLabel ? 1 : 0;
    // A* scratch
    this._g = new Float32Array(n);
    this._parent = new Int32Array(n);
    this._seen = new Uint32Array(n);
    this._closed = new Uint32Array(n);
    this._stamp = 0;
    this._heapCell = new Int32Array(n * 8 + 8);
    this._heapKey = new Float32Array(n * 8 + 8);
  }

  /** True when the cell containing (x, z), or one next to it, belongs to the main floor region. */
  _nearMain(x, z) {
    const cols = this._cols;
    const c = this._cellAt(x, z);
    const free = this._free;
    if (free[c]) return true;
    const ci = c % cols;
    const cj = (c / cols) | 0;
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        const i = ci + di;
        const j = cj + dj;
        if (i < 0 || j < 0 || i >= cols || j >= this._rows) continue;
        if (free[j * cols + i] && this._lineClear(x, z, this._cx(i), this._cz(j))) return true;
      }
    }
    return false;
  }

  _nearestFreeCell(x, z) {
    const cols = this._cols;
    const rows = this._rows;
    const c0 = this._cellAt(x, z);
    if (this._free[c0]) return c0;
    const ci = c0 % cols;
    const cj = (c0 / cols) | 0;
    let best = -1;
    let bestD = Infinity;
    const maxR = Math.max(cols, rows);
    for (let r = 1; r <= maxR; r++) {
      for (let j = cj - r; j <= cj + r; j++) {
        if (j < 0 || j >= rows) continue;
        const edgeRow = j === cj - r || j === cj + r;
        for (let i = ci - r; i <= ci + r; i += edgeRow ? 1 : 2 * r) {
          if (i < 0 || i >= cols) continue;
          const c = j * cols + i;
          if (!this._free[c]) continue;
          const d = (this._cx(i) - x) ** 2 + (this._cz(j) - z) ** 2;
          if (d < bestD) (bestD = d), (best = c);
        }
      }
      if (best >= 0 && r * CELL > Math.sqrt(bestD)) break;
    }
    return best >= 0 ? best : c0;
  }

  /** True when the straight floor segment from (ax, az) to (bx, bz) keeps clear of every blocking solid. */
  lineClear(ax, az, bx, bz) {
    return this._lineClear(ax, az, bx, bz);
  }

  /** True when the straight floor segment keeps NAV_RADIUS clear of every blocking solid. */
  _lineClear(ax, az, bx, bz) {
    const r = NAV_RADIUS - 0.004;
    const dx = bx - ax;
    const dz = bz - az;
    const b = this._blockers;
    for (let i = 0; i < b.length; i++) {
      const s = b[i];
      const x0 = s.minX - r;
      const x1 = s.maxX + r;
      const z0 = s.minZ - r;
      const z1 = s.maxZ + r;
      let t0 = 0;
      let t1 = 1;
      if (Math.abs(dx) < 1e-9) {
        if (ax <= x0 || ax >= x1) continue;
      } else {
        let ta = (x0 - ax) / dx;
        let tb = (x1 - ax) / dx;
        if (ta > tb) [ta, tb] = [tb, ta];
        if (ta > t0) t0 = ta;
        if (tb < t1) t1 = tb;
        if (t0 >= t1) continue;
      }
      if (Math.abs(dz) < 1e-9) {
        if (az <= z0 || az >= z1) continue;
      } else {
        let ta = (z0 - az) / dz;
        let tb = (z1 - az) / dz;
        if (ta > tb) [ta, tb] = [tb, ta];
        if (ta > t0) t0 = ta;
        if (tb < t1) t1 = tb;
        if (t0 >= t1) continue;
      }
      return false;
    }
    return true;
  }

  /**
   * Floor path round blocking solids: grid A* then line-of-sight smoothing.
   * Excludes the start, ends at the (clamped) goal. null when unreachable.
   * @returns {Array<{ x: number, z: number }> | null}
   */
  findPath(from, to) {
    if (!Number.isFinite(from.x) || !Number.isFinite(from.z) || !Number.isFinite(to.x) || !Number.isFinite(to.z)) return null;
    const goal = this.clampToWalkable(to.x, to.z, null);
    const startOk = this._floorClear(from.x, from.z, NAV_RADIUS);
    if (startOk && this._lineClear(from.x, from.z, goal.x, goal.z)) return [goal];
    const cols = this._cols;
    const sCell = this._nearestFreeCell(from.x, from.z);
    const eCell = this._nearestFreeCell(goal.x, goal.z);
    if (!this._free[sCell] || !this._free[eCell]) return null;
    if (!this._astar(sCell, eCell)) return null;
    // cells from the end back to the start
    const pts = [goal];
    for (let c = eCell; c !== -1; c = this._parent[c]) pts.push({ x: this._cx(c % cols), z: this._cz((c / cols) | 0) });
    pts.push({ x: from.x, z: from.z });
    pts.reverse();
    // string pulling: from each kept point jump to the farthest one still in line of sight
    const out = [];
    let i = 0;
    const last = pts.length - 1;
    while (i < last) {
      let j = last;
      for (; j > i + 1; j--) if (this._lineClear(pts[i].x, pts[i].z, pts[j].x, pts[j].z)) break;
      out.push(pts[j]);
      i = j;
    }
    return out;
  }

  _astar(s, e) {
    const cols = this._cols;
    const rows = this._rows;
    const free = this._free;
    const g = this._g;
    const parent = this._parent;
    const seen = this._seen;
    const closed = this._closed;
    const hc = this._heapCell;
    const hk = this._heapKey;
    const stamp = ++this._stamp;
    const ei = e % cols;
    const ej = (e / cols) | 0;
    let size = 0;
    const push = (cell, key) => {
      let i = size++;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (hk[p] <= key) break;
        hc[i] = hc[p];
        hk[i] = hk[p];
        i = p;
      }
      hc[i] = cell;
      hk[i] = key;
    };
    const pop = () => {
      const topCell = hc[0];
      const cell = hc[--size];
      const key = hk[size];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= size) break;
        if (c + 1 < size && hk[c + 1] < hk[c]) c++;
        if (hk[c] >= key) break;
        hc[i] = hc[c];
        hk[i] = hk[c];
        i = c;
      }
      hc[i] = cell;
      hk[i] = key;
      return topCell;
    };
    g[s] = 0;
    parent[s] = -1;
    seen[s] = stamp;
    push(s, 0);
    while (size > 0) {
      const u = pop();
      if (closed[u] === stamp) continue;
      closed[u] = stamp;
      if (u === e) return true;
      const ui = u % cols;
      const uj = (u / cols) | 0;
      for (let dj = -1; dj <= 1; dj++) {
        const vj = uj + dj;
        if (vj < 0 || vj >= rows) continue;
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const vi = ui + di;
          if (vi < 0 || vi >= cols) continue;
          const v = vj * cols + vi;
          if (!free[v] || closed[v] === stamp) continue;
          if (di && dj && (!free[uj * cols + vi] || !free[vj * cols + ui])) continue; // no corner cutting
          const ng = g[u] + (di && dj ? SQRT2 : 1);
          if (seen[v] === stamp && ng >= g[v]) continue;
          g[v] = ng;
          seen[v] = stamp;
          parent[v] = u;
          const ax = Math.abs(vi - ei);
          const az = Math.abs(vj - ej);
          push(v, ng + (ax > az ? ax + (SQRT2 - 1) * az : az + (SQRT2 - 1) * ax));
        }
      }
    }
    return false;
  }

  // ------------------------------------------------------------------------------------------- jump links

  _surfaceSamples(s) {
    const mx = Math.min(0.1, (s.maxX - s.minX) / 2);
    const mz = Math.min(0.1, (s.maxZ - s.minZ) / 2);
    const x0 = s.minX + mx;
    const x1 = s.maxX - mx;
    const z0 = s.minZ + mz;
    const z1 = s.maxZ - mz;
    const nx = x1 - x0 < 1e-6 ? 0 : Math.max(1, Math.ceil((x1 - x0) / 0.3));
    const nz = z1 - z0 < 1e-6 ? 0 : Math.max(1, Math.ceil((z1 - z0) / 0.3));
    const out = [];
    for (let i = 0; i <= nx; i++) {
      for (let j = 0; j <= nz; j++) {
        if (i !== 0 && i !== nx && j !== 0 && j !== nz) continue;
        out.push({ x: nx ? x0 + ((x1 - x0) * i) / nx : x0, z: nz ? z0 + ((z1 - z0) * j) / nz : z0, i, j, nx, nz });
      }
    }
    out.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, i: -1, j: -1, nx, nz });
    return out;
  }

  /** True when the arc from a to b stays clear of every solid that is not part of furniture fa / fb. */
  _arcClear(a, b, fa, fb, minApex) {
    const plan = planJump(a, b, minApex, 0, this._plan || (this._plan = {}));
    const solids = this.solids;
    const e = 0.06;
    for (let k = 1; k <= 9; k++) {
      const u = k / 10;
      const t = u * plan.T;
      const x = a.x + (b.x - a.x) * u;
      const z = a.z + (b.z - a.z) * u;
      const y = a.y + plan.vy0 * t - 0.5 * plan.g * t * t + 0.1;
      if (y > this.room.height - 0.15) return false;
      for (let i = 0; i < solids.length; i++) {
        const s = solids[i];
        if (s.furniture === fa || s.furniture === fb) continue;
        if (x > s.minX - e && x < s.maxX + e && z > s.minZ - e && z < s.maxZ + e && y > s.minY - 0.25 && y < s.maxY) return false;
      }
    }
    return true;
  }

  _buildJumpLinks() {
    const L = JUMP_LIMITS;
    const links = this.jumpLinks;
    const cost = (h, dy) => 0.5 + h + Math.max(0, dy) * 1.2 + Math.max(0, -dy) * 0.4;
    const surfaces = this.surfaces.filter((s) => !s.stepOn);
    const samples = new Map(surfaces.map((s) => [s.id, this._surfaceSamples(s)]));
    const link = (from, to, minApex) => {
      const dy = to.y - from.y;
      const l = { from, to, cost: cost(Math.hypot(to.x - from.x, to.z - from.z), dy) };
      if (minApex !== undefined) l.minApex = minApex;
      links.push(l);
    };

    // floor <-> surface: from each side of the surface, march outward to the first clear bit of floor
    const sides = [
      ['+x', 1, 0],
      ['-x', -1, 0],
      ['+z', 0, 1],
      ['-z', 0, -1],
    ];
    for (const s of surfaces) {
      const minApex = s.rim !== undefined ? s.rim + 0.14 : undefined;
      for (const [name, dx, dz] of sides) {
        if (s.entry && s.entry !== name) continue;
        let lastKept = null;
        for (const p of samples.get(s.id)) {
          const onEdge = dx > 0 ? p.i === p.nx : dx < 0 ? p.i === 0 : dz > 0 ? p.j === p.nz : p.j === 0;
          if (!onEdge) continue;
          if (lastKept && Math.hypot(p.x - lastKept.x, p.z - lastKept.z) < 0.55) continue;
          const ex = dx > 0 ? s.maxX : dx < 0 ? s.minX : p.x;
          const ez = dz > 0 ? s.maxZ : dz < 0 ? s.minZ : p.z;
          for (let d = 0.12; d <= 0.95; d += 0.05) {
            const qx = ex + dx * d;
            const qz = ez + dz * d;
            if (!this._floorClear(qx, qz, NAV_RADIUS) || !this._free[this._cellAt(qx, qz)]) continue;
            const h = Math.hypot(qx - p.x, qz - p.z);
            if (h > L.maxGap) break;
            const fy = this.floorHeight(qx, qz);
            const floorEnd = { x: qx, y: fy, z: qz, surface: null };
            const topEnd = { x: p.x, y: s.y, z: p.z, surface: s.id };
            const up = s.y - fy;
            let any = false;
            if (up <= L.maxUp && this._arcClear(floorEnd, topEnd, null, s.furniture, minApex)) {
              link(floorEnd, topEnd, minApex);
              any = true;
            }
            if (up <= L.maxDrop && this._arcClear(topEnd, floorEnd, s.furniture, null, minApex)) {
              link({ ...topEnd }, { ...floorEnd }, minApex);
              any = true;
            }
            if (any) lastKept = p;
            break;
          }
        }
      }
    }

    // surface <-> surface: the cheapest clear hop for each ordered pair within reach
    const inRect = (p, s, e) => p.x > s.minX - e && p.x < s.maxX + e && p.z > s.minZ - e && p.z < s.maxZ + e;
    for (const A of surfaces) {
      for (const B of surfaces) {
        if (A === B || A.enclosed || B.enclosed) continue;
        const dy = B.y - A.y;
        if (dy > L.maxUp || -dy > L.maxDrop) continue;
        const gx = Math.max(0, A.minX - B.maxX, B.minX - A.maxX);
        const gz = Math.max(0, A.minZ - B.maxZ, B.minZ - A.maxZ);
        if (Math.hypot(gx, gz) > L.maxGap) continue;
        let best = null;
        let bestCost = Infinity;
        for (const a of samples.get(A.id)) {
          if (dy > 0.05 && inRect(a, B, 0.08)) continue; // would come up through B
          for (const b of samples.get(B.id)) {
            if (dy < -0.05 && inRect(b, A, 0.08)) continue; // would drop through A
            const h = Math.hypot(b.x - a.x, b.z - a.z);
            if (h < L.minGap || h > L.maxGap) continue;
            const c = cost(h, dy);
            if (c >= bestCost) continue;
            const from = { x: a.x, y: A.y, z: a.z, surface: A.id };
            const to = { x: b.x, y: B.y, z: b.z, surface: B.id };
            if (!this._arcClear(from, to, A.furniture, B.furniture, undefined)) continue;
            best = { from, to };
            bestCost = c;
          }
        }
        if (best) link(best.from, best.to, undefined);
      }
    }
  }

  // ------------------------------------------------------------------------------------------- routes

  _buildRouteNodes() {
    const links = this.jumpLinks;
    const n = links.length * 2;
    /** node 2i = links[i].from, node 2i+1 = links[i].to */
    this._nodeSurface = new Array(n);
    this._bySurface = new Map();
    for (let i = 0; i < n; i++) {
      const end = i & 1 ? links[i >> 1].to : links[i >> 1].from;
      this._nodeSurface[i] = end.surface;
      let list = this._bySurface.get(end.surface);
      if (!list) this._bySurface.set(end.surface, (list = []));
      list.push(i);
    }
    this._dist = new Float64Array(n + 2);
    this._prev = new Int32Array(n + 2);
    this._done = new Uint8Array(n + 2);
  }

  _walkSteps(surfaceId, from, to, out) {
    if (surfaceId === null) {
      const path = this.findPath(from, to);
      if (!path) return false;
      for (const p of path) {
        if (out.length === 0 && Math.hypot(p.x - from.x, p.z - from.z) < 0.02 && path.length === 1) continue;
        out.push({ type: 'walk', surface: null, to: p });
      }
      return true;
    }
    if (Math.hypot(to.x - from.x, to.z - from.z) >= 0.02) out.push({ type: 'walk', surface: surfaceId, to: { x: to.x, z: to.z } });
    return true;
  }

  /**
   * Shortest sensible route chaining walking (floor paths; straight lines within a surface) and jump links.
   * Surface ids are null for the floor. Step-on surfaces count as floor.
   * @returns {RouteStep[] | null} null when there is none
   */
  routeTo(fromSurfaceId, fromPos, toSurfaceId, toPos) {
    const fs = this.navSurfaceId(fromSurfaceId);
    const ts = this.navSurfaceId(toSurfaceId);
    if (!Number.isFinite(fromPos.x) || !Number.isFinite(fromPos.z) || !Number.isFinite(toPos.x) || !Number.isFinite(toPos.z)) return null;
    const goal = this.clampToWalkable(toPos.x, toPos.z, ts ?? (this.surfaceById(toSurfaceId) ? toSurfaceId : null));
    const steps = [];
    if (fs === ts) return this._walkSteps(fs, fromPos, goal, steps) ? steps : null;

    const links = this.jumpLinks;
    const n = links.length * 2;
    const S = n;
    const G = n + 1;
    const dist = this._dist;
    const prev = this._prev;
    const done = this._done;
    dist.fill(Infinity);
    done.fill(0);
    prev.fill(-1);
    dist[S] = 0;
    const px = (i) => (i === S ? fromPos.x : i === G ? goal.x : i & 1 ? links[i >> 1].to.x : links[i >> 1].from.x);
    const pz = (i) => (i === S ? fromPos.z : i === G ? goal.z : i & 1 ? links[i >> 1].to.z : links[i >> 1].from.z);
    const surfOf = (i) => (i === S ? fs : i === G ? ts : this._nodeSurface[i]);
    for (;;) {
      let u = -1;
      let best = Infinity;
      for (let i = 0; i < n + 2; i++) if (!done[i] && dist[i] < best) (best = dist[i]), (u = i);
      if (u < 0) return null;
      if (u === G) break;
      done[u] = 1;
      const su = surfOf(u);
      const ux = px(u);
      const uz = pz(u);
      const k = su === null ? 1.25 : 1;
      const same = this._bySurface.get(su);
      if (same) {
        for (let q = 0; q < same.length; q++) {
          const v = same[q];
          if (done[v] || (v & 1) === 1) continue; // only take-off points are worth walking to
          const d = best + Math.hypot(px(v) - ux, pz(v) - uz) * k;
          if (d < dist[v]) (dist[v] = d), (prev[v] = u);
        }
      }
      if (su === ts) {
        const d = best + Math.hypot(goal.x - ux, goal.z - uz) * k;
        if (d < dist[G]) (dist[G] = d), (prev[G] = u);
      }
      if (u < n && (u & 1) === 0) {
        const v = u + 1;
        const d = best + links[u >> 1].cost;
        if (!done[v] && d < dist[v]) (dist[v] = d), (prev[v] = u);
      }
    }
    const chain = [];
    for (let i = G; i !== -1; i = prev[i]) chain.push(i);
    chain.reverse();
    for (let c = 0; c + 1 < chain.length; c++) {
      const u = chain[c];
      const v = chain[c + 1];
      if (u < n && (u & 1) === 0 && v === u + 1) {
        const l = links[u >> 1];
        const step = { type: 'jump', from: { x: l.from.x, y: l.from.y, z: l.from.z }, to: { x: l.to.x, y: l.to.y, z: l.to.z }, toSurface: l.to.surface };
        if (l.minApex !== undefined) step.minApex = l.minApex;
        steps.push(step);
      } else {
        const from = { x: px(u), z: pz(u) };
        const to = { x: px(v), z: pz(v) };
        if (!this._walkSteps(surfOf(u), from, to, steps)) return null;
      }
    }
    return steps;
  }

  // ------------------------------------------------------------------------------------------- raycast

  /**
   * True when a piece of furniture stands between two points (the camera and what it looks at, say).
   * The last `margin` metres before `to` do not count: the thing looked at may be sitting on or against one.
   */
  blocksSight(from, to, margin = 0.25) {
    _sight.x = to.x - from.x;
    _sight.y = to.y - from.y;
    _sight.z = to.z - from.z;
    const len = Math.hypot(_sight.x, _sight.y, _sight.z);
    if (!(len > margin)) return false;
    const hit = this.raycast(from, _sight, len - margin);
    return !!hit && hit.kind === 'solid' && hit.dist < len - margin;
  }

  /**
   * Casts a ray against the floor, the four walls, the ceiling and every solid. `dir` need not be normalised.
   * The origin may be outside the room (a camera looking in): the room is hit from the inside, on the far side.
   * `surface` is set when the hit is on the top face of a solid that carries a surface.
   * @returns {{ point: {x:number,y:number,z:number}, normal: {x:number,y:number,z:number}, dist: number,
   *            kind: 'floor'|'wall'|'ceiling'|'solid', solid?: Solid, surface?: Surface } | null}
   */
  raycast(origin, dir, maxDist = 50) {
    const len = Math.hypot(dir.x, dir.y, dir.z);
    if (!(len > 1e-9) || !Number.isFinite(len)) return null;
    const dx = dir.x / len;
    const dy = dir.y / len;
    const dz = dir.z / len;
    const hw = this.room.width / 2;
    const hd = this.room.depth / 2;
    let bestT = Infinity;
    let kind = null;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    let hitSolid = null;

    // the room: where the ray leaves the box
    {
      let tIn = -Infinity;
      let tOut = Infinity;
      let axis = -1;
      const o = [origin.x, origin.y, origin.z];
      const d = [dx, dy, dz];
      const lo = [-hw, 0, -hd];
      const hi = [hw, this.room.height, hd];
      let miss = false;
      for (let a = 0; a < 3; a++) {
        if (Math.abs(d[a]) < 1e-12) {
          if (o[a] < lo[a] || o[a] > hi[a]) miss = true;
          continue;
        }
        let t0 = (lo[a] - o[a]) / d[a];
        let t1 = (hi[a] - o[a]) / d[a];
        if (t0 > t1) [t0, t1] = [t1, t0];
        if (t0 > tIn) tIn = t0;
        if (t1 < tOut) (tOut = t1), (axis = a);
      }
      if (!miss && tOut > 0 && tIn <= tOut && axis >= 0) {
        bestT = tOut;
        const s = d[axis] > 0 ? -1 : 1; // normal points back into the room
        nx = axis === 0 ? s : 0;
        ny = axis === 1 ? s : 0;
        nz = axis === 2 ? s : 0;
        kind = axis === 1 ? (d[1] < 0 ? 'floor' : 'ceiling') : 'wall';
      }
    }

    for (let i = 0; i < this.solids.length; i++) {
      const s = this.solids[i];
      let t0 = -Infinity;
      let t1 = Infinity;
      let axis = -1;
      let miss = false;
      // x
      if (Math.abs(dx) < 1e-12) {
        if (origin.x < s.minX || origin.x > s.maxX) miss = true;
      } else {
        let a = (s.minX - origin.x) / dx;
        let b = (s.maxX - origin.x) / dx;
        if (a > b) [a, b] = [b, a];
        if (a > t0) (t0 = a), (axis = 0);
        if (b < t1) t1 = b;
      }
      if (miss) continue;
      if (Math.abs(dy) < 1e-12) {
        if (origin.y < s.minY || origin.y > s.maxY) continue;
      } else {
        let a = (s.minY - origin.y) / dy;
        let b = (s.maxY - origin.y) / dy;
        if (a > b) [a, b] = [b, a];
        if (a > t0) (t0 = a), (axis = 1);
        if (b < t1) t1 = b;
      }
      if (Math.abs(dz) < 1e-12) {
        if (origin.z < s.minZ || origin.z > s.maxZ) continue;
      } else {
        let a = (s.minZ - origin.z) / dz;
        let b = (s.maxZ - origin.z) / dz;
        if (a > b) [a, b] = [b, a];
        if (a > t0) (t0 = a), (axis = 2);
        if (b < t1) t1 = b;
      }
      if (t0 > t1 || t0 < 0 || t0 >= bestT || axis < 0) continue;
      bestT = t0;
      kind = 'solid';
      hitSolid = s;
      const dd = axis === 0 ? dx : axis === 1 ? dy : dz;
      const sg = dd > 0 ? -1 : 1;
      nx = axis === 0 ? sg : 0;
      ny = axis === 1 ? sg : 0;
      nz = axis === 2 ? sg : 0;
    }

    if (kind === null || bestT > maxDist) return null;
    const point = { x: origin.x + dx * bestT, y: origin.y + dy * bestT, z: origin.z + dz * bestT };
    const hit = { point, normal: { x: nx, y: ny, z: nz }, dist: bestT, kind };
    if (kind === 'solid') {
      hit.solid = hitSolid;
      if (ny > 0.5) {
        for (const sf of this.surfaces) {
          if (sf.furniture === hitSolid.furniture && Math.abs(sf.y - hitSolid.maxY) < 0.02 && point.x >= sf.minX - 0.01 && point.x <= sf.maxX + 0.01 && point.z >= sf.minZ - 0.01 && point.z <= sf.maxZ + 0.01) {
            hit.surface = sf;
            break;
          }
        }
      }
    }
    return hit;
  }

  // ------------------------------------------------------------------------------------------- light

  /**
   * Where light from the window falls on the floor.
   * @param {'day'|'evening'} mode
   * @returns {{ x: number, z: number, radius: number, strength: number } | null}
   */
  sunPatch(mode) {
    if (mode !== 'day') return null;
    const w = this.layout.window;
    if (!w) return null;
    return { x: Math.round((w.x + 0.25) * 1000) / 1000, z: Math.round((-this.room.depth / 2 + 1.35) * 1000) / 1000, radius: 0.7, strength: 1 };
  }
}
