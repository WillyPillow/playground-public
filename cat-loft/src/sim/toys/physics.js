// Small-object physics: a sphere against the room (floor, walls, ceiling) and every solid box, plus the
// verlet string of the feather wand. Pure functions over plain objects; no three.js, no DOM, no allocation.

export const GRAVITY = 9.8;
/** Fixed physics sub-step in seconds. */
export const FIXED_DT = 1 / 120;
/** Nothing is ever allowed to move faster than this (m/s). */
export const MAX_SPEED = 16;
/** Normal impacts slower than this do not bounce at all (lets things settle). */
export const SETTLE_SPEED = 0.35;

/**
 * Per-kind material. restitution: bounciness; roll: deceleration in m/s^2 while touching the ground;
 * grip: share of tangential speed lost on a real impact; drag: air drag per second; mass in kg (toy against toy).
 */
export const TOY_PARAMS = Object.freeze({
  ball: Object.freeze({ radius: 0.04, restitution: 0.72, roll: 0.55, grip: 0.06, drag: 0.03, mass: 0.04 }),
  yarn: Object.freeze({ radius: 0.055, restitution: 0.25, roll: 2.6, grip: 0.35, drag: 0.1, mass: 0.07 }),
  mouse: Object.freeze({ radius: 0.045, restitution: 0.3, roll: 4.5, grip: 0.3, drag: 0.1, mass: 0.04 }),
  treat: Object.freeze({ radius: 0.02, restitution: 0.2, roll: 6, grip: 0.5, drag: 0.1, mass: 0.004 }),
  prop: Object.freeze({ radius: 0.045, restitution: 0.3, roll: 4.0, grip: 0.4, drag: 0.05, mass: 0.35 }),
});

/** @returns {{ speed: number, on: string|null, grounded: boolean, solid: object|null }} a reusable contact record */
export function makeContact() {
  return { speed: 0, on: null, grounded: false, solid: null };
}

function bounce(b, nx, ny, nz, e, grip, c, on, solid) {
  const v = b.vel;
  const vn = v.x * nx + v.y * ny + v.z * nz;
  if (ny > 0.7) {
    c.grounded = true;
    if (!c.solid) c.solid = solid;
  }
  if (vn >= 0) return;
  const impact = -vn;
  const real = impact >= SETTLE_SPEED;
  const k = real ? 1 + e : 1;
  v.x -= k * vn * nx;
  v.y -= k * vn * ny;
  v.z -= k * vn * nz;
  if (real) {
    // lose some tangential speed on a real impact
    const vn2 = v.x * nx + v.y * ny + v.z * nz;
    const f = 1 - grip;
    v.x = (v.x - vn2 * nx) * f + vn2 * nx;
    v.y = (v.y - vn2 * ny) * f + vn2 * ny;
    v.z = (v.z - vn2 * nz) * f + vn2 * nz;
  }
  if (impact > c.speed) {
    c.speed = impact;
    c.on = on;
    if (solid) c.solid = solid;
  }
}

/** Pushes the sphere out of the room planes and every solid, reflecting its velocity. */
function collide(world, b, p, c) {
  const r = b.radius;
  const pos = b.pos;
  const hw = world.room.width / 2;
  const hd = world.room.depth / 2;
  const e = p.restitution;
  if (pos.y < r) {
    pos.y = r;
    bounce(b, 0, 1, 0, e, p.grip, c, 'floor', null);
  } else if (pos.y > world.room.height - r) {
    pos.y = world.room.height - r;
    bounce(b, 0, -1, 0, e, p.grip, c, 'wall', null);
  }
  if (pos.x < -hw + r) {
    pos.x = -hw + r;
    bounce(b, 1, 0, 0, e, p.grip, c, 'wall', null);
  } else if (pos.x > hw - r) {
    pos.x = hw - r;
    bounce(b, -1, 0, 0, e, p.grip, c, 'wall', null);
  }
  if (pos.z < -hd + r) {
    pos.z = -hd + r;
    bounce(b, 0, 0, 1, e, p.grip, c, 'wall', null);
  } else if (pos.z > hd - r) {
    pos.z = hd - r;
    bounce(b, 0, 0, -1, e, p.grip, c, 'wall', null);
  }
  const solids = world.solids;
  for (let i = 0; i < solids.length; i++) {
    const s = solids[i];
    if (pos.x <= s.minX - r || pos.x >= s.maxX + r || pos.y <= s.minY - r || pos.y >= s.maxY + r || pos.z <= s.minZ - r || pos.z >= s.maxZ + r) continue;
    const cx = pos.x < s.minX ? s.minX : pos.x > s.maxX ? s.maxX : pos.x;
    const cy = pos.y < s.minY ? s.minY : pos.y > s.maxY ? s.maxY : pos.y;
    const cz = pos.z < s.minZ ? s.minZ : pos.z > s.maxZ ? s.maxZ : pos.z;
    let dx = pos.x - cx;
    let dy = pos.y - cy;
    let dz = pos.z - cz;
    const d2 = dx * dx + dy * dy + dz * dz;
    const se = s.soft ? e * 0.25 : e;
    const on = s.soft ? 'soft' : 'furniture';
    if (d2 > 1e-12) {
      if (d2 >= r * r) continue;
      const d = Math.sqrt(d2);
      dx /= d;
      dy /= d;
      dz /= d;
      pos.x = cx + dx * r;
      pos.y = cy + dy * r;
      pos.z = cz + dz * r;
      bounce(b, dx, dy, dz, se, p.grip, c, on, s);
    } else {
      // centre inside the box: leave through the nearest face (never downward through the floor)
      const px0 = pos.x - s.minX;
      const px1 = s.maxX - pos.x;
      const py1 = s.maxY - pos.y;
      const py0 = s.minY > r * 2 ? pos.y - s.minY : Infinity;
      const pz0 = pos.z - s.minZ;
      const pz1 = s.maxZ - pos.z;
      const m = Math.min(px0, px1, py0, py1, pz0, pz1);
      if (m === py1) {
        pos.y = s.maxY + r;
        bounce(b, 0, 1, 0, se, p.grip, c, on, s);
      } else if (m === px0) {
        pos.x = s.minX - r;
        bounce(b, -1, 0, 0, se, p.grip, c, on, s);
      } else if (m === px1) {
        pos.x = s.maxX + r;
        bounce(b, 1, 0, 0, se, p.grip, c, on, s);
      } else if (m === pz0) {
        pos.z = s.minZ - r;
        bounce(b, 0, 0, -1, se, p.grip, c, on, s);
      } else if (m === pz1) {
        pos.z = s.maxZ + r;
        bounce(b, 0, 0, 1, se, p.grip, c, on, s);
      } else {
        pos.y = s.minY - r;
        bounce(b, 0, -1, 0, se, p.grip, c, on, s);
      }
    }
  }
  // the room always wins
  if (pos.y < r) pos.y = r;
  if (pos.x < -hw + r) pos.x = -hw + r;
  else if (pos.x > hw - r) pos.x = hw - r;
  if (pos.z < -hd + r) pos.z = -hd + r;
  else if (pos.z > hd - r) pos.z = hd - r;
}

/**
 * Advances one sphere by h seconds: gravity, drag, movement in micro-steps short enough never to tunnel,
 * collision with the room and every solid, rolling friction while grounded.
 * @param {import('../world/world.js').World} world
 * @param {{ pos: {x:number,y:number,z:number}, vel: {x:number,y:number,z:number}, radius: number }} b
 * @param {{ restitution: number, roll: number, grip: number, drag: number }} p
 * @param {number} h
 * @param {ReturnType<typeof makeContact>} c   filled in: hardest impact this step, and whether it touched ground
 */
export function stepSphere(world, b, p, h, c) {
  c.speed = 0;
  c.on = null;
  c.grounded = false;
  c.solid = null;
  const v = b.vel;
  if (!Number.isFinite(v.x + v.y + v.z)) v.x = v.y = v.z = 0;
  v.y -= GRAVITY * h;
  const drag = 1 - p.drag * h;
  v.x *= drag;
  v.y *= drag;
  v.z *= drag;
  let speed = Math.hypot(v.x, v.y, v.z);
  if (speed > MAX_SPEED) {
    const k = MAX_SPEED / speed;
    v.x *= k;
    v.y *= k;
    v.z *= k;
    speed = MAX_SPEED;
  }
  const n = Math.max(1, Math.ceil((speed * h) / (b.radius * 0.6)));
  const hh = h / n;
  for (let i = 0; i < n; i++) {
    b.pos.x += v.x * hh;
    b.pos.y += v.y * hh;
    b.pos.z += v.z * hh;
    collide(world, b, p, c);
  }
  if (c.grounded) {
    const hs = Math.hypot(v.x, v.z);
    if (hs > 1e-6) {
      const k = Math.max(0, hs - p.roll * h) / hs;
      v.x *= k;
      v.z *= k;
    }
  }
}

/** A resting toy touched more gently than this (m/s) stays put; harder, it wakes up and takes its share. */
export const WAKE_SPEED = 0.2;

/** @returns {{ speed: number, touch: boolean, nx: number, ny: number, nz: number, wokeA: boolean, wokeB: boolean }} */
export function makePairContact() {
  return { speed: 0, touch: false, nx: 0, ny: 1, nz: 0, wokeA: false, wokeB: false };
}

/**
 * Sphere against sphere for two loose toys over one step, from where they were at the start of the step
 * (_x0, _y0, _z0 on each) to where they are now. The relative motion is swept, so toys thrown at each other
 * cannot pass through between two positions. A resting toy (fixed) does not move unless the hit is harder
 * than WAKE_SPEED, which wakes it (out.wokeA / wokeB, resting cleared). A toy lying on the ground is not
 * pushed down into it by one on top: the one on top takes the whole correction. Mass comes from the params.
 * @returns {number} the impact speed (0 when they do not touch or are already separating); out.touch tells
 *   whether they touch at all, and out.n* the contact normal from a to b
 */
export function collideSpheres(a, pa, aFixed, b, pb, bFixed, out) {
  out.touch = false;
  out.speed = 0;
  out.wokeA = false;
  out.wokeB = false;
  const R = a.radius + b.radius;
  let dx = b.pos.x - a.pos.x;
  let dy = b.pos.y - a.pos.y;
  let dz = b.pos.z - a.pos.z;
  let d2 = dx * dx + dy * dy + dz * dz;
  // swept: apart at the start of the step, did they meet during it? (also catches a pair whose centres crossed)
  // a fixed (resting) toy has not moved this step: it starts where it is
  const ax0 = aFixed ? a.pos.x : a._x0;
  const ay0 = aFixed ? a.pos.y : a._y0;
  const az0 = aFixed ? a.pos.z : a._z0;
  const sx = (bFixed ? b.pos.x : b._x0) - ax0;
  const sy = (bFixed ? b.pos.y : b._y0) - ay0;
  const sz = (bFixed ? b.pos.z : b._z0) - az0;
  const cc = sx * sx + sy * sy + sz * sz - R * R;
  if (cc > 0) {
    const ex = dx - sx;
    const ey = dy - sy;
    const ez = dz - sz;
    const ee = ex * ex + ey * ey + ez * ez;
    const se = sx * ex + sy * ey + sz * ez;
    if (ee < 1e-12 || se >= 0) {
      if (d2 >= R * R) return 0;
    } else {
      const disc = se * se - ee * cc;
      if (disc <= 0) return 0;
      const t = (-se - Math.sqrt(disc)) / ee;
      if (t > 1) return 0;
      // back both up to the moment they met
      if (!aFixed) {
        a.pos.x = a._x0 + (a.pos.x - a._x0) * t;
        a.pos.y = a._y0 + (a.pos.y - a._y0) * t;
        a.pos.z = a._z0 + (a.pos.z - a._z0) * t;
      }
      if (!bFixed) {
        b.pos.x = b._x0 + (b.pos.x - b._x0) * t;
        b.pos.y = b._y0 + (b.pos.y - b._y0) * t;
        b.pos.z = b._z0 + (b.pos.z - b._z0) * t;
      }
      dx = b.pos.x - a.pos.x;
      dy = b.pos.y - a.pos.y;
      dz = b.pos.z - a.pos.z;
      d2 = dx * dx + dy * dy + dz * dz;
    }
  } else if (d2 >= R * R) return 0;
  const d = Math.sqrt(d2);
  let nx = 0;
  let ny = 1;
  let nz = 0;
  if (d > 1e-9) {
    nx = dx / d;
    ny = dy / d;
    nz = dz / d;
  }
  if (nx * nx + nz * nz < 0.04) {
    // one nearly on top of the other (treats dropped on one spot): lean the contact a little towards the middle
    // of the room, so the upper one rolls off instead of balancing in a tower
    const up = ny >= 0 ? b : a;
    let hx = -up.pos.x;
    let hz = -up.pos.z;
    const hl = Math.hypot(hx, hz);
    if (hl > 1e-6) {
      hx /= hl;
      hz /= hl;
    } else {
      hx = 1;
      hz = 0;
    }
    const s = ny >= 0 ? 1 : -1;
    nx = s * hx * 0.2;
    nz = s * hz * 0.2;
    ny = s * 0.9798;
  }
  out.touch = true;
  out.nx = nx;
  out.ny = ny;
  out.nz = nz;
  const rvx = b.vel.x - a.vel.x;
  const rvy = b.vel.y - a.vel.y;
  const rvz = b.vel.z - a.vel.z;
  const vn = rvx * nx + rvy * ny + rvz * nz;
  // a hard enough knock wakes a resting toy
  if (vn < -WAKE_SPEED) {
    if (aFixed) {
      aFixed = false;
      a.resting = false;
      out.wokeA = true;
    }
    if (bFixed) {
      bFixed = false;
      b.resting = false;
      out.wokeB = true;
    }
  }
  // inverse masses; a toy on the ground does not get pressed into it from above
  const ima = aFixed || (a._grounded && ny > 0.5) ? 0 : 1 / pa.mass;
  const imb = bFixed || (b._grounded && ny < -0.5) ? 0 : 1 / pb.mass;
  const im = ima + imb;
  if (im <= 0) return 0;
  const pen = R - d;
  if (pen > 0) {
    const k = pen / im;
    a.pos.x -= nx * k * ima;
    a.pos.y -= ny * k * ima;
    a.pos.z -= nz * k * ima;
    b.pos.x += nx * k * imb;
    b.pos.y += ny * k * imb;
    b.pos.z += nz * k * imb;
  }
  if (vn >= 0) return 0;
  const impact = -vn;
  const e = impact >= SETTLE_SPEED ? Math.sqrt(pa.restitution * pb.restitution) : 0;
  const j = ((1 + e) * impact) / im;
  a.vel.x -= nx * j * ima;
  a.vel.y -= ny * j * ima;
  a.vel.z -= nz * j * ima;
  b.vel.x += nx * j * imb;
  b.vel.y += ny * j * imb;
  b.vel.z += nz * j * imb;
  // friction along the contact
  const tx = rvx - vn * nx;
  const ty = rvy - vn * ny;
  const tz = rvz - vn * nz;
  const tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
  if (tl > 1e-6) {
    const jt = Math.min(tl / im, (pa.grip + pb.grip) * 0.5 * j) / tl;
    a.vel.x += tx * jt * ima;
    a.vel.y += ty * jt * ima;
    a.vel.z += tz * jt * ima;
    b.vel.x -= tx * jt * imb;
    b.vel.y -= ty * jt * imb;
    b.vel.z -= tz * jt * imb;
  }
  out.speed = impact;
  return impact;
}

/** Advances a unit quaternion q for a sphere of radius r rolling with horizontal velocity (vx, vz) for h seconds. */
export function rollQuat(q, vx, vz, r, h) {
  const s = Math.hypot(vx, vz);
  if (s < 1e-5) return;
  const half = (s * h) / r / 2;
  // axis = up x v
  const ax = vz / s;
  const az = -vx / s;
  const sn = Math.sin(half);
  const cw = Math.cos(half);
  const rx = ax * sn;
  const rz = az * sn;
  // q = r * q
  const x = cw * q.x + rx * q.w - rz * q.y;
  const y = cw * q.y + rz * q.x - rx * q.z;
  const z = cw * q.z + rz * q.w + rx * q.y;
  const w = cw * q.w - rx * q.x - rz * q.z;
  const len = Math.hypot(x, y, z, w) || 1;
  q.x = x / len;
  q.y = y / len;
  q.z = z / len;
  q.w = w / len;
}

/**
 * One verlet step of the wand string. nodes[0] is pinned to the handle; the last node is the feather.
 * Each node is { pos: {x,y,z}, prev: {x,y,z} }. The feather collides with the floor, walls and solid tops.
 */
export function stepString(world, handle, nodes, segment, h) {
  const n = nodes.length;
  const hw = world.room.width / 2 - 0.02;
  const hd = world.room.depth / 2 - 0.02;
  const top = world.room.height - 0.02;
  for (let i = 1; i < n; i++) {
    const nd = nodes[i];
    const feather = i === n - 1;
    const damp = feather ? 0.965 : 0.985;
    const g = feather ? 5.5 : 9.8;
    const p = nd.pos;
    const q = nd.prev;
    const vx = (p.x - q.x) * damp;
    const vy = (p.y - q.y) * damp;
    const vz = (p.z - q.z) * damp;
    q.x = p.x;
    q.y = p.y;
    q.z = p.z;
    p.x += vx;
    p.y += vy - g * h * h;
    p.z += vz;
  }
  nodes[0].pos.x = handle.x;
  nodes[0].pos.y = handle.y;
  nodes[0].pos.z = handle.z;
  for (let iter = 0; iter < 5; iter++) {
    for (let i = 1; i < n; i++) {
      const a = nodes[i - 1].pos;
      const b = nodes[i].pos;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let dz = b.z - a.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < 1e-9) {
        b.y -= segment;
        continue;
      }
      const k = (d - segment) / d;
      dx *= k;
      dy *= k;
      dz *= k;
      if (i === 1) {
        b.x -= dx;
        b.y -= dy;
        b.z -= dz;
      } else {
        a.x += dx * 0.5;
        a.y += dy * 0.5;
        a.z += dz * 0.5;
        b.x -= dx * 0.5;
        b.y -= dy * 0.5;
        b.z -= dz * 0.5;
      }
    }
    // collisions: every node stays in the room; the feather also rests on solid tops
    for (let i = 1; i < n; i++) {
      const p = nodes[i].pos;
      const r = i === n - 1 ? 0.03 : 0.01;
      if (p.y < r) p.y = r;
      else if (p.y > top) p.y = top;
      if (p.x < -hw) p.x = -hw;
      else if (p.x > hw) p.x = hw;
      if (p.z < -hd) p.z = -hd;
      else if (p.z > hd) p.z = hd;
      if (i === n - 1) {
        const solids = world.solids;
        for (let k = 0; k < solids.length; k++) {
          const s = solids[k];
          if (p.x <= s.minX - r || p.x >= s.maxX + r || p.z <= s.minZ - r || p.z >= s.maxZ + r || p.y >= s.maxY + r || p.y <= s.minY - r) continue;
          const up = s.maxY + r - p.y;
          const l = p.x - (s.minX - r);
          const rr = s.maxX + r - p.x;
          const bk = p.z - (s.minZ - r);
          const f = s.maxZ + r - p.z;
          const m = Math.min(up, l, rr, bk, f);
          if (m === up) p.y = s.maxY + r;
          else if (m === l) p.x = s.minX - r;
          else if (m === rr) p.x = s.maxX + r;
          else if (m === bk) p.z = s.minZ - r;
          else p.z = s.maxZ + r;
        }
      }
    }
  }
}
