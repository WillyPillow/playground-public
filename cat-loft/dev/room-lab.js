// Room Lab: one deterministic frame of the loft so the room can be judged from screenshots.
//   dev/room-lab.html?mode=day|evening&cam=play|room|close|top|front|back|<furniture id>&debug=1
//                    &quality=high|medium|low&fade=front,right&bird=0|1&birdT=2.7&cats=0|1&live=1
//   top and front are orthographic (plan and elevation) so the debug overlay can be checked exactly.
//   fade lists the walls to hide; "front:0.4" sets a partial fade.
import * as THREE from 'three';
import { Sim } from '../src/sim/sim.js';
import { makeGenome } from '../src/sim/cats/coats.js';
import { defaultPose } from '../src/sim/types.js';
import { createRenderer } from '../src/view/stage.js';
import { createCatBody } from '../src/view/cat/body.js';
import { createRoomView } from '../src/view/room.js';

const params = new URLSearchParams(location.search);
const mode = params.get('mode') === 'evening' ? 'evening' : 'day';
const camName = params.get('cam') ?? 'play';
const quality = params.get('quality') ?? 'high';
const debug = params.get('debug') === '1';
const fadeList = (params.get('fade') ?? (camName === 'back' ? 'back,left' : camName === 'top' ? '' : 'front,right')).split(',');
const wallFade = { back: 1, left: 1, front: 1, right: 1 };
for (const entry of fadeList) {
  const [w, v] = entry.split(':');
  if (w in wallFade) wallFade[w] = v === undefined ? 0 : Number(v);
}

const canvas = document.getElementById('c');
const renderer = createRenderer({ canvas, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
const scene = new THREE.Scene();
scene.background = new THREE.Color();

const sim = new Sim({ seed: 7 });
sim.env.mode = mode;
const layout = sim.world.layout;
const view = createRoomView({ layout, mode, quality, debug });
scene.add(view.group);

// placeholder cats for scale: the sim's own, plus one each on the sofa, the cat tree and in the box
const cats = [];
const addCat = (genome, x, y, z, yaw, posture) => {
  const body = createCatBody(genome);
  body.root.position.set(x, y, z);
  body.root.rotation.y = yaw;
  body.root.traverse((o) => {
    if (o.isMesh) o.receiveShadow = true;
  });
  scene.add(body.root);
  const pose = defaultPose();
  pose.posture = posture;
  cats.push({ body, pose });
};
if (params.get('cats') !== '0') {
  for (const cat of sim.cats) addCat(cat.genome, cat.pos.x, cat.pos.y, cat.pos.z, cat.yaw, cat.posture);
  const centre = (id) => {
    const s = layout.surfaces.find((q) => q.id === id);
    return s ? { x: (s.minX + s.maxX) / 2, y: s.y, z: (s.minZ + s.maxZ) / 2 } : null;
  };
  const extras = [
    ['sofa.seat', 'gingerTabby', 1.2, 'sit'],
    ['catTree.top', 'tuxedo', 0.6, 'loaf'],
    ['box.floor', 'blueGrey', 0.7, 'sit'],
  ];
  extras.forEach(([id, coat, yaw, posture], i) => {
    const p = centre(id);
    if (p) addCat(makeGenome({ id: `x${i}`, name: coat, seed: 30 + i, coat }), p.x, p.y, p.z, yaw, posture);
  });
}

// ------------------------------------------------------------------------------------------- camera
const ortho = camName === 'top' || camName === 'front';
const camera = ortho ? new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 60) : new THREE.PerspectiveCamera(30, 1, 0.1, 60);
const orbit = (tx, ty, tz, dist, yawDeg = 35, pitchDeg = 34) => {
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;
  camera.position.set(tx + dist * Math.sin(yaw) * Math.cos(pitch), ty + dist * Math.sin(pitch), tz + dist * Math.cos(yaw) * Math.cos(pitch));
  camera.lookAt(tx, ty, tz);
};
const rug = layout.rug ?? { minX: -1, maxX: 1, minZ: -1, maxZ: 1 };
const rx = (rug.minX + rug.maxX) / 2;
const rz = (rug.minZ + rug.maxZ) / 2;
const piece = layout.furniture.find((f) => f.id === camName);
if (piece) {
  const size = Math.max(piece.w, piece.d, piece.h);
  orbit(piece.x, (piece.y || 0) + piece.h * 0.45, piece.z, Math.max(2.2, size * 2.6 + 1.2), 32, 26);
} else if (camName === 'room') orbit(0, 0.75, -0.1, 10.5);
else if (camName === 'close') orbit(rx - 0.4, 0.25, rz, 3.6, 30, 24);
else if (camName === 'top') orbit(0, 0, 0, 12.5, 0, 89.99);
else if (camName === 'front') orbit(0, 1.3, 0, 12.5, 0, 0);
else if (camName === 'back') orbit(0, 0.6, 0, 10.5, 215, 34);
else orbit(rx, 0.2, rz, 6.4);

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  if (ortho) {
    const half = camName === 'top' ? 2.9 : 1.75; // metres from the centre to the top edge of the picture
    camera.top = half;
    camera.bottom = -half;
    camera.right = (half * w) / h;
    camera.left = -camera.right;
  } else camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
resize();
window.addEventListener('resize', resize);

const birdOn = params.get('bird') !== '0';
const bird = { present: birdOn, pos: sim.bird.pos, t: Number(params.get('birdT') ?? 2.7) };
const env = { time: 0 };

function frame(dt, time) {
  env.time = time;
  for (const c of cats) c.body.update(dt, c.pose, env);
  view.update(dt, { time, camera, wallFade, bird, sunPatch: sim.world.sunPatch(view.mode) });
  scene.background.copy(view.background);
  renderer.render(scene, camera);
}

view.setMode(mode, { immediate: true });
for (let i = 0; i < 30; i++) frame(1 / 30, i / 30);
// the budget is for the room alone: measure one frame without the cats, then draw the real one
for (const c of cats) c.body.root.visible = false;
frame(0, 1);
const roomOnly = { drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
for (const c of cats) c.body.root.visible = true;
frame(1 / 60, 1);
window.__lab = { ...roomOnly, withCats: { drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles }, view, sim, scene, camera, renderer };
document.getElementById('stats').textContent = `${mode} / ${camName} / ${quality}   room: ${roomOnly.drawCalls} calls, ${roomOnly.triangles} tris`;
window.__ready = true;

if (params.get('live') === '1') {
  // press E to switch between day and evening
  let last = performance.now();
  let m = mode;
  window.addEventListener('keydown', (e) => {
    if (e.key === 'e') view.setMode((m = m === 'day' ? 'evening' : 'day'));
  });
  const loop = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    bird.t += dt;
    frame(dt, now / 1000);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
