import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createCameraRig, fovForAspect, CAMERA } from '../../src/view/cameraRig.js';

const DEG = Math.PI / 180;
const ROOM = { width: 5.2, depth: 4.4, height: 2.6 };
const BOX = { cx: 0.15, cz: 0.35, width: 2.8, depth: 2.0, height: 1.0 };
const PHONE = { top: 56, bottom: 96, left: 0, right: 0 };
const VIEWPORTS = [
  { name: '400x700', w: 400, h: 700, insets: PHONE },
  { name: '360x640', w: 360, h: 640, insets: PHONE },
  { name: '700x360', w: 700, h: 360, insets: PHONE },
  { name: '1280x800', w: 1280, h: 800, insets: { top: 64, bottom: 88, left: 8, right: 8 } },
];

function make(vp = VIEWPORTS[0]) {
  const camera = new THREE.PerspectiveCamera();
  const rig = createCameraRig({ camera, room: ROOM, playBox: BOX });
  rig.resize(vp.w, vp.h, vp.insets);
  return { rig, camera, vp };
}
const run = (rig, seconds, dt = 1 / 60) => { for (let t = 0; t < seconds - 1e-9; t += dt) rig.update(dt); };
const safeRect = (vp) => ({ l: vp.insets.left + 8, r: vp.w - vp.insets.right - 8, t: vp.insets.top + 8, b: vp.h - vp.insets.bottom - 8 });
function bounds(rig, pts) {
  let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
  for (const p of pts) { const s = rig.project(p); assert.ok(s.depth > 0.1); l = Math.min(l, s.x); r = Math.max(r, s.x); t = Math.min(t, s.y); b = Math.max(b, s.y); }
  return { l, r, t, b };
}
function assertFramed(rig, vp, pts, label, tight = true) {
  const s = safeRect(vp), bb = bounds(rig, pts), e = 0.01;
  assert.ok(bb.l >= s.l - e && bb.r <= s.r + e && bb.t >= s.t - e && bb.b <= s.b + e, `${label}: inside the HUD-safe rect ${JSON.stringify(bb)} vs ${JSON.stringify(s)}`);
  const slack = Math.min(bb.l - s.l, s.r - bb.r, bb.t - s.t, s.b - bb.b);
  if (tight) assert.ok(slack < 1, `${label}: the fit is tight (slack ${slack.toFixed(2)} px)`);
  return slack;
}
// floor corners, a prop-height box, and the tops of every wall that is still drawn (home yaw: back and left)
const roomPoints = (fade = { back: 1, left: 1, front: 0, right: 0 }) => {
  const pts = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) pts.push({ x: sx * 2.6, y: 0, z: sz * 2.2 }, { x: sx * 2.6 * 0.8, y: 1.9, z: sz * 2.2 * 0.8 });
  if (fade.back > 0) pts.push({ x: -2.6, y: 2.6, z: -2.2 }, { x: 2.6, y: 2.6, z: -2.2 });
  if (fade.front > 0) pts.push({ x: -2.6, y: 2.6, z: 2.2 }, { x: 2.6, y: 2.6, z: 2.2 });
  if (fade.left > 0) pts.push({ x: -2.6, y: 2.6, z: -2.2 }, { x: -2.6, y: 2.6, z: 2.2 });
  if (fade.right > 0) pts.push({ x: 2.6, y: 2.6, z: -2.2 }, { x: 2.6, y: 2.6, z: 2.2 });
  return pts;
};
const boxPoints = () => {
  const pts = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0, 1]) pts.push({ x: 0.15 + sx * 1.4, y, z: 0.35 + sz * 1.0 });
  return pts;
};
const finiteCam = (camera) => [camera.position.x, camera.position.y, camera.position.z, ...camera.matrixWorld.elements, ...camera.projectionMatrix.elements].every(Number.isFinite);

test('field of view follows the reference formula', () => {
  assert.equal(fovForAspect(1280 / 800), 30);
  assert.equal(fovForAspect(1), 30);
  assert.ok(Math.abs(fovForAspect(400 / 700) - 50) < 1e-9, 'clamped to 50 on a tall phone');
  assert.ok(Math.abs(fovForAspect(400 / 560) - 43.7) < 0.1);
  assert.equal(fovForAspect(0), 30); assert.equal(fovForAspect(NaN), 30);
});

for (const vp of VIEWPORTS) {
  test(`stops at ${vp.name}: PLAY is the default and frames the play box`, () => {
    const { rig } = make(vp);
    assert.equal(rig.state.z, rig.stops.zPlay);
    assert.ok(Math.abs(rig.state.yaw - 25 * DEG) < 1e-12);
    assertFramed(rig, vp, boxPoints(), 'PLAY');
    assert.ok(Math.abs(rig.state.pitch - 34 * DEG) < 1e-9);
  });

  test(`stops at ${vp.name}: ROOM frames the whole room, walls included`, () => {
    const { rig } = make(vp);
    rig.goToStop('room', null, { duration: 0 });
    rig.update(0);
    assert.equal(rig.state.z, 0);
    assertFramed(rig, vp, roomPoints(), 'ROOM', false);
    assert.ok(Math.abs(rig.state.pitch - 44 * DEG) < 1e-9);
    assert.ok(Math.abs(rig.state.target.x) < 1e-9 && Math.abs(rig.state.target.y - 0.6) < 1e-9, 'ROOM looks at the room centre whatever the focus');
  });

  test(`stops at ${vp.name}: ROOM still frames everything at every yaw the player can reach, and is tight at the worst one`, () => {
    const { rig } = make(vp);
    rig.goToStop('room', null, { duration: 0 });
    let worst = Infinity;
    for (let deg = -75; deg <= 125; deg += 2.5) {
      rig.orbitBy(-(deg * DEG - rig.target.yaw) / (0.22 * DEG), 0, 'mouse'); rig.orbitEnd(0, 0); run(rig, 2.5);
      assert.ok(Math.abs(rig.state.yaw - deg * DEG) < 1e-3, 'reached yaw ' + deg);
      worst = Math.min(worst, assertFramed(rig, vp, roomPoints(rig.wallFade), 'ROOM at yaw ' + deg, false));
    }
    assert.ok(worst < 3, `tight at the worst yaw (slack ${worst.toFixed(2)} px)`);
  });

  test(`stops at ${vp.name}: CLOSE makes a cat span about 38 % of the short side`, () => {
    const { rig } = make(vp);
    const cat = { x: 0.6, z: -0.4 };
    rig.goToStop('close', cat, { duration: 0 });
    rig.update(0);
    assert.equal(rig.state.z, 1);
    const yaw = rig.state.yaw, hx = 0.3 * Math.cos(yaw), hz = -0.3 * Math.sin(yaw); // a 0.6 m cat lying across the view
    const a = rig.project({ x: cat.x - hx, y: 0.15, z: cat.z - hz }), b = rig.project({ x: cat.x + hx, y: 0.15, z: cat.z + hz });
    const px = Math.hypot(b.x - a.x, b.y - a.y), want = Math.max(130, 0.38 * Math.min(vp.w, vp.h));
    assert.ok(Math.abs(px / want - 1) < 0.08, `cat spans ${px.toFixed(0)} px, want about ${want.toFixed(0)}`);
    assert.ok(a.onScreen && b.onScreen);
    const s = safeRect(vp), c = rig.project({ x: cat.x, y: 0.25, z: cat.z });
    assert.ok(Math.abs(c.x - (s.l + s.r) / 2) < 1 && Math.abs(c.y - (vp.insets.top + vp.h - vp.insets.bottom) / 2) < 1, 'the cat sits in the middle of the HUD-free band');
    assert.ok(Math.abs(rig.state.pitch - 22 * DEG) < 1e-9);
    assert.ok(Math.abs(rig.pixelsPerMetre({ x: cat.x, y: 0.25, z: cat.z }) * 0.6 / want - 1) < 0.02);
  });

  test(`stops at ${vp.name}: ordered, finite, and a cat grows from ROOM to PLAY to CLOSE`, () => {
    const { rig } = make(vp);
    const s = rig.stops;
    assert.ok(s.room.dist > s.play.dist && s.play.dist > s.close.dist, JSON.stringify(s));
    assert.ok(s.zPlay > 0.05 && s.zPlay < 0.95);
    assert.equal(s.room.z, 0); assert.equal(s.play.z, s.zPlay); assert.equal(s.close.z, 1);
    const sizes = [];
    for (const name of ['room', 'play', 'close']) { rig.goToStop(name, { x: 0, z: 0 }, { duration: 0 }); rig.update(0); sizes.push(rig.pixelsPerMetre({ x: 0, y: 0, z: 0 }) * 0.6); }
    assert.ok(sizes[0] < sizes[1] && sizes[1] < sizes[2], sizes.join(' < '));
  });
}

test('reference distances: phone 14.9 / 7.3 / 2.96 m, desktop 16.1 / 6.2 / 2.95 m (appendix 5, its own insets; ROOM may sit up to 6 % further out because it is fitted at every yaw)', () => {
  const near = (a, b, tol, what) => assert.ok(Math.abs(a / b - 1) < tol, `${what}: ${a.toFixed(2)} vs ${b}`);
  const p = make({ w: 400, h: 700, insets: { top: 56, bottom: 88, left: 0, right: 0 } }).rig.stops;
  near(p.room.dist, 14.9, 0.03, 'phone ROOM'); near(p.play.dist, 7.3, 0.08, 'phone PLAY'); near(p.close.dist, 2.96, 0.01, 'phone CLOSE');
  const d = make({ w: 1280, h: 800, insets: { top: 64, bottom: 88, left: 8, right: 8 } }).rig.stops;
  near(d.room.dist, 16.1 * 1.03, 0.035, 'desktop ROOM'); near(d.play.dist, 6.2, 0.08, 'desktop PLAY'); near(d.close.dist, 2.95, 0.01, 'desktop CLOSE');
});

test('rig.project and rig.screenRay agree with the three.js camera, view offset included', () => {
  for (const vp of VIEWPORTS) {
    const { rig, camera } = make(vp);
    rig.orbitBy(-140, 30, 'touch'); rig.zoomBy(0.2, 100, 300); run(rig, 1);
    for (const p of [[0, 0, 0], [2.6, 0, 2.2], [-2.6, 2.6, -2.2], [0.5, 0.3, -1]]) {
      const v = new THREE.Vector3(...p).project(camera);
      const sx = (v.x + 1) / 2 * vp.w, sy = (1 - v.y) / 2 * vp.h;
      const s = rig.project({ x: p[0], y: p[1], z: p[2] });
      assert.ok(Math.abs(s.x - sx) < 1e-3 && Math.abs(s.y - sy) < 1e-3, `${vp.name} ${p}: rig ${s.x},${s.y} three ${sx},${sy}`);
      const o = new THREE.Vector3(), d = new THREE.Vector3();
      rig.screenRay(s.x, s.y, o, d);
      const to = new THREE.Vector3(...p).sub(o).normalize();
      assert.ok(to.dot(d) > 1 - 1e-9, 'the ray through a projected point passes through the point');
      assert.ok(o.distanceTo(camera.position) < 1e-9);
    }
    const f = rig.floorPoint(vp.w / 2, vp.h * 0.6);
    const back = rig.project(f);
    assert.ok(Math.abs(back.x - vp.w / 2) < 1e-6 && Math.abs(back.y - vp.h * 0.6) < 1e-6 && f.y === 0);
  }
});

test('the projection centre is shifted into the HUD-free band', () => {
  const { rig, vp } = make();
  const c = rig.project(rig.state.target);
  assert.ok(Math.abs(c.x - 200) < 1e-6);
  assert.ok(Math.abs(c.y - (vp.h / 2 + (56 - 96) / 2)) < 1e-6, 'look-at point sits 20 px above the canvas centre, got ' + c.y);
  assert.equal(rig.viewport.offsetY, -20);
});

test('floorPoint returns null above the horizon instead of a point behind the camera', () => {
  const { rig } = make();
  rig.goToStop('close', null, { duration: 0 }); rig.orbitBy(0, -500, 'touch'); run(rig, 1);
  assert.equal(rig.floorPoint(200, 0), null);
  assert.ok(rig.floorPoint(200, 600));
});

for (const vp of [VIEWPORTS[0], VIEWPORTS[3]]) {
  test(`zooming keeps the pointed floor spot under the pointer (${vp.name})`, () => {
    for (const [fx, fy] of [[0.3, 0.45], [0.7, 0.62], [0.5, 0.5]]) {
      const { rig } = make(vp);
      const sx = vp.w * fx, sy = vp.h * fy;
      const P = { ...rig.floorPoint(sx, sy) };
      let worst = 0;
      const step = () => { rig.update(1 / 60); const s = rig.project(P); worst = Math.max(worst, Math.hypot(s.x - sx, s.y - sy)); };
      for (let n = 0; n < 2; n++) { rig.zoomBy(0.12, sx, sy); for (let i = 0; i < 12; i++) step(); }
      for (let i = 0; i < 90; i++) step();
      assert.ok(rig.state.z > rig.stops.zPlay + 0.2, 'zoomed in');
      assert.ok(worst < 0.5, `wheel in: spot drifted ${worst.toFixed(3)} px at pointer ${fx},${fy}`);
      worst = 0;
      for (let n = 0; n < 6; n++) { rig.pinchBy(1.08, sx, sy); step(); }
      for (let i = 0; i < 60; i++) step();
      assert.ok(worst < 0.5, `pinch in: spot drifted ${worst.toFixed(3)} px`);
      worst = 0;
      rig.zoomBy(-0.12, sx, sy); for (let i = 0; i < 90; i++) step();
      assert.ok(worst < 0.5, `wheel out: spot drifted ${worst.toFixed(3)} px`);
    }
  });
}

test('zooming out to ROOM always re-centres the whole room', () => {
  const { rig, vp } = make();
  for (let n = 0; n < 5; n++) { rig.zoomBy(0.12, 60, 250); run(rig, 0.1); }
  for (let n = 0; n < 14; n++) { rig.zoomBy(-0.12, 350, 500); run(rig, 0.1); }
  run(rig, 2);
  assert.equal(rig.state.z, 0);
  assertFramed(rig, vp, roomPoints(), 'ROOM after zooming around', false);
});

test('focus stays on the floor with a 0.5 m margin', () => {
  const { rig } = make();
  for (let n = 0; n < 12; n++) { rig.zoomBy(0.12, 5, 150); run(rig, 0.1); }
  run(rig, 1);
  assert.ok(Math.abs(rig.state.focus.x) <= 2.1 + 1e-9 && Math.abs(rig.state.focus.z) <= 1.7 + 1e-9, JSON.stringify(rig.state.focus));
  rig.glideTo({ x: 99, z: -99 }, { duration: 0 }); rig.update(0);
  assert.ok(Math.abs(rig.state.focus.x - 2.1) < 1e-9 && Math.abs(rig.state.focus.z + 1.7) < 1e-9);
});

test('zoom limits: 0.08 rubber band while zooming, springs back to 0..1', () => {
  const { rig } = make();
  for (let n = 0; n < 30; n++) { rig.zoomBy(0.12, 200, 350); rig.update(1 / 60); assert.ok(rig.state.z <= 1.08 + 1e-9 && rig.target.z <= 1.08 + 1e-9); }
  assert.ok(rig.state.z > 1.02, 'the band is felt: ' + rig.state.z);
  run(rig, 1.2);
  assert.ok(Math.abs(rig.state.z - 1) < 1e-4, 'back at CLOSE: ' + rig.state.z);
  for (let n = 0; n < 40; n++) { rig.zoomBy(-0.12, 200, 350); rig.update(1 / 60); assert.ok(rig.state.z >= -0.08 - 1e-9); }
  assert.ok(rig.state.z < -0.02);
  run(rig, 1.2);
  assert.ok(Math.abs(rig.state.z) < 1e-4);
  rig.pinchBy(1e9, 200, 350); rig.pinchBy(1e-9, 200, 350); rig.pinchBy(0, 0, 0); rig.pinchBy(-1, 0, 0); run(rig, 1);
  assert.ok(rig.state.z >= 0 && rig.state.z <= 1);
});

test('a full pinch from ROOM distance to CLOSE distance spans exactly z 0..1', () => {
  const { rig } = make();
  rig.goToStop('room', null, { duration: 0 }); rig.update(0);
  const ratio = rig.stops.room.dist / rig.stops.close.dist;
  rig.pinchBy(ratio, 200, 350);
  assert.ok(Math.abs(rig.target.z - 1) < 1e-9);
  assert.ok(Math.abs(Math.log(rig.stops.room.dist / rig.stops.play.dist) / Math.log(ratio) - rig.stops.zPlay) < 1e-9);
});

test('yaw limits: +-100 degrees from home with a 12 degree rubber band that springs back within 300 ms', () => {
  for (const dir of [1, -1]) {
    const { rig } = make();
    let peak = 0;
    for (let i = 0; i < 200; i++) { rig.orbitBy(dir * 40, 0, 'touch'); rig.update(1 / 60); peak = Math.max(peak, Math.abs(rig.state.yaw - 25 * DEG)); assert.ok(Math.abs(rig.target.yaw - 25 * DEG) <= 112 * DEG + 1e-9); }
    assert.ok(peak > 105 * DEG && peak <= 112 * DEG + 1e-9, 'peak ' + peak / DEG);
    rig.orbitEnd(0, 0);
    run(rig, 0.3);
    const over = Math.abs(rig.state.yaw - 25 * DEG) - 100 * DEG;
    assert.ok(over < 0.5 * DEG, `sprung back after 300 ms (still ${(over / DEG).toFixed(2)} deg over)`);
    run(rig, 1);
    assert.ok(Math.abs(Math.abs(rig.state.yaw - 25 * DEG) - 100 * DEG) < 1e-4);
  }
});

test('orbit sensitivity: 0.28 deg/px touch, 0.22 mouse, pitch 0.12 deg/px clamped to +-10; dragging right turns the room with the finger', () => {
  const t = make().rig; t.orbitBy(100, 0, 'touch'); t.orbitEnd(0, 0); run(t, 2);
  assert.ok(Math.abs((t.state.yaw - 25 * DEG) / DEG + 28) < 1e-3);
  const m = make().rig; m.orbitBy(100, 50, 'mouse'); m.orbitEnd(0, 0); run(m, 2);
  assert.ok(Math.abs((m.state.yaw - 25 * DEG) / DEG + 22) < 1e-3);
  assert.ok(Math.abs(m.state.pitchOffset / DEG - 6) < 1e-3);
  m.orbitBy(0, 5000, 'mouse'); m.orbitEnd(0, 0); run(m, 2);
  assert.ok(Math.abs(m.state.pitchOffset / DEG - 10) < 1e-3);
  m.orbitBy(0, -1e6, 'mouse'); m.orbitEnd(0, 0); run(m, 2);
  assert.ok(Math.abs(m.state.pitchOffset / DEG + 10) < 1e-3);
  // a floor point right of centre moves further right on screen when the finger drags right
  const g = make().rig; const before = g.project({ x: 0.15, y: 0, z: 1.2 }).x;
  g.orbitBy(60, 0, 'touch'); g.orbitEnd(0, 0); run(g, 1);
  assert.ok(g.project({ x: 0.15, y: 0, z: 1.2 }).x > before + 10);
});

test('smoothing: half-life 60 ms under the finger, 220 ms for glides', () => {
  const held = make().rig;
  held.orbitBy(-100, 0, 'touch'); // target jumps by 28 degrees
  run(held, 0.06, 1 / 240);
  const doneHeld = (held.state.yaw - 25 * DEG) / (28 * DEG);
  assert.ok(doneHeld > 0.2 && doneHeld < 0.75, 'held ' + doneHeld);
  const glide = make().rig;
  glide.follow(() => ({ x: 1.5, z: -1 }));
  const x0 = glide.state.focus.x;
  run(glide, 0.22, 1 / 240);
  const doneGlide = (glide.state.focus.x - x0) / (1.5 - x0);
  assert.ok(doneGlide > 0.2 && doneGlide < 0.75, 'glide ' + doneGlide);
  run(held, 0.5, 1 / 240); run(glide, 2, 1 / 240);
  assert.ok(Math.abs(glide.state.focus.x - 1.5) < 1e-3);
  // critically damped: never overshoots
  const o = make().rig; o.orbitBy(-100, 0, 'touch'); let min = Infinity;
  for (let i = 0; i < 240; i++) { o.update(1 / 120); min = Math.min(min, o.state.yaw); }
  assert.ok(min >= (25 - 28) * DEG - 1e-9);
});

test('release inertia: half-life 120 ms, never more than 40 degrees, none for slow releases', () => {
  const coast = (vx) => { const { rig } = make(); rig.orbitBy(-10, 0, 'touch'); rig.update(1 / 60); const y0 = rig.target.yaw; rig.orbitEnd(vx, 0); run(rig, 3); return (rig.state.yaw - y0) / DEG; };
  const fast = coast(-20000);
  assert.ok(fast > 38 && fast <= 40 + 1e-6, 'capped: ' + fast);
  const mid = coast(-300); // 84 deg/s * 0.12 / ln 2 = 14.5 degrees
  assert.ok(Math.abs(mid - 300 * 0.28 * 0.12 / Math.LN2) < 1.5, 'mid ' + mid);
  assert.ok(Math.abs(coast(-50)) < 1e-6, 'slow release just stops');
  assert.ok(coast(20000) < -38, 'and the other way');
  const { rig } = make(); rig.orbitBy(-10, 0, 'touch'); rig.orbitEnd(-3000, 0);
  assert.equal(rig.isUserActive, true);
  run(rig, 3);
  assert.equal(rig.isUserActive, false);
});

test('inertia cannot push the yaw past the limits', () => {
  const { rig } = make();
  for (let i = 0; i < 12; i++) { rig.orbitBy(-30, 0, 'touch'); rig.update(1 / 60); }
  rig.orbitEnd(-20000, 0);
  for (let i = 0; i < 300; i++) { rig.update(1 / 60); assert.ok(rig.state.yaw <= (125 + 12) * DEG + 1e-9); }
  assert.ok(Math.abs(rig.state.yaw - 125 * DEG) < 1e-3);
});

test('home: PLAY, home yaw, pitch offset 0, follow off, 600 ms', () => {
  const { rig, vp } = make();
  rig.orbitBy(200, 40, 'touch'); rig.orbitEnd(0, 0); rig.zoomBy(0.3, 100, 300); rig.follow(() => ({ x: 1, z: 1 })); run(rig, 1);
  rig.home();
  assert.equal(rig.state.follow, false);
  run(rig, 0.3);
  assert.ok(Math.abs(rig.state.yaw - 25 * DEG) > 1 * DEG, 'still on its way at 300 ms');
  run(rig, 0.31);
  assert.ok(Math.abs(rig.state.yaw - 25 * DEG) < 1e-9 && rig.state.z === rig.stops.zPlay && rig.state.pitchOffset === 0);
  assertFramed(rig, vp, boxPoints(), 'PLAY after home');
  assert.equal(rig.isMoving, false);
});

test('rotateStep: 30 degrees per tap over 350 ms, taps accumulate, clamped to the limits', () => {
  const { rig } = make();
  rig.rotateStep(1); run(rig, 0.36);
  assert.ok(Math.abs(rig.state.yaw - 55 * DEG) < 1e-9);
  rig.rotateStep(-1); rig.rotateStep(-1); run(rig, 0.1); rig.rotateStep(-1); run(rig, 0.36);
  assert.ok(Math.abs(rig.state.yaw - (55 - 90) * DEG) < 1e-9, 'three taps = 90 degrees: ' + rig.state.yaw / DEG);
  for (let i = 0; i < 10; i++) rig.rotateStep(1);
  run(rig, 0.4);
  assert.ok(Math.abs(rig.state.yaw - 125 * DEG) < 1e-9);
  rig.rotateStep(0); rig.rotateStep(NaN);
});

test('follow tracks a moving point; glideTo and goToStop arrive on time', () => {
  const { rig } = make();
  let t = 0;
  rig.follow(() => ({ x: Math.sin(t) * 1.2, z: 0.3 }));
  assert.equal(rig.state.follow, true);
  for (let i = 0; i < 600; i++) { t += 1 / 60; rig.update(1 / 60); }
  assert.ok(Math.abs(rig.state.focus.x - Math.sin(t) * 1.2) < 0.6);
  rig.follow(() => { throw new Error('gone'); }); rig.update(1 / 60);
  rig.follow(() => null); rig.update(1 / 60);
  rig.follow(null);
  assert.equal(rig.state.follow, false);
  rig.glideTo({ x: -1, z: 0.5 }, { stop: 'close', duration: 450 });
  run(rig, 0.2); assert.ok(rig.state.z < 1);
  run(rig, 0.26);
  assert.ok(rig.state.z === 1 && Math.abs(rig.state.focus.x + 1) < 1e-9 && Math.abs(rig.state.focus.z - 0.5) < 1e-9);
  rig.goToStop('play', null, { duration: 700 }); run(rig, 0.71);
  assert.equal(rig.state.z, rig.stops.zPlay);
  rig.goToStop('nowhere'); rig.glideTo(null); rig.glideTo({ x: NaN, z: 0 });
  assert.equal(rig.isMoving, false);
});

test('user input takes over from a glide without a jump', () => {
  const { rig } = make();
  rig.rotateStep(1); run(rig, 0.15);
  const mid = rig.state.yaw;
  rig.orbitBy(0, 0, 'touch'); rig.update(1 / 60);
  assert.ok(Math.abs(rig.state.yaw - mid) < 1e-6, 'the tween stops where it is');
});

test('idle sway: starts after 12 s, stays within +-6 degrees, stops on any input, off in reduced motion', () => {
  const { rig } = make();
  run(rig, 11.9);
  assert.equal(rig.state.sway, 0);
  let peak = 0;
  for (let i = 0; i < 60 * 40; i++) { rig.update(1 / 60); peak = Math.max(peak, Math.abs(rig.state.sway)); }
  assert.ok(peak > 5 * DEG && peak <= 6 * DEG + 1e-9, 'peak ' + peak / DEG);
  assert.ok(Math.abs(rig.state.yaw - 25 * DEG) < 1e-9, 'sway is an overlay: state.yaw does not move');
  rig.zoomBy(0.01, 200, 300); run(rig, 1.5);
  assert.equal(rig.state.sway, 0);
  const off = make().rig; off.setIdleSway(false); run(off, 30); assert.equal(off.state.sway, 0);
  const red = make().rig; red.setReducedMotion(true); run(red, 30); assert.equal(red.state.sway, 0);
  const poked = make().rig; for (let i = 0; i < 30; i++) { run(poked, 1); poked.poke(); } assert.equal(poked.state.sway, 0);
});

test('reduced motion: glides become cuts and there is no inertia', () => {
  const { rig } = make();
  rig.setReducedMotion(true);
  assert.equal(rig.reducedMotion, true);
  rig.orbitBy(100, 0, 'mouse'); rig.orbitEnd(5000, 0); run(rig, 2);
  assert.ok(Math.abs((rig.state.yaw - 25 * DEG) / DEG + 22) < 1e-3, 'no coasting ' + rig.state.yaw / DEG);
  rig.goToStop('close', { x: 1, z: 1 });
  assert.equal(rig.state.z, 1); assert.equal(rig.state.focus.x, 1);
  rig.rotateStep(1);
  assert.ok(Math.abs((rig.state.yaw - 25 * DEG) / DEG - 8) < 1e-3);
  rig.home();
  assert.ok(Math.abs(rig.state.yaw - 25 * DEG) < 1e-12 && rig.state.z === rig.stops.zPlay);
});

test('wall fade: walls between the camera and the room are cut away, by facing angle', () => {
  const { rig } = make();
  assert.deepEqual({ ...rig.wallFade }, { back: 1, left: 1, front: 0, right: 0 });
  rig.orbitBy(25 / 0.28, 0, 'touch'); rig.orbitEnd(0, 0); run(rig, 2); // yaw 0: looking straight at the back wall
  assert.ok(rig.wallFade.left === 1 && rig.wallFade.right === 1 && rig.wallFade.back === 1 && rig.wallFade.front === 0);
  rig.orbitBy(100 / 0.28, 0, 'touch'); rig.orbitEnd(0, 0); run(rig, 2); // 100 degrees left of home: looking in from the left side
  assert.ok(rig.wallFade.left === 0 && rig.wallFade.right === 1 && rig.wallFade.back === 1 && rig.wallFade.front > 0 && rig.wallFade.front < 1, JSON.stringify(rig.wallFade));
  const seen = new Set();
  const r2 = make().rig;
  for (let i = 0; i < 400; i++) { r2.orbitBy(-2, 0, 'touch'); r2.update(1 / 60); for (const k of ['back', 'left', 'front', 'right']) { const v = r2.wallFade[k]; assert.ok(v >= 0 && v <= 1); if (v > 0 && v < 1) seen.add(k); } }
  assert.ok(seen.size >= 2, 'walls fade gradually rather than popping');
});

test('resize keeps the stop: PLAY stays PLAY, ROOM stays ROOM; the camera follows the new viewport', () => {
  const { rig, camera } = make();
  rig.resize(1280, 800, VIEWPORTS[3].insets);
  assert.equal(rig.state.z, rig.stops.zPlay);
  assert.equal(camera.fov, 30); assert.ok(Math.abs(camera.aspect - 1.6) < 1e-12);
  assertFramed(rig, VIEWPORTS[3], boxPoints(), 'PLAY after resize');
  rig.goToStop('room', null, { duration: 0 }); rig.update(0);
  rig.resize(360, 640, PHONE);
  assert.equal(rig.state.z, 0);
  assertFramed(rig, VIEWPORTS[1], roomPoints(), 'ROOM after resize', false);
  assert.equal(camera.fov, 50);
});

test('no NaN at extreme inputs', () => {
  const { rig, camera } = make();
  const junk = [NaN, Infinity, -Infinity, 0, -1, 1e12, -1e12, 1e-12, undefined, null, 'x'];
  for (const a of junk) for (const b of junk) {
    rig.resize(a, b, { top: a, bottom: b, left: b, right: a });
    rig.orbitBy(a, b, 'touch'); rig.orbitEnd(a, b); rig.zoomBy(a, b, a); rig.pinchBy(a, a, b); rig.update(a); rig.update(1 / 60);
    rig.rotateStep(a); rig.glideTo({ x: a, z: b }, { duration: b }); rig.goToStop('close', { x: a, z: b }, { duration: a });
    rig.follow(() => ({ x: a, z: b })); rig.update(1 / 60); rig.follow(null);
    rig.floorPoint(a, b); rig.screenRay(a, b, {}, {});
    const s = rig.state;
    assert.ok([s.yaw, s.z, s.pitchOffset, s.focus.x, s.focus.z, s.pitch, s.dist, s.target.x, s.target.y, s.target.z].every(Number.isFinite), `state after ${a}, ${b}: ${JSON.stringify(s)}`);
    assert.ok(finiteCam(camera), `camera after ${a}, ${b}`);
    assert.ok(Object.values(rig.wallFade).every(Number.isFinite));
    assert.ok(Number.isFinite(rig.stops.room.dist) && Number.isFinite(rig.stops.play.dist) && Number.isFinite(rig.stops.close.dist) && Number.isFinite(rig.stops.zPlay));
  }
  rig.resize(400, 700, PHONE); rig.home(); run(rig, 2);
  assertFramed(rig, VIEWPORTS[0], boxPoints(), 'recovers to a sane PLAY');
  for (const [w, h] of [[1, 1], [50, 2000], [4000, 60], [320, 200]]) {
    rig.resize(w, h, { top: 500, bottom: 500, left: 500, right: 500 });
    const s = rig.stops;
    assert.ok(s.room.dist > s.play.dist && s.play.dist > s.close.dist && s.close.dist > 0, `${w}x${h}: ${JSON.stringify(s)}`);
  }
  assert.throws(() => createCameraRig({}), /camera/);
});

test('a fixed sequence of calls is deterministic', () => {
  const script = (rig) => {
    const log = [];
    const snap = () => log.push(JSON.stringify(rig.state) + JSON.stringify(rig.wallFade));
    for (let i = 0; i < 400; i++) {
      if (i % 7 === 0) rig.orbitBy(Math.sin(i) * 30, Math.cos(i * 1.3) * 12, i % 2 ? 'touch' : 'mouse');
      if (i % 31 === 0) rig.orbitEnd(Math.sin(i * 0.7) * 2500, 0);
      if (i % 11 === 0) rig.zoomBy(Math.sin(i * 0.37) * 0.12, 200 + Math.sin(i) * 150, 350 + Math.cos(i) * 200);
      if (i % 53 === 0) rig.pinchBy(1 + Math.sin(i) * 0.1, 200, 300);
      if (i === 120) rig.rotateStep(1);
      if (i === 200) rig.glideTo({ x: 1, z: -1 }, { stop: 'close' });
      if (i === 260) rig.resize(700, 360, PHONE);
      if (i === 300) rig.home();
      rig.update(i % 5 === 0 ? 1 / 30 : 1 / 60);
      snap();
    }
    return log;
  };
  const a = script(make().rig), b = script(make().rig);
  assert.deepEqual(a, b);
  assert.ok(new Set(a).size > 300, 'and it actually moved');
});

test('constants match the reference', () => {
  assert.equal(CAMERA.HALF_LIFE_HELD, 0.06); assert.equal(CAMERA.HALF_LIFE_GLIDE, 0.22); assert.equal(CAMERA.INERTIA_HALF_LIFE, 0.12);
  assert.ok(Math.abs(CAMERA.YAW_RANGE - 100 * DEG) < 1e-12 && Math.abs(CAMERA.YAW_BAND - 12 * DEG) < 1e-12);
  assert.equal(CAMERA.Z_BAND, 0.08); assert.equal(CAMERA.HOME_MS, 600); assert.equal(CAMERA.ROTATE_MS, 350);
  assert.equal(CAMERA.SWAY_AFTER, 12); assert.equal(CAMERA.SWAY_PERIOD, 24);
});

test('review: a glide to CLOSE picks a yaw from which nothing stands between the camera and the cat', () => {
  // a "sofa": the view is blocked whenever the camera would sit on the +x side of the focus
  const blockedFrom = (cam, focus) => cam.x > focus.x + 0.2;
  const point = { x: 0.2, y: 0, z: 0.4 };
  const camAt = (rig) => {
    const st = rig.state;
    return { x: st.target.x + st.dist * Math.cos(st.pitch) * Math.sin(st.yaw), z: st.target.z + st.dist * Math.cos(st.pitch) * Math.cos(st.yaw) };
  };
  // without an occluder the glide keeps the yaw the player chose
  const a = make(VIEWPORTS[3]);
  a.rig.rotateStep(1); a.rig.rotateStep(1);
  run(a.rig, 1);
  const yaw0 = a.rig.state.yaw;
  assert.ok(blockedFrom(camAt(a.rig), point), 'the test starts from the blocked side');
  a.rig.glideTo(point, { stop: 'close' });
  run(a.rig, 2);
  assert.ok(Math.abs(a.rig.state.yaw - yaw0) < 1e-6);
  // with one, it ends up on a clear side, by the smallest turn that does it
  const b = make(VIEWPORTS[3]);
  b.rig.setOccluder(blockedFrom);
  b.rig.rotateStep(1); b.rig.rotateStep(1);
  run(b.rig, 1);
  b.rig.glideTo(point, { stop: 'close' });
  run(b.rig, 2);
  assert.equal(blockedFrom(camAt(b.rig), point), false, 'the camera is left looking at the back of the sofa');
  assert.ok(Math.abs(b.rig.state.yaw - yaw0) > 0.1 && Math.abs(b.rig.state.yaw - yaw0) < Math.PI, 'it turned, and not right round');
  // a clear view is left alone
  const c = make(VIEWPORTS[3]);
  c.rig.setOccluder(() => false);
  c.rig.rotateStep(1);
  run(c.rig, 1);
  const yaw1 = c.rig.state.yaw;
  c.rig.glideTo(point, { stop: 'close' });
  run(c.rig, 2);
  assert.ok(Math.abs(c.rig.state.yaw - yaw1) < 1e-6);
});
