// Camera rig for the loft diorama: yaw plus a zoom arc. No pan, no free pitch.
//
// State is { yaw, z, pitchOffset, focus, follow }. z runs 0 (ROOM: everything fits) .. zPlay (PLAY: the play
// box fits; the default) .. 1 (CLOSE: one cat spans 38 % of the short side). Distance, pitch and look-at target
// all follow z, so one number takes the player from "where is everybody" to "nose to nose".
// Formulas and constants: docs/design/controls-and-ux.md, recommendation 5 and appendix 5.
//
// The rig does its own projection maths (it never needs a renderer, and does not import three.js); it only
// writes position / orientation / fov / view offset into the PerspectiveCamera it is given, so three's own
// project(), Raycaster etc. agree with rig.project() and rig.screenRay().
//
// Conventions: metres, seconds, radians; +Y up, floor at y = 0. The camera sits at
//   target + dist * (cos pitch * sin yaw, sin pitch, cos pitch * cos yaw)
// so yaw 0 looks from +Z towards -Z. Walls: back = -Z, front = +Z, left = -X, right = +X.

import { clamp, clamp01, lerp, smoothstep, easeInOut, springStep, DEG } from '../core/math.js';

export const CAMERA = Object.freeze({
  HOME_YAW: 25 * DEG,
  YAW_RANGE: 100 * DEG, // each side of home; the walls fade by facing angle so this much is safe
  YAW_BAND: 12 * DEG, // rubber band past the limit
  Z_BAND: 0.08,
  Z_BAND_GAIN: 0.5, // zoom input counts half inside the rubber band
  PITCH_ROOM: 44 * DEG,
  PITCH_PLAY: 34 * DEG,
  PITCH_CLOSE: 22 * DEG,
  PITCH_OFFSET_MAX: 10 * DEG,
  ORBIT_TOUCH: 0.28 * DEG, // rad per px
  ORBIT_MOUSE: 0.22 * DEG,
  ORBIT_PITCH: 0.12 * DEG,
  FOV_LANDSCAPE: 30, // degrees
  FOV_MIN: 30,
  FOV_MAX: 50,
  FOV_HALF_H: 16, // portrait: keep the horizontal half-angle at 16 degrees
  HALF_LIFE_HELD: 0.06, // s, while a finger or button is down (and for rubber-band spring-back)
  HALF_LIFE_GLIDE: 0.22, // s, everything else
  HELD_LINGER: 0.3, // s after the last input during which the fast half-life still applies
  ZOOM_SETTLE: 0.15, // s without zoom input before z springs back inside 0..1
  INERTIA_HALF_LIFE: 0.12,
  INERTIA_MAX: 40 * DEG,
  INERTIA_MIN_SPEED: 20 * DEG, // rad/s; slower releases just stop
  SAFE_MARGIN: 8, // px added to every HUD inset when fitting
  ROOM_TARGET_Y: 0.6,
  FOCUS_Y: 0.25,
  FOCUS_MARGIN: 0.5, // focus stays this far inside the floor edge
  PROP_BOX_H: 1.9, // ROOM also fits a prop-height box at 80 % of the floor
  ROOM_FIT_STEP: 5 * DEG, // ROOM is fitted at every yaw this far apart across the whole yaw range ...
  ROOM_FIT_SLACK: 1.005, // ... and pushed out half a percent to cover the yaws in between
  CAT_LENGTH: 0.6,
  CLOSE_FRACTION: 0.38,
  CLOSE_MIN_PX: 130,
  HOME_MS: 600,
  ROTATE_STEP: 30 * DEG,
  ROTATE_MS: 350,
  CLEAR_YAW_STEP: 15 * DEG, // a blocked glide tries yaws this far apart, nearest first
  GLIDE_MS: 450,
  SWAY_AFTER: 12, // s idle
  SWAY_AMPLITUDE: 6 * DEG,
  SWAY_PERIOD: 24,
  WALL_FADE_FROM: 0.05, // wall facing (outward normal . direction to the camera): fully visible below this
  WALL_FADE_TO: 0.35, // fully hidden above this
  NEAR: 0.1,
  FAR: 200,
  MAX_DT: 0.1,
});

const C = CAMERA;
const fin = Number.isFinite;

/** Vertical field of view in degrees for a viewport aspect (w / h). */
export function fovForAspect(aspect) {
  if (!(aspect > 0)) return C.FOV_LANDSCAPE;
  if (aspect >= 1) return C.FOV_LANDSCAPE;
  return clamp((2 * Math.atan(Math.tan(C.FOV_HALF_H * DEG) / aspect)) / DEG, C.FOV_MIN, C.FOV_MAX);
}

// ------------------------------------------------------------------------------------------- pure camera maths
// A "pose" is { yaw, pitch, dist, tx, ty, tz }; a "view" is { w, h, tanY, offX, offY }.

function basis(p, b) {
  const cp = Math.cos(p.pitch), sp = Math.sin(p.pitch), cy = Math.cos(p.yaw), sy = Math.sin(p.yaw);
  b.px = p.tx + p.dist * cp * sy; b.py = p.ty + p.dist * sp; b.pz = p.tz + p.dist * cp * cy; // position
  b.fx = -cp * sy; b.fy = -sp; b.fz = -cp * cy; // forward
  b.rx = cy; b.ry = 0; b.rz = -sy; // right
  b.ux = -sy * sp; b.uy = cp; b.uz = -cy * sp; // up
  return b;
}

function projectPoint(b, v, x, y, z, out) {
  const dx = x - b.px, dy = y - b.py, dz = z - b.pz;
  const zc = dx * b.fx + dy * b.fy + dz * b.fz;
  const xc = dx * b.rx + dy * b.ry + dz * b.rz;
  const yc = dx * b.ux + dy * b.uy + dz * b.uz;
  const safeZ = Math.abs(zc) < 1e-9 ? 1e-9 : zc;
  out.x = v.w / 2 + (xc / (safeZ * v.tanY * (v.w / v.h))) * (v.w / 2) + v.offX;
  out.y = v.h / 2 - (yc / (safeZ * v.tanY)) * (v.h / 2) + v.offY;
  out.depth = zc;
  return out;
}

function rayDir(b, v, sx, sy, out) {
  const nx = (sx - v.offX - v.w / 2) / (v.w / 2);
  const ny = -(sy - v.offY - v.h / 2) / (v.h / 2);
  const ax = nx * v.tanY * (v.w / v.h), ay = ny * v.tanY;
  const x = b.fx + b.rx * ax + b.ux * ay, y = b.fy + b.ry * ax + b.uy * ay, z = b.fz + b.rz * ax + b.uz * ay;
  const m = Math.hypot(x, y, z) || 1;
  out.x = x / m; out.y = y / m; out.z = z / m;
  return out;
}

/** Smallest distance at which every point projects inside the safe rect (bisection, as in camfit.mjs). */
function fitDistance(points, pose, view, safe) {
  const b = {}, s = {};
  const fits = (d) => {
    pose.dist = d;
    basis(pose, b);
    for (const p of points) {
      projectPoint(b, view, p[0], p[1], p[2], s);
      if (s.depth <= 0.1) return false;
      if (s.x < safe.l || s.x > view.w - safe.r || s.y < safe.t || s.y > view.h - safe.b) return false;
    }
    return true;
  };
  let lo = 0.5, hi = 400;
  for (let i = 0; i < 48; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid; else lo = mid;
  }
  return hi;
}

const rubber = (raw, lo, hi, band) => {
  if (raw > hi) return hi + band * (1 - 1 / ((raw - hi) / band + 1));
  if (raw < lo) return lo - band * (1 - 1 / ((lo - raw) / band + 1));
  return raw;
};

/**
 * @param {object} cfg
 * @param {object} cfg.camera   a THREE.PerspectiveCamera (anything with position.set, lookAt, fov, aspect,
 *                              setViewOffset, updateProjectionMatrix, updateMatrixWorld)
 * @param {{width?:number, depth?:number, height?:number, cx?:number, cz?:number}} [cfg.room]      default 5.2 x 4.4 x 2.6 m at the origin
 * @param {{cx?:number, cz?:number, width?:number, depth?:number, height?:number}} [cfg.playBox]   default 2.8 x 2.0 x 1.0 m at (0.15, 0.35)
 * @param {{homeYaw?:number, yawRange?:number}} [cfg.options]
 */
export function createCameraRig({ camera, room = {}, playBox = {}, options = {} } = {}) {
  if (!camera) throw new Error('createCameraRig: camera is required');
  const R = { width: room.width ?? 5.2, depth: room.depth ?? 4.4, height: room.height ?? 2.6, cx: room.cx ?? 0, cz: room.cz ?? 0 };
  const PB = { cx: playBox.cx ?? 0.15, cz: playBox.cz ?? 0.35, width: playBox.width ?? 2.8, depth: playBox.depth ?? 2.0, height: playBox.height ?? 1.0 };
  const homeYaw = fin(options.homeYaw) ? options.homeYaw : C.HOME_YAW;
  const yawRange = fin(options.yawRange) ? Math.abs(options.yawRange) : C.YAW_RANGE;
  const yawLo = homeYaw - yawRange, yawHi = homeYaw + yawRange;
  const fxLo = R.cx - Math.max(0, R.width / 2 - C.FOCUS_MARGIN), fxHi = R.cx + Math.max(0, R.width / 2 - C.FOCUS_MARGIN);
  const fzLo = R.cz - Math.max(0, R.depth / 2 - C.FOCUS_MARGIN), fzHi = R.cz + Math.max(0, R.depth / 2 - C.FOCUS_MARGIN);
  const homeFocus = { x: clamp(PB.cx, fxLo, fxHi), z: clamp(PB.cz, fzLo, fzHi) };

  // ---- viewport and stops
  const view = { w: 1280, h: 800, tanY: Math.tan(15 * DEG), offX: 0, offY: 0 };
  const insets = { top: 0, bottom: 0, left: 0, right: 0 };
  const stops = {
    room: { z: 0, dist: 16, pitch: C.PITCH_ROOM },
    play: { z: 0.5, dist: 6.5, pitch: C.PITCH_PLAY },
    close: { z: 1, dist: 2.95, pitch: C.PITCH_CLOSE },
    zPlay: 0.5, fovY: 30,
  };
  let lnRoom = Math.log(16), lnClose = Math.log(2.95);

  // ---- channels: smoothed value x (velocity v), target t, optional tween
  const mk = (x) => ({ x, v: 0, t: x, tween: null });
  const ch = { yaw: mk(homeYaw), z: mk(0.5), po: mk(0), fx: mk(homeFocus.x), fz: mk(homeFocus.z) };
  let yawRaw = homeYaw; // un-rubber-banded yaw while dragging / coasting
  let dragging = false;
  let lastSens = C.ORBIT_MOUSE;
  let inertiaV = 0; // rad/s
  let heldTimer = 0; // s of fast smoothing left after the last input
  let zoomIdle = 1e9; // s since the last zoom input
  let idle = 0; // s since the last input of any kind
  let anchor = null; // { sx, sy, px, pz }: floor spot to keep under the pointer while z settles
  let followFn = null;
  let reduced = false;
  let swayOn = true;
  let swayAmp = 0, swayT = 0, swayYaw = 0;
  let started = false; // first resize snaps to PLAY

  const pose = { yaw: homeYaw, pitch: C.PITCH_PLAY, dist: 6.5, tx: 0, ty: 0.3, tz: 0 };
  const B = basis(pose, {});
  const tmpPose = {}, tmpB = {}, tmpDir = {}, tmpS = {};
  const state = { yaw: homeYaw, z: 0.5, pitchOffset: 0, focus: { x: homeFocus.x, y: C.FOCUS_Y, z: homeFocus.z }, follow: false, pitch: C.PITCH_PLAY, dist: 6.5, target: { x: 0, y: 0, z: 0 }, sway: 0 };
  const targetState = { yaw: homeYaw, z: 0.5, pitchOffset: 0, focus: { x: homeFocus.x, y: C.FOCUS_Y, z: homeFocus.z } };
  const wallFade = { back: 1, left: 1, front: 0, right: 0 };

  const distAt = (z) => Math.exp(lerp(lnRoom, lnClose, z));
  const pitchAt = (z) => {
    const zc = clamp01(z), zp = stops.zPlay;
    return zc < zp ? lerp(C.PITCH_ROOM, C.PITCH_PLAY, zc / zp) : lerp(C.PITCH_PLAY, C.PITCH_CLOSE, (zc - zp) / (1 - zp));
  };
  const focusWeight = (z) => smoothstep(0, stops.zPlay, z);

  function poseFor(yaw, z, po, fx, fz, out) {
    const w = focusWeight(z);
    out.yaw = yaw;
    out.pitch = clamp(pitchAt(z) + po, 5 * DEG, 85 * DEG);
    out.dist = distAt(z);
    out.tx = lerp(R.cx, fx, w); out.ty = lerp(C.ROOM_TARGET_Y, C.FOCUS_Y, w); out.tz = lerp(R.cz, fz, w);
    return out;
  }

  /** Floor (y = planeY) point under a screen pixel for a basis; false when the ray misses the plane. */
  function floorHit(b, sx, sy, out, planeY = 0) {
    rayDir(b, view, sx, sy, tmpDir);
    if (!(tmpDir.y < -1e-4)) return false;
    const t = (planeY - b.py) / tmpDir.y;
    if (!(t > 0) || !fin(t)) return false;
    out.x = b.px + tmpDir.x * t; out.y = planeY; out.z = b.pz + tmpDir.z * t;
    return true;
  }

  function apply() {
    poseFor(ch.yaw.x + swayYaw, ch.z.x, ch.po.x, ch.fx.x, ch.fz.x, pose);
    basis(pose, B);
    camera.position.set(B.px, B.py, B.pz);
    camera.lookAt(pose.tx, pose.ty, pose.tz);
    camera.updateMatrixWorld?.();
    state.yaw = ch.yaw.x; state.z = ch.z.x; state.pitchOffset = ch.po.x;
    state.focus.x = ch.fx.x; state.focus.z = ch.fz.x;
    state.follow = !!followFn; state.pitch = pose.pitch; state.dist = pose.dist; state.sway = swayYaw;
    state.target.x = pose.tx; state.target.y = pose.ty; state.target.z = pose.tz;
    // Cut-away: a wall whose outward normal faces the camera stands between the camera and the interior.
    const sx = Math.sin(pose.yaw), cz = Math.cos(pose.yaw);
    const vis = (facing) => 1 - smoothstep(C.WALL_FADE_FROM, C.WALL_FADE_TO, facing);
    wallFade.back = vis(-cz); wallFade.front = vis(cz); wallFade.left = vis(-sx); wallFade.right = vis(sx);
  }

  function syncTarget() {
    targetState.yaw = ch.yaw.t; targetState.z = ch.z.t; targetState.pitchOffset = ch.po.t;
    targetState.focus.x = ch.fx.t; targetState.focus.z = ch.fz.t;
    return targetState;
  }

  function applyProjection() {
    camera.fov = stops.fovY;
    camera.aspect = view.w / view.h;
    camera.near = C.NEAR; camera.far = C.FAR;
    // Shift the projection centre so that "centred" means centred in the band the HUD leaves free.
    if (view.offX !== 0 || view.offY !== 0) camera.setViewOffset?.(view.w, view.h, -view.offX, -view.offY, view.w, view.h);
    else camera.clearViewOffset?.();
    camera.updateProjectionMatrix?.();
  }

  function resize(width, height, ins = {}) {
    const w = fin(width) && width >= 1 ? width : 1;
    const h = fin(height) && height >= 1 ? height : 1;
    const inset = (v, max) => clamp(fin(v) ? v : 0, 0, max);
    insets.top = inset(ins.top, h * 0.4); insets.bottom = inset(ins.bottom, h * 0.4);
    insets.left = inset(ins.left, w * 0.4); insets.right = inset(ins.right, w * 0.4);
    const prevZPlay = stops.zPlay;
    view.w = w; view.h = h;
    stops.fovY = fovForAspect(w / h);
    view.tanY = Math.tan((stops.fovY * DEG) / 2);
    view.offX = (insets.left - insets.right) / 2;
    view.offY = (insets.top - insets.bottom) / 2;
    const m = Math.min(C.SAFE_MARGIN, w * 0.05, h * 0.05);
    const safe = { l: insets.left + m, r: insets.right + m, t: insets.top + m, b: insets.bottom + m };

    // ROOM: floor corners, a prop-height box and the tops of the walls that are not cut away. Fitted at the home
    // yaw and at every ROOM_FIT_STEP across the yaw range, so "everything fits" holds however the room is turned.
    const hw = R.width / 2, hd = R.depth / 2;
    let dRoom = 0;
    const steps = Math.max(1, Math.ceil(yawRange / C.ROOM_FIT_STEP));
    for (let i = -steps; i <= steps; i++) {
      const yaw = homeYaw + (yawRange * i) / steps;
      const pts = [];
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        pts.push([R.cx + sx * hw, 0, R.cz + sz * hd]);
        pts.push([R.cx + sx * hw * 0.8, C.PROP_BOX_H, R.cz + sz * hd * 0.8]);
      }
      const cx = Math.sin(yaw), cz = Math.cos(yaw), f = C.WALL_FADE_TO; // a wall counts until it has faded out
      if (-cz < f) pts.push([R.cx - hw, R.height, R.cz - hd], [R.cx + hw, R.height, R.cz - hd]); // back
      if (cz < f) pts.push([R.cx - hw, R.height, R.cz + hd], [R.cx + hw, R.height, R.cz + hd]); // front
      if (-cx < f) pts.push([R.cx - hw, R.height, R.cz - hd], [R.cx - hw, R.height, R.cz + hd]); // left
      if (cx < f) pts.push([R.cx + hw, R.height, R.cz - hd], [R.cx + hw, R.height, R.cz + hd]); // right
      dRoom = Math.max(dRoom, fitDistance(pts, { yaw, pitch: C.PITCH_ROOM, dist: 1, tx: R.cx, ty: C.ROOM_TARGET_Y, tz: R.cz }, view, safe));
    }
    dRoom *= C.ROOM_FIT_SLACK;

    // PLAY: the play box.
    const box = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0, PB.height]) box.push([PB.cx + (sx * PB.width) / 2, y, PB.cz + (sz * PB.depth) / 2]);
    const dPlay = fitDistance(box, { yaw: homeYaw, pitch: C.PITCH_PLAY, dist: 1, tx: homeFocus.x, ty: C.FOCUS_Y, tz: homeFocus.z }, view, safe);

    // CLOSE: one cat spans 38 % of the short side (at least 130 px).
    const catPx = Math.max(C.CLOSE_MIN_PX, C.CLOSE_FRACTION * Math.min(w, h));
    let dClose = h / 2 / ((view.tanY * catPx) / C.CAT_LENGTH);

    // Keep the three stops ordered on odd viewports (tiny, or with huge insets).
    dRoom = Math.max(dRoom, dPlay * 1.1);
    dClose = Math.min(dClose, dPlay * 0.85);
    lnRoom = Math.log(dRoom); lnClose = Math.log(dClose);
    stops.zPlay = clamp(Math.log(dRoom / dPlay) / Math.log(dRoom / dClose), 0.05, 0.95);
    stops.room.dist = dRoom; stops.play.dist = distAt(stops.zPlay); stops.close.dist = dClose;
    stops.room.z = 0; stops.play.z = stops.zPlay; stops.close.z = 1;

    // Keep the player at the same stop-relative zoom across a resize (PLAY stays PLAY).
    const remap = (z) => {
      if (!started) return stops.zPlay;
      return z <= prevZPlay ? (z / prevZPlay) * stops.zPlay : stops.zPlay + ((z - prevZPlay) / (1 - prevZPlay)) * (1 - stops.zPlay);
    };
    ch.z.x = remap(ch.z.x); ch.z.t = remap(ch.z.t); ch.z.v = 0;
    if (ch.z.tween) { ch.z.tween.from = remap(ch.z.tween.from); ch.z.tween.to = remap(ch.z.tween.to); }
    started = true;
    anchor = null;
    applyProjection();
    apply();
    return stops;
  }

  // ---- input bookkeeping
  const touched = () => { idle = 0; heldTimer = C.HELD_LINGER; };
  const stopTween = (c) => { if (c.tween) { c.tween = null; c.t = c.x; c.v = 0; } };
  const tweenTo = (c, to, ms) => {
    if (!fin(to)) return;
    if (reduced || !(ms > 0)) { c.tween = null; c.x = to; c.t = to; c.v = 0; return; }
    c.tween = { from: c.x, to, t: 0, dur: ms / 1000 };
    c.t = to; c.v = 0;
  };
  const clampFocus = (p, out) => { out.x = clamp(fin(p.x) ? p.x : homeFocus.x, fxLo, fxHi); out.z = clamp(fin(p.z) ? p.z : homeFocus.z, fzLo, fzHi); return out; };
  const tmpF = { x: 0, z: 0 }, tmpP = { x: 0, y: 0, z: 0 };
  /** (cameraPosition, lookedAtPoint) -> true when something solid stands between them; set by the game */
  let occluder = null;
  const occPose = { yaw: 0, pitch: 0, dist: 1, tx: 0, ty: 0, tz: 0 }, occB = {};
  const tmpCam = { x: 0, y: 0, z: 0 }, tmpLook = { x: 0, y: 0, z: 0 };

  function orbitBy(dxPx, dyPx, pointerType) {
    if (!fin(dxPx) || !fin(dyPx)) return;
    stopTween(ch.yaw); stopTween(ch.po);
    if (!dragging) { dragging = true; yawRaw = inertiaV !== 0 ? yawRaw : ch.yaw.t; }
    inertiaV = 0;
    lastSens = pointerType === 'touch' ? C.ORBIT_TOUCH : C.ORBIT_MOUSE;
    // Grab-the-world: dragging right turns the room with the finger (the camera goes the other way).
    yawRaw = clamp(yawRaw - clamp(dxPx, -2000, 2000) * lastSens, yawLo - 20, yawHi + 20);
    ch.yaw.t = rubber(yawRaw, yawLo, yawHi, C.YAW_BAND);
    ch.po.t = clamp(ch.po.t + clamp(dyPx, -2000, 2000) * C.ORBIT_PITCH, -C.PITCH_OFFSET_MAX, C.PITCH_OFFSET_MAX);
    touched();
  }

  function orbitEnd(vxPx = 0, vyPx = 0) {
    const wasDragging = dragging;
    dragging = false;
    if (!wasDragging) return;
    touched();
    let v = fin(vxPx) ? -vxPx * lastSens : 0; // rad/s
    if (reduced || Math.abs(v) < C.INERTIA_MIN_SPEED) { inertiaV = 0; return; }
    // An exponential decay with half-life H travels v * H / ln 2 in total: cap that at 40 degrees.
    const travel = (v * C.INERTIA_HALF_LIFE) / Math.LN2;
    if (Math.abs(travel) > C.INERTIA_MAX) v *= C.INERTIA_MAX / Math.abs(travel);
    inertiaV = v;
  }

  function zoomBy(deltaZ, sx, sy) {
    if (!fin(deltaZ) || deltaZ === 0) return;
    stopTween(ch.z); stopTween(ch.fx); stopTween(ch.fz);
    const dz = clamp(deltaZ, -1.2, 1.2);
    let next = ch.z.t + dz;
    // Only the part of the step that lands outside 0..1 is resisted.
    if (dz > 0 && next > 1 + 1e-9) { const base = Math.max(ch.z.t, 1); next = base + (next - base) * C.Z_BAND_GAIN; }
    else if (dz < 0 && next < -1e-9) { const base = Math.min(ch.z.t, 0); next = base + (next - base) * C.Z_BAND_GAIN; }
    ch.z.t = clamp(next, -C.Z_BAND, 1 + C.Z_BAND);
    zoomIdle = 0;
    touched();
    // Remember the floor spot under the pointer; update() keeps it there while z settles.
    anchor = null;
    if (!followFn && fin(sx) && fin(sy) && floorHit(B, sx, sy, tmpP)) {
      const far = Math.max(R.width, R.depth) * 2;
      if (Math.abs(tmpP.x - R.cx) < far && Math.abs(tmpP.z - R.cz) < far) anchor = { sx, sy, px: tmpP.x, pz: tmpP.z };
    }
  }

  function pinchBy(ratio, sx, sy) {
    if (!fin(ratio) || !(ratio > 0)) return;
    const span = lnRoom - lnClose;
    if (!(span > 1e-6)) return;
    zoomBy(Math.log(clamp(ratio, 0.05, 20)) / span, sx, sy);
  }

  function home() {
    followFn = null; anchor = null; inertiaV = 0; dragging = false;
    state.follow = false;
    yawRaw = homeYaw;
    tweenTo(ch.yaw, homeYaw, C.HOME_MS); tweenTo(ch.z, stops.zPlay, C.HOME_MS); tweenTo(ch.po, 0, C.HOME_MS);
    tweenTo(ch.fx, homeFocus.x, C.HOME_MS); tweenTo(ch.fz, homeFocus.z, C.HOME_MS);
    idle = 0;
    if (reduced) apply();
  }

  function goToStop(name, focusPoint, opts = {}) {
    const stop = stops[name];
    if (!stop || !fin(stop.z)) return;
    const ms = fin(opts.duration) ? opts.duration : C.GLIDE_MS;
    anchor = null;
    tweenTo(ch.z, stop.z, ms);
    if (focusPoint && fin(focusPoint.x) && fin(focusPoint.z)) {
      clampFocus(focusPoint, tmpF);
      tweenTo(ch.fx, tmpF.x, ms); tweenTo(ch.fz, tmpF.z, ms);
    }
    idle = 0;
    if (reduced) apply();
  }

  function glideTo(point, opts = {}) {
    if (!point || !fin(point.x) || !fin(point.z)) return;
    const ms = fin(opts.duration) ? opts.duration : C.GLIDE_MS;
    anchor = null;
    clampFocus(point, tmpF);
    tweenTo(ch.fx, tmpF.x, ms); tweenTo(ch.fz, tmpF.z, ms);
    if (opts.stop && stops[opts.stop] && fin(stops[opts.stop].z)) {
      tweenTo(ch.z, stops[opts.stop].z, ms);
      clearYawFor(stops[opts.stop].z, tmpF.x, tmpF.z, ms);
    }
    idle = 0;
    if (reduced) apply();
  }

  /**
   * At CLOSE the camera is inside the room, and furniture can sit between it and what it was sent to look at.
   * When the pose a glide is heading for is blocked, turn by the smallest amount that gives a clear view
   * (the glide was asked for by a tap, so the turn is part of the same move, never a surprise later).
   */
  function clearYawFor(z, fx, fz, ms) {
    if (!occluder) return;
    const from = ch.yaw.tween ? ch.yaw.tween.to : clamp(ch.yaw.t, yawLo, yawHi);
    const blocked = (yaw) => {
      poseFor(yaw, z, ch.po.t, fx, fz, occPose);
      basis(occPose, occB);
      tmpCam.x = occB.px; tmpCam.y = occB.py; tmpCam.z = occB.pz;
      tmpLook.x = fx; tmpLook.y = C.FOCUS_Y; tmpLook.z = fz;
      try { return !!occluder(tmpCam, tmpLook); } catch { return false; }
    };
    if (!blocked(from)) return;
    for (let k = 1; k <= 9; k++) {
      for (const sign of [1, -1]) {
        const yaw = from + sign * k * C.CLEAR_YAW_STEP;
        if (yaw < yawLo || yaw > yawHi || blocked(yaw)) continue;
        inertiaV = 0; dragging = false;
        yawRaw = yaw;
        tweenTo(ch.yaw, yaw, ms);
        return;
      }
    }
  }

  function rotateStep(dir) {
    if (!fin(dir) || dir === 0) return;
    const base = ch.yaw.tween ? ch.yaw.tween.to : clamp(ch.yaw.t, yawLo, yawHi);
    inertiaV = 0; dragging = false;
    const to = clamp(base + Math.sign(dir) * C.ROTATE_STEP, yawLo, yawHi);
    yawRaw = to;
    tweenTo(ch.yaw, to, C.ROTATE_MS);
    idle = 0;
    if (reduced) apply();
  }

  function follow(fn) {
    followFn = typeof fn === 'function' ? fn : null;
    if (followFn) { anchor = null; stopTween(ch.fx); stopTween(ch.fz); }
    state.follow = !!followFn;
    idle = 0;
  }

  function stepChannel(c, dt, halfLife) {
    if (c.tween) {
      const tw = c.tween;
      tw.t += dt;
      const k = tw.dur > 0 ? clamp01(tw.t / tw.dur) : 1;
      c.x = lerp(tw.from, tw.to, easeInOut(k)); c.v = 0;
      if (k >= 1) { c.x = tw.to; c.t = tw.to; c.tween = null; }
      return;
    }
    springStep(c, c.t, halfLife, dt);
    if (!fin(c.x) || !fin(c.v)) { c.x = c.t; c.v = 0; }
    if (Math.abs(c.x - c.t) < 1e-5 && Math.abs(c.v) < 1e-4) { c.x = c.t; c.v = 0; }
  }

  function update(dt) {
    dt = fin(dt) ? clamp(dt, 0, C.MAX_DT) : 0;
    idle += dt; zoomIdle += dt;
    heldTimer = Math.max(0, heldTimer - dt);

    if (followFn) {
      let p = null;
      try { p = followFn(); } catch { p = null; }
      if (p && fin(p.x) && fin(p.z)) { clampFocus(p, tmpF); ch.fx.t = tmpF.x; ch.fz.t = tmpF.z; }
    }

    if (inertiaV !== 0 && !dragging) {
      const decay = Math.pow(0.5, dt / C.INERTIA_HALF_LIFE);
      yawRaw = clamp(yawRaw + ((inertiaV * C.INERTIA_HALF_LIFE) / Math.LN2) * (1 - decay), yawLo - 20, yawHi + 20); // exact integral
      inertiaV *= decay;
      if (Math.abs(inertiaV) < 2 * DEG || yawRaw > yawHi + C.YAW_BAND || yawRaw < yawLo - C.YAW_BAND) inertiaV = 0;
      ch.yaw.t = rubber(yawRaw, yawLo, yawHi, C.YAW_BAND);
      heldTimer = C.HELD_LINGER;
    }
    // Rubber bands let go as soon as the hand does.
    if (!dragging && inertiaV === 0 && !ch.yaw.tween) { yawRaw = clamp(yawRaw, yawLo, yawHi); ch.yaw.t = clamp(ch.yaw.t, yawLo, yawHi); }
    if (zoomIdle > C.ZOOM_SETTLE && !ch.z.tween && (ch.z.t < 0 || ch.z.t > 1)) { ch.z.t = clamp01(ch.z.t); heldTimer = Math.max(heldTimer, C.HELD_LINGER); }

    const fast = dragging || heldTimer > 0;
    const hl = fast ? C.HALF_LIFE_HELD : C.HALF_LIFE_GLIDE;
    stepChannel(ch.yaw, dt, hl);
    stepChannel(ch.z, dt, hl);
    stepChannel(ch.po, dt, hl);

    if (anchor && !followFn && !ch.fx.tween && !ch.fz.tween) {
      // Zoom towards what the player points at: move the focus so the anchored floor spot stays under the pointer.
      const w = focusWeight(ch.z.x);
      if (w > 0.02) {
        poseFor(ch.yaw.x + swayYaw, ch.z.x, ch.po.x, ch.fx.x, ch.fz.x, tmpPose);
        basis(tmpPose, tmpB);
        if (floorHit(tmpB, anchor.sx, anchor.sy, tmpP)) {
          tmpF.x = ch.fx.x + (anchor.px - tmpP.x) / w; tmpF.z = ch.fz.x + (anchor.pz - tmpP.z) / w;
          clampFocus(tmpF, tmpF);
          ch.fx.x = ch.fx.t = tmpF.x; ch.fz.x = ch.fz.t = tmpF.z; ch.fx.v = ch.fz.v = 0;
        }
      }
      if (Math.abs(ch.z.x - ch.z.t) < 5e-4 && zoomIdle > C.ZOOM_SETTLE && ch.z.t >= 0 && ch.z.t <= 1) anchor = null;
    } else {
      stepChannel(ch.fx, dt, C.HALF_LIFE_GLIDE);
      stepChannel(ch.fz, dt, C.HALF_LIFE_GLIDE);
    }

    // Idle sway: a slow breath of yaw once nobody has touched anything for a while.
    const swaying = swayOn && !reduced && idle > C.SWAY_AFTER && !followFn;
    if (swaying) { swayT += dt; swayAmp = Math.min(1, swayAmp + dt / 2); } else {
      swayAmp = reduced ? 0 : swayAmp * Math.pow(0.5, dt / 0.15);
      if (swayAmp < 2e-3) { swayAmp = 0; swayT = 0; }
    }
    swayYaw = swayAmp === 0 ? 0 : C.SWAY_AMPLITUDE * Math.sin((2 * Math.PI * swayT) / C.SWAY_PERIOD) * swayAmp;

    apply();
  }

  // ---- queries
  function screenRay(sx, sy, outOrigin, outDir) {
    if (outOrigin) { outOrigin.x = B.px; outOrigin.y = B.py; outOrigin.z = B.pz; }
    return rayDir(B, view, fin(sx) ? sx : view.w / 2, fin(sy) ? sy : view.h / 2, outDir || {});
  }

  function project(worldPoint, out = {}) {
    projectPoint(B, view, worldPoint.x, worldPoint.y ?? 0, worldPoint.z, tmpS);
    out.x = tmpS.x; out.y = tmpS.y; out.depth = tmpS.depth;
    out.onScreen = tmpS.depth > C.NEAR && tmpS.x >= 0 && tmpS.x <= view.w && tmpS.y >= 0 && tmpS.y <= view.h;
    return out;
  }

  /** Point on the plane y = planeY (default: the floor) under a screen pixel, or null when the ray misses it. */
  function floorPoint(sx, sy, out = {}, planeY = 0) {
    return floorHit(B, sx, sy, out, planeY) ? out : null;
  }

  /** On-screen pixels per metre at a world point (for "how long is this cat on screen"). */
  function pixelsPerMetre(worldPoint) {
    projectPoint(B, view, worldPoint.x, worldPoint.y ?? 0, worldPoint.z, tmpS);
    return tmpS.depth > 1e-6 ? view.h / 2 / (tmpS.depth * view.tanY) : 0;
  }

  applyProjection();
  apply();

  return {
    resize, update, orbitBy, orbitEnd, zoomBy, pinchBy, home, goToStop, rotateStep, follow, glideTo,
    screenRay, project, floorPoint, pixelsPerMetre,
    setOccluder(fn) {
      occluder = typeof fn === 'function' ? fn : null;
    },
    setReducedMotion(on) {
      reduced = !!on;
      if (reduced) {
        inertiaV = 0; swayAmp = 0; swayT = 0; swayYaw = 0;
        for (const c of Object.values(ch)) if (c.tween) { c.x = c.t = c.tween.to; c.v = 0; c.tween = null; }
        apply();
      }
    },
    setIdleSway(on) { swayOn = !!on; },
    /** Any input the rig cannot see (keyboard, HUD buttons) can call this to stop the idle sway. */
    poke() { idle = 0; },
    get state() { return state; },
    /** Where the camera is heading: { yaw, z, pitchOffset, focus }. */
    get target() { return syncTarget(); },
    get stops() { return stops; },
    get wallFade() { return wallFade; },
    get isUserActive() { return dragging || inertiaV !== 0 || heldTimer > 0; },
    get isMoving() {
      if (dragging || inertiaV !== 0 || swayAmp > 0) return true;
      for (const c of Object.values(ch)) if (c.tween || Math.abs(c.x - c.t) > 1e-5 || Math.abs(c.v) > 1e-4) return true;
      return false;
    },
    get idleTime() { return idle; },
    get reducedMotion() { return reduced; },
    get viewport() { return { width: view.w, height: view.h, insets: { ...insets }, fovY: stops.fovY, offsetX: view.offX, offsetY: view.offY }; },
    get limits() { return { yawMin: yawLo, yawMax: yawHi, homeYaw, zMin: 0, zMax: 1 }; },
  };
}
