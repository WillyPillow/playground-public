// Camera-fit maths for the diorama: how big is a cat on screen at the "whole room" view,
// for the draft room (7 x 6 m) vs a smaller one, on a 400px phone and on desktop?
// Orbit camera: target T, yaw (about Y), pitch (elevation above horizon), distance d, vertical fov.

const rad = d => d * Math.PI / 180;

function project(p, cam) {
  // camera basis from orbit params
  const { T, yaw, pitch, d, fovY, w, h, offY = 0 } = cam;
  const cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
  const C = [T[0] + d * cp * sy, T[1] + d * sp, T[2] + d * cp * cy];
  const f = [-(cp * sy), -sp, -(cp * cy)];              // forward
  const r = [cy, 0, -sy];                                // right  (f x up, normalised)
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]; // r x f
  const v = [p[0] - C[0], p[1] - C[1], p[2] - C[2]];
  const z = v[0] * f[0] + v[1] * f[1] + v[2] * f[2];
  const x = v[0] * r[0] + v[1] * r[1] + v[2] * r[2];
  const y = v[0] * u[0] + v[1] * u[1] + v[2] * u[2];
  const t = Math.tan(fovY / 2);
  const ndcX = x / (z * t * (w / h)), ndcY = y / (z * t);
  return { x: w / 2 + ndcX * w / 2, y: h / 2 - ndcY * h / 2 + offY, z };
}

function fits(points, cam, safe) {
  for (const p of points) {
    const s = project(p, cam);
    if (s.z <= 0.1) return false;
    if (s.x < safe.l || s.x > cam.w - safe.r || s.y < safe.t || s.y > cam.h - safe.b) return false;
  }
  return true;
}

function fitDistance(points, cam, safe) {
  let lo = 0.5, hi = 200;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (fits(points, { ...cam, d: mid }, safe)) hi = mid; else lo = mid; }
  return hi;
}

// pixels per metre for a segment lying on the floor at point P, along screen-horizontal
function pxPerMetre(P, cam) {
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
  const a = project([P[0] - 0.5 * cy, P[1], P[2] + 0.5 * sy], cam), b = project([P[0] + 0.5 * cy, P[1], P[2] - 0.5 * sy], cam);
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function roomPoints(W, D, yaw, wallH = 2.6, propH = 1.9) {
  // floor corners + prop-height box + tops of the two walls that are farthest from the camera
  const pts = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { pts.push([sx * W / 2, 0, sz * D / 2]); pts.push([sx * W / 2 * 0.8, propH, sz * D / 2 * 0.8]); }
  // back walls: those whose outward normal points away from camera (camera is at +sin(yaw), +cos(yaw))
  const cx = Math.sin(yaw), cz = Math.cos(yaw);
  if (cz > 0.05) { pts.push([-W / 2, wallH, -D / 2], [W / 2, wallH, -D / 2]); } else if (cz < -0.05) { pts.push([-W / 2, wallH, D / 2], [W / 2, wallH, D / 2]); }
  if (cx > 0.05) { pts.push([-W / 2, wallH, -D / 2], [-W / 2, wallH, D / 2]); } else if (cx < -0.05) { pts.push([W / 2, wallH, -D / 2], [W / 2, wallH, D / 2]); }
  return pts;
}

const viewports = [
  { name: 'phone 400x700', w: 400, h: 700, safe: { l: 8, r: 8, t: 64, b: 96 } },
  { name: 'phone 400x560', w: 400, h: 560, safe: { l: 8, r: 8, t: 64, b: 96 } },
  { name: 'desktop 1280x800', w: 1280, h: 800, safe: { l: 16, r: 16, t: 72, b: 96 } },
  { name: 'desktop 1920x1080', w: 1920, h: 1080, safe: { l: 16, r: 16, t: 72, b: 96 } },
];
const rooms = [
  { name: 'draft 7.0 x 6.0', W: 7, D: 6 },
  { name: 'small 5.2 x 4.4', W: 5.2, D: 4.4 },
];
const CAT = { real: { body: 0.46, head: 0.115 }, chunky: { body: 0.60, head: 0.19 } };

const fmt = (n, d = 0) => n.toFixed(d).padStart(6);
console.log('WHOLE-ROOM FIT (pitch 35deg, target = floor centre raised 0.6 m). px sizes are at the room centre.');
console.log('viewport          room             yaw   fovY   fitDist  px/m  realBody realHead chunkyBody chunkyHead  backRow/frontRow px/m');
for (const vp of viewports) for (const room of rooms) for (const yawDeg of [0, 35]) {
  const portrait = vp.w < vp.h;
  // keep horizontal fov >= ~32deg in portrait by widening vertical fov, cap at 50
  const fovYdeg = portrait ? Math.min(50, 2 * Math.atan(Math.tan(rad(16)) / (vp.w / vp.h)) * 180 / Math.PI) : 30;
  const cam = { T: [0, 0.6, 0], yaw: rad(yawDeg), pitch: rad(35), fovY: rad(fovYdeg), w: vp.w, h: vp.h, offY: (vp.safe.t - vp.safe.b) / 2 };
  const pts = roomPoints(room.W, room.D, cam.yaw);
  const d = fitDistance(pts, cam, vp.safe);
  const c = { ...cam, d };
  const ppm = pxPerMetre([0, 0, 0], c);
  const back = pxPerMetre([-Math.sin(cam.yaw) * room.D * 0.4, 0, -Math.cos(cam.yaw) * room.D * 0.4], c);
  const front = pxPerMetre([Math.sin(cam.yaw) * room.D * 0.4, 0, Math.cos(cam.yaw) * room.D * 0.4], c);
  console.log(vp.name.padEnd(17), room.name.padEnd(16), fmt(yawDeg), fmt(fovYdeg, 1), fmt(d, 2), fmt(ppm), fmt(ppm * CAT.real.body), fmt(ppm * CAT.real.head, 1), fmt(ppm * CAT.chunky.body), fmt(ppm * CAT.chunky.head, 1), '   ', fmt(back), '/', fmt(front), ' ratio', (back / front).toFixed(2));
}

console.log('\nEFFECT OF FOV ON DEPTH CONSISTENCY (desktop 1280x800, small room, yaw 35): back-row vs front-row size ratio');
for (const fovYdeg of [25, 30, 40, 50, 60]) {
  const vp = viewports[2], room = rooms[1];
  const cam = { T: [0, 0.6, 0], yaw: rad(35), pitch: rad(35), fovY: rad(fovYdeg), w: vp.w, h: vp.h, offY: (vp.safe.t - vp.safe.b) / 2 };
  const d = fitDistance(roomPoints(room.W, room.D, cam.yaw), cam, vp.safe);
  const c = { ...cam, d };
  const back = pxPerMetre([-Math.sin(cam.yaw) * room.D * 0.4, 0, -Math.cos(cam.yaw) * room.D * 0.4], c);
  const front = pxPerMetre([Math.sin(cam.yaw) * room.D * 0.4, 0, Math.cos(cam.yaw) * room.D * 0.4], c);
  console.log('  fovY', fovYdeg, ' fitDist', d.toFixed(2), ' back', back.toFixed(0), 'front', front.toFixed(0), 'ratio', (back / front).toFixed(2));
}

console.log('\nPLAY-AREA FRAMING on phone (fit only the rug: 3.0 x 2.4 m, height 1.0 m) and CLOSE-UP (pet focus)');
for (const vp of viewports.slice(0, 2)) for (const pitchDeg of [35, 45]) {
  const fovYdeg = Math.min(50, 2 * Math.atan(Math.tan(rad(16)) / (vp.w / vp.h)) * 180 / Math.PI);
  const cam = { T: [0, 0.3, 0], yaw: 0, pitch: rad(pitchDeg), fovY: rad(fovYdeg), w: vp.w, h: vp.h, offY: (vp.safe.t - vp.safe.b) / 2 };
  const pts = []; for (const sx of [-1, 1]) for (const sz of [-1, 1]) { pts.push([sx * 1.5, 0, sz * 1.2]); pts.push([sx * 1.5, 1.0, sz * 1.2]); }
  const d = fitDistance(pts, cam, vp.safe);
  const ppm = pxPerMetre([0, 0, 0], { ...cam, d });
  console.log(' ', vp.name, 'pitch', pitchDeg, 'fovY', fovYdeg.toFixed(1), 'playDist', d.toFixed(2), 'px/m', ppm.toFixed(0), 'chunky body', (ppm * 0.6).toFixed(0), 'head', (ppm * 0.19).toFixed(0), '| real body', (ppm * 0.46).toFixed(0), 'head', (ppm * 0.115).toFixed(0));
}
console.log('\nDISTANCE NEEDED so a chunky cat (0.60 m) spans a target width on screen');
for (const vp of viewports) {
  const portrait = vp.w < vp.h;
  const fovYdeg = portrait ? Math.min(50, 2 * Math.atan(Math.tan(rad(16)) / (vp.w / vp.h)) * 180 / Math.PI) : 30;
  for (const frac of [0.35, 0.45]) {
    const targetPx = frac * Math.min(vp.w, vp.h);
    // px/m at target = (h/2) / (d * tan(fov/2))
    const d = (vp.h / 2) / (Math.tan(rad(fovYdeg) / 2) * (targetPx / 0.6));
    console.log(' ', vp.name.padEnd(18), 'cat spans', (frac * 100) + '% of short side =', targetPx.toFixed(0), 'px  -> distance', d.toFixed(2), 'm', ' (head', (targetPx / 0.6 * 0.19).toFixed(0), 'px)');
  }
}

// ---------------- final table: three zoom stops for the recommended room (5.2 x 4.4 m), chunky cat 0.60 m ----------------
console.log('\nTHREE ZOOM STOPS, room 5.2 x 4.4 m, rug 2.8 x 2.0 m, chunky cat 0.60 m body / 0.19 m head');
console.log('viewport            fovY   | ROOM  dist  pitch  cat(px) | PLAY  dist  pitch  cat(px) head | CLOSE dist  pitch  cat(px) head |  zoom range  notches');
for (const vp of viewports) {
  const S = Math.min(vp.w, vp.h), aspect = vp.w / vp.h;
  const fovYdeg = Math.max(30, Math.min(50, 2 * Math.atan(Math.tan(rad(16)) / aspect) * 180 / Math.PI));
  const base = { yaw: rad(25), fovY: rad(fovYdeg), w: vp.w, h: vp.h, offY: (vp.safe.t - vp.safe.b) / 2 };
  // ROOM: everything, pitch 44
  const camR = { ...base, T: [0, 0.6, 0], pitch: rad(44) };
  const dR = fitDistance(roomPoints(5.2, 4.4, camR.yaw), camR, vp.safe);
  const ppmR = pxPerMetre([0, 0, 0], { ...camR, d: dR });
  // PLAY: rug + 1 m of height, pitch 34
  const camP = { ...base, T: [0, 0.3, 0], pitch: rad(34) };
  const rug = []; for (const sx of [-1, 1]) for (const sz of [-1, 1]) { rug.push([sx * 1.4, 0, sz * 1.0]); rug.push([sx * 1.4, 1.0, sz * 1.0]); }
  const dP = fitDistance(rug, camP, vp.safe);
  const ppmP = pxPerMetre([0, 0, 0], { ...camP, d: dP });
  // CLOSE: cat body spans 38% of the short side (clamped 130..220 px), pitch 22
  const target = Math.max(130, Math.min(220, 0.38 * S));
  const dC = (vp.h / 2) / (Math.tan(rad(fovYdeg) / 2) * (target / 0.6));
  console.log(vp.name.padEnd(19), fovYdeg.toFixed(1).padStart(5), '  |      ', dR.toFixed(1).padStart(5), '  44  ', (ppmR * 0.6).toFixed(0).padStart(5), '   |      ', dP.toFixed(1).padStart(5), '  34  ', (ppmP * 0.6).toFixed(0).padStart(5), (ppmP * 0.19).toFixed(0).padStart(5), ' |      ', dC.toFixed(2).padStart(5), '  22  ', target.toFixed(0).padStart(5), (target / 0.6 * 0.19).toFixed(0).padStart(5), ' |   x' + (dR / dC).toFixed(1), '     ', (Math.log(dR / dC) / 0.12 / Math.log(dR / dC) ).toFixed(1));
}
