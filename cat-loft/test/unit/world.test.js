import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLayout } from '../../src/sim/world/layout.js';
import { World, NAV_RADIUS } from '../../src/sim/world/world.js';
import { JUMP_LIMITS } from '../../src/sim/world/jump.js';
import { SPOT_NAMES } from '../../src/sim/types.js';
import { Rng } from '../../src/core/rng.js';

const world = new World(createLayout());
const MID = { x: 0.3, z: 0.6 };

/** Checks a route is well formed: walk steps stay on their surface and clear of solids, jumps are within limits. */
function checkRoute(steps, fromSurface, fromPos, label) {
  let surface = fromSurface;
  let pos = { x: fromPos.x, z: fromPos.z };
  for (const step of steps) {
    if (step.type === 'walk') {
      assert.equal(step.surface, surface, `${label}: walk step on the wrong surface`);
      if (surface === null) {
        // sample the segment: never inside a blocking solid
        const n = Math.max(2, Math.ceil(Math.hypot(step.to.x - pos.x, step.to.z - pos.z) / 0.03));
        for (let i = 1; i <= n; i++) {
          const x = pos.x + ((step.to.x - pos.x) * i) / n;
          const z = pos.z + ((step.to.z - pos.z) * i) / n;
          for (const s of world.solids) {
            if (!s.blocksFloor) continue;
            assert.ok(!(x > s.minX && x < s.maxX && z > s.minZ && z < s.maxZ), `${label}: path crosses ${s.id} at ${x.toFixed(2)}, ${z.toFixed(2)}`);
          }
        }
        assert.ok(world.isWalkable(step.to.x, step.to.z, null, NAV_RADIUS - 0.01), `${label}: waypoint not walkable`);
      } else {
        assert.ok(world.isWalkable(step.to.x, step.to.z, surface), `${label}: waypoint off surface ${surface}`);
      }
      pos = step.to;
    } else {
      const up = step.to.y - step.from.y;
      assert.ok(up <= JUMP_LIMITS.maxUp + 1e-9 && -up <= JUMP_LIMITS.maxDrop + 1e-9, `${label}: jump height ${up}`);
      assert.ok(Math.hypot(step.to.x - step.from.x, step.to.z - step.from.z) <= JUMP_LIMITS.maxGap + 1e-9, `${label}: jump gap`);
      assert.ok(Math.hypot(step.from.x - pos.x, step.from.z - pos.z) < 0.05, `${label}: jump does not start where the walk ended`);
      surface = step.toSurface;
      pos = step.to;
    }
  }
  return { surface, pos };
}

test('layout provides every named spot, and props sit on real surfaces', () => {
  for (const name of SPOT_NAMES) assert.ok(world.spots[name], `spot ${name}`);
  for (const p of world.props) assert.ok(world.surfaceById(p.surface), `prop ${p.id}`);
  assert.equal(world.room.width, 5.2);
  assert.equal(world.room.depth, 4.4);
  assert.ok(world.jumpLinks.length > 20);
});

test('every spot is reachable from the middle of the floor and back', () => {
  for (const name of SPOT_NAMES) {
    const spot = world.spots[name];
    const there = world.routeTo(null, MID, spot.surface ?? null, spot);
    assert.ok(there, `no route to spot ${name}`);
    const end = checkRoute(there, null, MID, `to ${name}`);
    assert.equal(end.surface, world.navSurfaceId(spot.surface ?? null));
    assert.ok(Math.hypot(end.pos.x - spot.x, end.pos.z - spot.z) < 0.2, `route to ${name} ends ${Math.hypot(end.pos.x - spot.x, end.pos.z - spot.z)} away`);
    const back = world.routeTo(spot.surface ?? null, spot, null, MID);
    assert.ok(back, `no route back from spot ${name}`);
    const home = checkRoute(back, world.navSurfaceId(spot.surface ?? null), spot, `from ${name}`);
    assert.equal(home.surface, null);
    assert.ok(Math.hypot(home.pos.x - MID.x, home.pos.z - MID.z) < 0.05);
  }
});

test('every surface is reachable from the middle of the floor and back', () => {
  for (const s of world.surfaces) {
    const centre = { x: (s.minX + s.maxX) / 2, z: (s.minZ + s.maxZ) / 2 };
    const there = world.routeTo(null, MID, s.id, centre);
    assert.ok(there, `no route to ${s.id}`);
    const end = checkRoute(there, null, MID, `to ${s.id}`);
    assert.equal(end.surface, world.navSurfaceId(s.id), `route to ${s.id} ends on ${end.surface}`);
    const back = world.routeTo(s.id, centre, null, MID);
    assert.ok(back, `no route back from ${s.id}`);
    const home = checkRoute(back, world.navSurfaceId(s.id), centre, `from ${s.id}`);
    assert.equal(home.surface, null);
  }
});

test('floor paths between random points never cross a blocking solid', () => {
  const rng = new Rng(7);
  for (let i = 0; i < 300; i++) {
    const a = world.randomPoint(rng);
    const b = world.randomPoint(rng);
    const path = world.findPath(a, b);
    assert.ok(path && path.length > 0, 'path exists');
    checkRoute(path.map((p) => ({ type: 'walk', surface: null, to: p })), null, a, `path ${i}`);
    const last = path[path.length - 1];
    assert.ok(Math.hypot(last.x - b.x, last.z - b.z) < 1e-6);
  }
});

test('walkability and clamping', () => {
  assert.ok(world.isWalkable(0, 0));
  assert.ok(!world.isWalkable(-2.2, -0.95), 'inside the coffee table');
  assert.ok(!world.isWalkable(2.59, 0), 'inside the wall margin');
  assert.ok(world.isWalkable(-2.2, -0.95, 'sideTable.top'));
  assert.ok(!world.isWalkable(0, 0, 'sideTable.top'));
  const p = world.clampToWalkable(-2.2, -0.95);
  assert.ok(world.isWalkable(p.x, p.z));
  const q = world.clampToWalkable(9, 9);
  assert.ok(world.isWalkable(q.x, q.z));
  const r = world.clampToWalkable(0, 0, 'sofa.seat');
  assert.ok(world.isWalkable(r.x, r.z, 'sofa.seat'));
  assert.equal(world.groundHeight(-2.2, -0.95), 0.5);
  assert.equal(world.groundHeight(0, 0), 0);
  assert.equal(world.surfaceAt(-2.2, -0.95, 0.5).id, 'sideTable.top');
  assert.equal(world.surfaceAt(-2.2, -0.95, 0), null);
  assert.equal(world.surfaceAt(0, 0, 0), null);
});

test('raycast hits the floor, the walls, the ceiling and furniture tops', () => {
  const down = world.raycast({ x: 0, y: 2, z: 0 }, { x: 0, y: -3, z: 0 });
  assert.equal(down.kind, 'floor');
  assert.ok(Math.abs(down.point.y) < 1e-9 && Math.abs(down.dist - 2) < 1e-9);
  assert.deepEqual(down.normal, { x: 0, y: 1, z: 0 });

  const up = world.raycast({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 0 });
  assert.equal(up.kind, 'ceiling');
  assert.ok(Math.abs(up.point.y - 2.6) < 1e-9);

  const right = world.raycast({ x: 0, y: 1, z: 1 }, { x: 1, y: 0, z: 0 });
  assert.equal(right.kind, 'wall');
  assert.ok(Math.abs(right.point.x - 2.6) < 1e-9);
  assert.equal(right.normal.x, -1);

  const table = world.raycast({ x: -2.2, y: 2, z: -0.95 }, { x: 0, y: -1, z: 0 });
  assert.equal(table.kind, 'solid');
  assert.equal(table.solid.furniture, 'sideTable');
  assert.equal(table.surface.id, 'sideTable.top');
  assert.ok(Math.abs(table.point.y - 0.5) < 1e-9);

  const side = world.raycast({ x: 0, y: 0.2, z: -0.95 }, { x: -1, y: 0, z: 0 });
  assert.equal(side.kind, 'solid');
  assert.equal(side.solid.furniture, 'sideTable');
  assert.equal(side.normal.x, 1);
  assert.equal(side.surface, undefined);

  // a camera outside the room looking in sees through the near walls
  const cam = world.raycast({ x: 6, y: 4, z: 6 }, { x: -6, y: -4, z: -6 });
  assert.equal(cam.kind, 'floor');
  assert.ok(Math.abs(cam.point.x) < 1e-6 && Math.abs(cam.point.z) < 1e-6);

  assert.equal(world.raycast({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 0 }), null);
  assert.equal(world.raycast({ x: 0, y: 2, z: 0 }, { x: 0, y: -1, z: 0 }, 1), null);
});

test('sun patch by mode', () => {
  const sun = world.sunPatch('day');
  assert.ok(sun && sun.radius > 0 && world.isWalkable(sun.x, sun.z));
  assert.equal(world.sunPatch('evening'), null);
});
