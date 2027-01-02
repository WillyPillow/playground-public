#!/usr/bin/env node
// Measures how often things in the loft end up inside each other, and how often cats jitter, by running the
// headless simulation with a robot player. The shapes come from src/sim/cats/shape.js (measured from the drawn
// body) and from each toy's radius.
//
//   node tools/overlap.mjs [--minutes 10] [--seed 1] [--player mixed] [--json]
//   node tools/overlap.mjs --matrix [--minutes 10]      every player on seeds 1-3, one line each
//
// cat-cat     two cats' bodies overlap by more than 4 cm (deep: 10 cm)
// toy-toy     two loose toys overlap by more than 1 cm
// toy-cat     a loose toy is inside a cat's torso by more than 2 cm (props on furniture counted separately)
// cat-solid   a cat's body pokes more than 4 cm into furniture or a wall it is not standing on
// reversals   a moving cat's step flips direction from one frame to the next (back-and-forth jitter), per minute
// slide       a cat moves sideways, which its legs cannot show, faster than 0.3 m/s (share of awake time)
// stalls      the motor is walking (not jumping) but the body stays within 3 cm for more than 1 s (walking in place)
// pops        a cat on the ground moves more than 3 cm in one frame, faster than twice its own gait speed + 0.3 m/s
//             (a one-frame teleport: a correction applied all at once)
import { pathToFileURL } from 'node:url';
import { Sim } from '../src/sim/sim.js';
import { catCapsule, makeCapsule, segSegDistSq, pointSegDistSq } from '../src/sim/cats/shape.js';
import { makeRobot, ROBOT_MODES } from './lib/robot-player.mjs';

const DT = 1 / 60;

export function measure({ minutes = 10, seed = 1, player = 'mixed', dt = DT } = {}) {
  const sim = new Sim({ seed });
  const robot = makeRobot(sim, player, seed);
  const cats = sim.cats;
  const caps = cats.map(() => makeCapsule());
  const torsos = cats.map(() => makeCapsule());
  const prev = cats.map((c) => ({ x: c.pos.x, z: c.pos.z, dx: 0, dz: 0, air: false, sp: 0 }));
  const stall = cats.map((c) => ({ t: 0, x: c.pos.x, z: c.pos.z }));
  const steps = Math.round((minutes * 60) / dt);
  const r = {
    frames: steps,
    catCat: 0,
    catCatDeep: 0,
    catCatMax: 0,
    catCatPairs: {},
    toyToy: 0,
    toyToyMax: 0,
    toyCat: 0,
    toyCatMax: 0,
    toyCatKinds: {},
    propCat: 0,
    catSolid: 0,
    catSolidMax: 0,
    catSolidWhere: {},
    reversals: 0,
    slide: 0,
    awake: 0,
    stalls: 0,
    stallTime: 0,
    stallMax: 0,
    pops: 0,
    popMax: 0,
  };
  const world = sim.world;
  const room = world.room;
  const hw = room.width / 2;
  const hd = room.depth / 2;
  const blockers = world.solids.filter((s) => s.blocksFloor || s.minY > 0.05);
  const q = { x: 0, z: 0, s: 0 };

  for (let f = 0; f < steps; f++) {
    robot.step(dt);
    sim.update(dt);
    for (let i = 0; i < cats.length; i++) {
      catCapsule(cats[i], caps[i], 'body');
      catCapsule(cats[i], torsos[i], 'torso');
    }

    // cat against cat
    let anyCC = false;
    let anyDeep = false;
    for (let i = 0; i < cats.length; i++) {
      for (let j = i + 1; j < cats.length; j++) {
        const a = cats[i];
        const b = cats[j];
        if (a.jumping || b.jumping || Math.abs(a.pos.y - b.pos.y) > 0.25) continue;
        const A = caps[i];
        const B = caps[j];
        const d = Math.sqrt(segSegDistSq(A.ax, A.az, A.bx, A.bz, B.ax, B.az, B.bx, B.bz));
        const p = A.r + B.r - d;
        if (p > 0.04) {
          anyCC = true;
          const key = [a.pose.posture, b.pose.posture].sort().join('/');
          r.catCatPairs[key] = (r.catCatPairs[key] || 0) + 1;
          if (p > 0.1) anyDeep = true;
        }
        if (p > r.catCatMax) r.catCatMax = p;
      }
    }
    if (anyCC) r.catCat++;
    if (anyDeep) r.catCatDeep++;

    // toys against toys and cats
    const items = sim.toys.items;
    let anyTT = false;
    let anyTC = false;
    let anyPC = false;
    for (let i = 0; i < items.length; i++) {
      const t = items[i];
      if (t.heldBy || t.removed) continue;
      for (let j = i + 1; j < items.length; j++) {
        const u = items[j];
        if (u.heldBy || u.removed) continue;
        const p = t.radius + u.radius - Math.hypot(t.pos.x - u.pos.x, t.pos.y - u.pos.y, t.pos.z - u.pos.z);
        if (p > 0.01) anyTT = true;
        if (p > r.toyToyMax) r.toyToyMax = p;
      }
      for (let c = 0; c < cats.length; c++) {
        const cat = cats[c];
        if (cat.jumping) continue;
        const T = torsos[c];
        if (t.pos.y + t.radius < T.y0 + 0.005 || t.pos.y - t.radius > T.y1) continue;
        const d = Math.sqrt(pointSegDistSq(t.pos.x, t.pos.z, T.ax, T.az, T.bx, T.bz, q));
        const p = T.r + t.radius - d;
        if (p > 0.02) {
          if (t.kind === 'prop') anyPC = true;
          else {
            anyTC = true;
            r.toyCatKinds[t.kind] = (r.toyCatKinds[t.kind] || 0) + 1;
            if (p > r.toyCatMax) r.toyCatMax = p;
          }
        }
      }
    }
    if (anyTT) r.toyToy++;
    if (anyTC) r.toyCat++;
    if (anyPC) r.propCat++;

    // cat against furniture and walls, and jitter
    for (let i = 0; i < cats.length; i++) {
      const cat = cats[i];
      const A = caps[i];
      if (!cat.jumping) {
        let worst = 0;
        let where = '';
        const T = torsos[i];
        const inBox = cat.surface && cat.surface.id === 'box.floor';
        for (let k = 0; k <= 4; k++) {
          const x = A.ax + ((A.bx - A.ax) * k) / 4;
          const z = A.az + ((A.bz - A.az) * k) / 4;
          const wall = Math.max(x + A.r - hw, -hw - (x - A.r), z + A.r - hd, -hd - (z - A.r));
          if (wall > worst) {
            worst = wall;
            where = 'wall';
          }
          // the torso only, for low things like the bowls: a face in the food bowl is how cats eat
          const tx = T.ax + ((T.bx - T.ax) * k) / 4;
          const tz = T.az + ((T.bz - T.az) * k) / 4;
          for (const s of blockers) {
            if (s.maxY <= A.y0 + 0.03 || s.minY >= A.y1 - 0.02) continue; // below the paws or above the head
            const low = s.maxY - A.y0 < 0.12;
            const x = low ? tx : A.ax + ((A.bx - A.ax) * k) / 4;
            const z = low ? tz : A.az + ((A.bz - A.az) * k) / 4;
            const ex = Math.max(s.minX - x, 0, x - s.maxX);
            const ez = Math.max(s.minZ - z, 0, z - s.maxZ);
            const inside = ex === 0 && ez === 0;
            let p = inside ? A.r + Math.min(x - s.minX, s.maxX - x, z - s.minZ, s.maxZ - z) : A.r - Math.hypot(ex, ez);
            if (inBox && s.furniture === 'box') p -= 0.05; // if it fits it sits: a snug box is allowed a little bulge
            if (p > worst) {
              worst = p;
              where = s.furniture || s.id;
            }
          }
        }
        if (worst > 0.04) {
          r.catSolid++;
          r.catSolidWhere[where] = (r.catSolidWhere[where] || 0) + 1;
        }
        if (worst > r.catSolidMax) r.catSolidMax = worst;
      }
      const pv = prev[i];
      const dx = cat.pos.x - pv.x;
      const dz = cat.pos.z - pv.z;
      if (!cat.jumping && !cat.asleep) {
        r.awake++;
        const m1 = Math.hypot(dx, dz);
        const m0 = Math.hypot(pv.dx, pv.dz);
        if (m1 > 0.0015 && m0 > 0.0015 && dx * pv.dx + dz * pv.dz < -0.5 * m1 * m0) r.reversals++;
        const lateral = Math.abs(dx * Math.cos(cat.yaw) - dz * Math.sin(cat.yaw)) / dt;
        if (lateral > 0.3) r.slide++;
      }
      const st = stall[i];
      if (cat.motor.moving && !cat.jumping && !cat.motor.jump && Math.hypot(cat.pos.x - st.x, cat.pos.z - st.z) < 0.03) st.t += dt;
      else {
        if (st.t > 1) {
          r.stalls++;
          r.stallTime += st.t;
          if (st.t > r.stallMax) r.stallMax = st.t;
        }
        st.t = 0;
        st.x = cat.pos.x;
        st.z = cat.pos.z;
      }
      const air = !!cat.jumping || !!cat.motor.jump;
      const step = Math.hypot(dx, dz);
      if (!air && !pv.air && step > 0.03 && step / dt > 2 * Math.max(pv.sp, cat.motor.speed) + 0.3) {
        r.pops++;
        if (step > r.popMax) r.popMax = step;
      }
      pv.air = air;
      pv.sp = cat.motor.speed;
      pv.dx = cat.jumping ? 0 : dx;
      pv.dz = cat.jumping ? 0 : dz;
      pv.x = cat.pos.x;
      pv.z = cat.pos.z;
    }
  }
  const pct = (n, of = steps) => +((100 * n) / Math.max(1, of)).toFixed(2);
  return {
    seed,
    player,
    minutes,
    catCatPct: pct(r.catCat),
    catCatDeepPct: pct(r.catCatDeep),
    catCatMax: +r.catCatMax.toFixed(3),
    catCatPairs: r.catCatPairs,
    toyToyPct: pct(r.toyToy),
    toyToyMax: +r.toyToyMax.toFixed(3),
    toyCatPct: pct(r.toyCat),
    toyCatMax: +r.toyCatMax.toFixed(3),
    toyCatKinds: r.toyCatKinds,
    propCatPct: pct(r.propCat),
    catSolidPct: pct(r.catSolid, steps * cats.length),
    catSolidMax: +r.catSolidMax.toFixed(3),
    catSolidWhere: r.catSolidWhere,
    reversalsPerMin: +(r.reversals / minutes).toFixed(1),
    slidePct: pct(r.slide, r.awake),
    stalls: r.stalls,
    stallTime: +r.stallTime.toFixed(1),
    stallMax: +r.stallMax.toFixed(1),
    pops: r.pops,
    popMax: +r.popMax.toFixed(3),
  };
}

function line(m) {
  return [
    `${m.player.padEnd(5)} seed ${String(m.seed).padEnd(2)}`,
    `cat-cat ${String(m.catCatPct).padStart(5)}% (deep ${String(m.catCatDeepPct).padStart(5)}%, max ${m.catCatMax.toFixed(2)} m)`,
    `toy-toy ${String(m.toyToyPct).padStart(5)}%`,
    `toy-cat ${String(m.toyCatPct).padStart(5)}%`,
    `prop-cat ${String(m.propCatPct).padStart(5)}%`,
    `cat-solid ${String(m.catSolidPct).padStart(5)}%`,
    `reversals ${String(m.reversalsPerMin).padStart(5)}/min`,
    `slide ${String(m.slidePct).padStart(5)}%`,
    `stalls ${String(m.stalls).padStart(3)} (${m.stallTime} s, worst ${m.stallMax} s)`,
    `pops ${m.pops}${m.pops ? ` (worst ${(m.popMax * 100).toFixed(0)} cm)` : ''}`,
  ].join('  ');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (name, fallback) => {
    const i = process.argv.indexOf(name);
    return i >= 0 ? process.argv[i + 1] : fallback;
  };
  const minutes = Number(arg('--minutes', 10));
  if (process.argv.includes('--matrix')) {
    const players = ROBOT_MODES.filter((p) => p !== 'idle' || true);
    const all = [];
    for (const player of players) {
      for (const seed of [1, 2, 3]) {
        const m = measure({ minutes, seed, player });
        all.push(m);
        console.log(line(m));
      }
    }
    if (process.argv.includes('--json')) console.log(JSON.stringify(all));
  } else {
    const m = measure({ minutes, seed: Number(arg('--seed', 1)), player: arg('--player', 'mixed') });
    console.log(line(m));
    console.log('cat-cat by postures', JSON.stringify(m.catCatPairs));
    console.log('toy-cat by toy', JSON.stringify(m.toyCatKinds), ' cat-solid by furniture', JSON.stringify(m.catSolidWhere));
    if (process.argv.includes('--json')) console.log(JSON.stringify(m));
  }
}
