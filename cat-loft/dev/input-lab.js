// Input lab: the real gesture arbiter and camera rig on a stand-in room, for trying them by hand and for the
// headless checks in tools/input-lab-check.mjs.
//
//   /dev/input-lab.html[?claim=hand|immediate|press|taps|none][&hud=0][&stop=room|play|close][&reduced=1][&lite=1]
//   lite=1 turns shadows and antialiasing off and renders at 1x, so software WebGL keeps a usable frame rate.
//
// window.__lab exposes { rig, gestures, events, counts, state(), clear(), setClaim(mode), stop(name), pause(), step(),
// setRendering(), project(), floorPoint(), insets, cats }.
import * as THREE from 'three';
import { createRenderer, addStudioLights } from '../src/view/stage.js';
import { createGestures } from '../src/input/gestures.js';
import { createCameraRig } from '../src/view/cameraRig.js';

const params = new URLSearchParams(location.search);
const ROOM = { width: 5.2, depth: 4.4, height: 2.6 };
const PLAY_BOX = { cx: 0.15, cz: 0.35, width: 2.8, depth: 2.0, height: 1.0 };
const CAT_LENGTH = 0.6;
const showHud = params.get('hud') !== '0';
const lite = params.get('lite') === '1';

const canvas = document.getElementById('c');
const renderer = createRenderer({ canvas, preserveDrawingBuffer: true, shadows: !lite, antialias: !lite });
const scene = new THREE.Scene();
scene.background = new THREE.Color('#e9e1d6');
addStudioLights(scene, { shadowArea: 4 });
const camera = new THREE.PerspectiveCamera();
const rig = createCameraRig({ camera, room: ROOM, playBox: PLAY_BOX });

// ---------------------------------------------------------------------------------------------- stand-in room
{
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.width, ROOM.depth), new THREE.MeshStandardMaterial({ color: '#d9b98f', roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  // 0.5 m grid, heavier lines every metre, through the room centre
  const pts = [], bold = [];
  const hw = ROOM.width / 2, hd = ROOM.depth / 2;
  for (let x = 0; x <= hw + 1e-6; x += 0.5) for (const s of x === 0 ? [1] : [-1, 1]) (Math.abs(x % 1) < 1e-6 ? bold : pts).push(s * x, 0.004, -hd, s * x, 0.004, hd);
  for (let z = 0; z <= hd + 1e-6; z += 0.5) for (const s of z === 0 ? [1] : [-1, 1]) (Math.abs(z % 1) < 1e-6 ? bold : pts).push(-hw, 0.004, s * z, hw, 0.004, s * z);
  const lines = (arr, color, opacity) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
  };
  scene.add(lines(pts, '#8a6f55', 0.35), lines(bold, '#6b523c', 0.6));
  const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(ROOM.width, 0.001, ROOM.depth)), new THREE.LineBasicMaterial({ color: '#4a382b' }));
  scene.add(edge);
  const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(PLAY_BOX.width, PLAY_BOX.height, PLAY_BOX.depth)), new THREE.LineBasicMaterial({ color: '#d2553f' }));
  box.position.set(PLAY_BOX.cx, PLAY_BOX.height / 2, PLAY_BOX.cz);
  scene.add(box);
}

const walls = {};
{
  const mk = (name, w, x, z, ry, color) => {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 1, transparent: true, side: THREE.DoubleSide });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, ROOM.height), mat);
    m.position.set(x, ROOM.height / 2, z);
    m.rotation.y = ry;
    m.receiveShadow = true;
    scene.add(m);
    walls[name] = m;
  };
  mk('back', ROOM.width, 0, -ROOM.depth / 2, 0, '#f3e6d3');
  mk('front', ROOM.width, 0, ROOM.depth / 2, Math.PI, '#ead9c2');
  mk('left', ROOM.depth, -ROOM.width / 2, 0, Math.PI / 2, '#efdfc9');
  mk('right', ROOM.depth, ROOM.width / 2, 0, -Math.PI / 2, '#e6d3ba');
}

// cat-sized capsules: 0.6 m long, lying on the floor
const cats = [];
{
  const spots = [[0.15, 0.35, 0.4, '#e08a3c'], [-1.0, -0.4, 1.9, '#3b3b44'], [1.2, 1.0, -0.8, '#f4efe6'], [-1.9, 1.6, 0.2, '#8d8f98'], [2.0, -1.7, 2.6, '#b5651d'], [-0.3, -1.8, 1.2, '#c9a27a']];
  const r = 0.13;
  const geo = new THREE.CapsuleGeometry(r, CAT_LENGTH - 2 * r, 6, 14);
  geo.rotateX(Math.PI / 2); // long axis along +Z, like a cat facing +Z
  spots.forEach(([x, z, yaw, color], i) => {
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.8 }));
    m.position.set(x, r, z);
    m.rotation.y = yaw;
    m.castShadow = true;
    scene.add(m);
    cats.push({ id: 'cat' + i, x, z, yaw, mesh: m });
  });
}

const marker = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.25, 40), new THREE.MeshBasicMaterial({ color: '#d2553f', transparent: true, opacity: 0.9, depthTest: false }));
marker.rotation.x = -Math.PI / 2;
marker.visible = false;
marker.renderOrder = 10;
scene.add(marker);

// ---------------------------------------------------------------------------------------------- HUD mock
const hud = document.getElementById('hud');
const top = document.getElementById('top'), bottom = document.getElementById('bottom'), safeEl = document.getElementById('safe');
const logEl = document.getElementById('log'), statEl = document.getElementById('stat');
const insets = { top: 0, bottom: 0, left: 0, right: 0 };
if (!showHud) { top.style.display = bottom.style.display = safeEl.style.display = 'none'; }

let claimMode = params.get('claim') || 'hand';
const CLAIMS = [['hand', 'Hand'], ['immediate', 'Laser'], ['press', 'Throw'], ['taps', 'Treat']];
const button = (parent, label, fn, title) => {
  const b = document.createElement('button');
  b.textContent = label; b.title = title || label; b.setAttribute('aria-label', title || label);
  b.addEventListener('click', () => { fn(); rig.poke(); });
  parent.appendChild(b);
  return b;
};
const claimButtons = CLAIMS.map(([mode, label]) => { const b = button(bottom, label, () => setClaim(mode), label + ' (claim: ' + mode + ')'); b.dataset.mode = mode; return b; });
function setClaim(mode) {
  claimMode = mode;
  for (const b of claimButtons) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  gestures.cancelAll();
}
button(top, '⟲', () => rig.rotateStep(-1), 'Rotate left');
button(top, '⌂', () => rig.home(), 'Home view');
button(top, '⟳', () => rig.rotateStep(1), 'Rotate right');
for (const s of ['room', 'play', 'close']) button(top, s, () => rig.goToStop(s), 'Go to ' + s);

// ---------------------------------------------------------------------------------------------- picking and claims
const tmp = {};
/** Nearest capsule whose projected centre is within its on-screen half-length (floor: 24 px touch, 12 px mouse). */
function pickCat(x, y, pointerType) {
  let best = null, bestD = Infinity;
  for (const c of cats) {
    const p = rig.project({ x: c.x, y: 0.13, z: c.z }, tmp);
    if (!p.onScreen) continue;
    const radius = Math.max(pointerType === 'touch' ? 24 : 12, rig.pixelsPerMetre({ x: c.x, y: 0.13, z: c.z }) * CAT_LENGTH * 0.5);
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= radius && d < bestD) { best = c; bestD = d; }
  }
  return best;
}
function claim(x, y, pointerType) {
  if (claimMode === 'hand') return pickCat(x, y, pointerType) ? 'press' : 'none';
  return claimMode;
}

// ---------------------------------------------------------------------------------------------- wiring
const events = [];
const counts = {};
let lastLines = [];
const r1 = (n) => Math.round(n * 10) / 10;
function log(name, data, text) {
  events.push({ n: name, ...data });
  if (events.length > 2000) events.splice(0, 500);
  counts[name] = (counts[name] || 0) + 1;
  const line = name.padEnd(12) + ' ' + text;
  const prev = lastLines[lastLines.length - 1];
  if (prev && prev.name === name) { prev.line = line; prev.n++; } else lastLines.push({ name, line, n: 1 });
  if (lastLines.length > 8) lastLines = lastLines.slice(-8);
}
const lift = (e) => (e.pointerType === 'touch' && claimMode === 'immediate' ? 56 : 0); // design around the finger
function mark(e, on = true) {
  const p = on && rig.floorPoint(e.x, e.y - lift(e), tmp);
  marker.visible = !!p;
  if (p) marker.position.set(p.x, 0.01, p.z);
}
const toolText = (e) => `${e.pointerType} ${r1(e.x)},${r1(e.y)} v ${Math.round(e.vx)},${Math.round(e.vy)} ${e.claim}`;
const pickId = (e) => { const c = pickCat(e.x, e.y, e.pointerType); return c ? c.id : null; };

const gestures = createGestures({
  element: canvas,
  options: { claim },
  handlers: {
    toolDown: (e) => { mark(e); log('toolDown', { ...e, hit: pickId(e) }, toolText(e)); },
    toolMove: (e) => { mark(e); log('toolMove', e, toolText(e)); },
    toolUp: (e) => { mark(e, false); log('toolUp', e, toolText(e) + (Math.hypot(e.vx, e.vy) >= Math.max(300, 0.5 * Math.min(innerWidth, innerHeight)) ? ' FLICK' : ' drop')); },
    toolCancel: (e) => { mark(e, false); log('toolCancel', e, e.reason); },
    hover: (e) => { if (claimMode === 'immediate') mark(e); log('hover', e, `${r1(e.x)},${r1(e.y)}`); },
    tap: (e) => {
      const hit = pickId(e);
      log('tap', { ...e, hit }, `${r1(e.x)},${r1(e.y)} ${e.claim} ${hit || 'floor'}`);
    },
    doubleTap: (e) => {
      const c = pickCat(e.x, e.y, e.pointerType);
      log('doubleTap', { ...e, hit: c ? c.id : null }, c ? 'follow ' + c.id : 'floor');
      if (c) { rig.follow(() => c); rig.goToStop('close'); }
    },
    longPress: (e) => log('longPress', e, `${r1(e.x)},${r1(e.y)}`),
    longPressEnd: (e) => log('longPressEnd', e, e.reason),
    camOrbit: (dx, dy, pointerType) => { rig.orbitBy(dx, dy, pointerType); log('camOrbit', { dx, dy, pointerType }, `${r1(dx)},${r1(dy)} ${pointerType}`); },
    camOrbitEnd: (vx, vy) => { rig.orbitEnd(vx, vy); log('camOrbitEnd', { vx, vy }, `v ${Math.round(vx)},${Math.round(vy)}`); },
    camZoom: (z, cx, cy) => {
      if (z.ratio !== undefined) rig.pinchBy(z.ratio, cx, cy); else rig.zoomBy(z.deltaZ, cx, cy);
      log('camZoom', { ...z, cx, cy }, (z.ratio !== undefined ? 'ratio ' + z.ratio.toFixed(3) : 'dz ' + z.deltaZ.toFixed(3)) + ` at ${r1(cx)},${r1(cy)}`);
    },
    camHome: () => { rig.home(); log('camHome', {}, ''); },
  },
});
setClaim(claimMode);

const reduce = params.get('reduced') === '1' || matchMedia('(prefers-reduced-motion: reduce)').matches;
rig.setReducedMotion(reduce);

function layout() {
  const w = innerWidth, h = innerHeight;
  const phone = w < 700 || h < 500;
  insets.top = showHud ? (phone ? 56 : 64) : 0;
  insets.bottom = showHud ? (phone ? 96 : 88) : 0;
  top.style.height = insets.top + 'px'; bottom.style.height = insets.bottom + 'px';
  safeEl.style.cssText += `;left:8px;right:8px;top:${insets.top + 8}px;bottom:${insets.bottom + 8}px`;
  logEl.style.top = insets.top + 12 + 'px'; statEl.style.top = insets.top + 12 + 'px';
  renderer.setPixelRatio(lite ? 1 : Math.min(devicePixelRatio || 1, 2));
  renderer.setSize(w, h, false);
  rig.resize(w, h, insets);
}
new ResizeObserver(layout).observe(document.documentElement);
addEventListener('resize', layout);
layout();
if (params.get('stop')) { rig.goToStop(params.get('stop'), null, { duration: 0 }); rig.update(0); }

let frames = 0, last = performance.now(), paused = false, rendering = true;
function draw() {
  for (const k of Object.keys(walls)) {
    const a = rig.wallFade[k], m = walls[k];
    m.visible = a > 0.01; m.material.opacity = a; m.material.depthWrite = a > 0.99;
  }
  if (rendering) renderer.render(scene, camera);
  const s = rig.state, d = 180 / Math.PI;
  statEl.textContent = `yaw ${(s.yaw * d).toFixed(1)}  z ${s.z.toFixed(3)}\npitch ${(s.pitch * d).toFixed(1)}  dist ${s.dist.toFixed(2)}\nstops ${rig.stops.room.dist.toFixed(1)} / ${rig.stops.play.dist.toFixed(1)} / ${rig.stops.close.dist.toFixed(2)}  fov ${rig.stops.fovY.toFixed(1)}\n${gestures.state}${s.follow ? '  follow' : ''}${rig.isUserActive ? '  active' : ''}`;
  logEl.textContent = lastLines.map((l) => l.line + (l.n > 1 ? '  x' + l.n : '')).join('\n');
  logEl.style.display = lastLines.length ? '' : 'none';
}
function tick(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  if (!paused) rig.update(dt);
  draw();
  frames++;
  window.__ready = true;
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

window.__lab = {
  rig, gestures, events, counts, cats, insets, camera,
  get frames() { return frames; },
  get claimMode() { return claimMode; },
  setClaim,
  clear() { events.length = 0; for (const k of Object.keys(counts)) delete counts[k]; lastLines = []; },
  /** Jump to a stop with no animation (for screenshots). */
  stop(name, focus) { rig.goToStop(name, focus, { duration: 0 }); rig.update(0); draw(); },
  /** Freeze the automatic update so a check can step the rig by hand. */
  pause(on = true) { paused = !!on; },
  /** Skip the WebGL draw (the rig and the arbiter keep running): keeps input timing honest under software GL. */
  setRendering(on) { rendering = !!on; if (rendering) draw(); },
  step(n = 1, dt = 1 / 60) { for (let i = 0; i < n; i++) rig.update(dt); draw(); },
  state() {
    const s = rig.state;
    return { yaw: s.yaw, z: s.z, pitchOffset: s.pitchOffset, pitch: s.pitch, dist: s.dist, focus: { ...s.focus }, target: { ...s.target }, follow: s.follow, sway: s.sway,
      stops: JSON.parse(JSON.stringify(rig.stops)), wallFade: { ...rig.wallFade }, gesture: gestures.state, userActive: rig.isUserActive, moving: rig.isMoving, viewport: rig.viewport };
  },
  project(p) { const o = rig.project(p, {}); return { x: o.x, y: o.y, depth: o.depth, onScreen: o.onScreen }; },
  floorPoint(x, y) { const p = rig.floorPoint(x, y, {}); return p ? { x: p.x, y: p.y, z: p.z } : null; },
};
