// Gesture arbiter: turns raw Pointer Events into unambiguous tool / camera gestures.
// Pure logic (no DOM) so it can be unit-tested; feed it normalised pointer records.
//
// Ownership rules (the whole disambiguation story):
//   R1  Two fingers are ALWAYS the camera. A second finger cancels any tool gesture (cancel != release: nothing is thrown).
//   R2  After a two-finger gesture the remaining finger is DEAD until every finger has lifted.
//   R3  One finger / left button belongs to the tool only if the tool CLAIMS what was pressed:
//         'immediate' -> tool owns it from pointerdown (laser, wand, catnip): zero latency, no slop
//         'press'     -> tool owns it; tap / drag / long-press are told apart by slop + time
//         'taps'      -> tool gets tap + long-press only (treats); a DRAG falls through to the camera
//         'none'      -> not claimed: a drag orbits the camera, a tap is a 'world:tap'
//   R4  Mouse right / middle button is always the camera. Wheel is always zoom (handled outside).
//   R5  Leaving slop re-anchors the gesture at the current point, so nothing jumps by the slop distance.
//   R6  pointercancel / blur / buttons==0-while-dragging end the gesture as CANCEL, never as a release.
//   R7  Two-finger maths is evaluated once per frame (call frame() from rAF), never per pointer event.

export const K = {
  SLOP: { mouse: 4, pen: 6, touch: 10 },   // px before a press becomes a drag
  LONG_MS: 450,                            // stationary press -> long-press
  DOUBLE_MS: 300, DOUBLE_PX: 30,           // second tap window
  FLICK_WINDOW_MS: 100, FLICK_STOP_MS: 40, FLICK_TAIL_MS: 34, FLICK_PEAK_MS: 120, FLICK_PEAK_CAP: 1.5,
  PINCH_DEADZONE: 0.04,                    // |ratio-1| before zoom engages
  TWO_FINGER_PAN_DEADZONE: 8,              // px centroid travel before orbit engages
};

// ---- release velocity (px/s). Direction: least-squares line over the last 100 ms.
// Magnitude: peak 3-sample speed in the last 120 ms, capped at 1.5x the fitted speed. Parked / braked -> 0.
export function releaseVelocity(samples, tRelease) {
  const n = samples.length;
  if (n < 2 || tRelease - samples[n - 1].t > K.FLICK_STOP_MS) return { vx: 0, vy: 0 };
  const w = samples.filter(p => tRelease - p.t <= K.FLICK_WINDOW_MS);
  let vx, vy;
  if (w.length >= 3) {
    let st = 0, sx = 0, sy = 0, stt = 0, stx = 0, sty = 0; const m = w.length;
    for (const p of w) { const t = (p.t - tRelease) / 1000; st += t; sx += p.x; sy += p.y; stt += t * t; stx += t * p.x; sty += t * p.y; }
    const den = m * stt - st * st; if (Math.abs(den) < 1e-12) return { vx: 0, vy: 0 };
    vx = (m * stx - st * sx) / den; vy = (m * sty - st * sy) / den;
  } else {
    const a = samples[n - 2], b = samples[n - 1], dt = Math.max(1, b.t - a.t) / 1000; vx = (b.x - a.x) / dt; vy = (b.y - a.y) / dt;
  }
  const mag = Math.hypot(vx, vy); if (mag < 1) return { vx: 0, vy: 0 };
  let tw = samples.filter(p => tRelease - p.t <= K.FLICK_TAIL_MS); if (tw.length < 2) tw = samples.slice(-2);
  const tail = Math.hypot(tw[tw.length - 1].x - tw[0].x, tw[tw.length - 1].y - tw[0].y) / (Math.max(1, tw[tw.length - 1].t - tw[0].t) / 1000);
  if (tail < 0.2 * mag && tail < 150) return { vx: 0, vy: 0 };
  const pw = samples.filter(p => tRelease - p.t <= K.FLICK_PEAK_MS); let peak = 0;
  for (let i = 2; i < pw.length; i++) peak = Math.max(peak, Math.hypot(pw[i].x - pw[i - 2].x, pw[i].y - pw[i - 2].y) / (Math.max(1, pw[i].t - pw[i - 2].t) / 1000));
  const out = Math.min(Math.max(peak, mag), K.FLICK_PEAK_CAP * mag);
  return { vx: vx / mag * out, vy: vy / mag * out };
}

export function createArbiter({ emit, pick, claims, setTimer = setTimeout, clearTimer = clearTimeout }) {
  // pick(x,y) -> hit descriptor (opaque); claims(hit, pointerType) -> 'immediate' | 'press' | 'none'
  const ptrs = new Map();                 // id -> {id,x,y,type}
  let st = 'idle';                        // idle | pending | tool | cam1 | cam2 | dead
  let g = null;                           // current single-pointer gesture
  let pinch = null;                       // two-finger baseline
  let lastTap = null;

  const cancelTool = () => { if (g && g.owner === 'tool' && (st === 'tool' || (st === 'pending' && g.mode === 'immediate'))) emit('tool:cancel', {}); if (g && g.timer) clearTimer(g.timer); g = null; };
  const two = () => { const [a, b] = [...ptrs.values()]; return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }; };

  function down(e) {                      // e: {id,x,y,type,button,t}
    if (e.type === 'mouse' && e.button !== 0) {           // R4
      if (st !== 'idle') return;
      ptrs.set(e.id, { id: e.id, x: e.x, y: e.y, type: e.type });
      g = { id: e.id, owner: 'camera', x0: e.x, y0: e.y, ax: e.x, ay: e.y, t0: e.t, type: e.type, samples: [{ t: e.t, x: e.x, y: e.y }], moved: false, mode: 'none' };
      st = 'pending'; return;
    }
    if (ptrs.size >= 2 || st === 'dead') { return; }       // third finger / dead state: ignore
    ptrs.set(e.id, { id: e.id, x: e.x, y: e.y, type: e.type });
    if (ptrs.size === 2) {                                 // R1
      cancelTool(); st = 'cam2'; const b = two(); pinch = { ...b, zoomOn: false, panOn: false, cx0: b.cx, cy0: b.cy, d0: b.d }; return;
    }
    const hit = pick(e.x, e.y); const mode = claims(hit, e.type);
    g = { id: e.id, owner: mode === 'none' ? 'camera' : 'tool', mode, hit, x0: e.x, y0: e.y, ax: e.x, ay: e.y, t0: e.t, type: e.type, samples: [{ t: e.t, x: e.x, y: e.y }], long: false };
    if (mode === 'immediate') { st = 'tool'; emit('tool:down', { x: e.x, y: e.y, hit, pointerType: e.type }); return; }
    st = 'pending';
    if (mode === 'press' || mode === 'taps') g.timer = setTimer(() => { if (st === 'pending' && g) { g.long = true; emit('tool:longpress', { x: g.ax, y: g.ay, hit: g.hit }); } }, K.LONG_MS);
  }

  function move(e) {                      // e: {id,x,y,type,buttons,t}
    const p = ptrs.get(e.id);
    if (!p) { if (e.type !== 'touch' && st === 'idle') emit('tool:hover', { x: e.x, y: e.y }); return; }
    if (e.type === 'mouse' && e.buttons === 0 && g && g.id === e.id) { cancel(e); return; }   // R6 stuck drag
    const px = p.x, py = p.y; p.x = e.x; p.y = e.y;
    if (st === 'cam2') return;            // two-finger maths runs once per frame in frame(): see R7
    if (!g || g.id !== e.id) return;
    g.samples.push({ t: e.t, x: e.x, y: e.y }); if (g.samples.length > 24) g.samples.shift();
    if (st === 'pending') {
      if (Math.hypot(e.x - g.x0, e.y - g.y0) <= K.SLOP[g.type]) return;
      if (g.timer) clearTimer(g.timer);
      g.ax = e.x; g.ay = e.y;                                                    // R5 re-anchor
      if (g.owner === 'tool' && g.mode === 'taps') { if (g.long) emit('tool:release', { x: e.x, y: e.y, vx: 0, vy: 0, afterLongPress: true }); g.owner = 'camera'; g.long = false; st = 'cam1'; }
      else if (g.owner === 'tool') { st = 'tool'; emit('tool:dragstart', { x: e.x, y: e.y, x0: g.x0, y0: g.y0, hit: g.hit, afterLongPress: g.long }); }
      else { st = 'cam1'; }
      return;
    }
    if (st === 'tool') emit('tool:drag', { x: e.x, y: e.y, dx: e.x - px, dy: e.y - py });
    else if (st === 'cam1') emit('cam:orbit', { dx: e.x - px, dy: e.y - py, fingers: 1 });
  }

  // R7  Each finger fires its own pointermove, one after the other. Evaluating pinch distance per EVENT sees
  //     finger A moved / finger B not yet, i.e. a fake +-8% zoom wobble on every two-finger drag.
  //     So two-finger gestures are evaluated once per animation frame from the latest position of both fingers.
  function frame() {
    if (st !== 'cam2' || ptrs.size < 2) return;
    const b = two();
    if (!pinch.zoomOn && Math.abs(b.d / pinch.d0 - 1) > K.PINCH_DEADZONE) { pinch.zoomOn = true; pinch.d = b.d; }
    if (!pinch.panOn && Math.hypot(b.cx - pinch.cx0, b.cy - pinch.cy0) > K.TWO_FINGER_PAN_DEADZONE) { pinch.panOn = true; pinch.cx = b.cx; pinch.cy = b.cy; }
    if (pinch.zoomOn && b.d > 1 && b.d !== pinch.d) { emit('cam:zoom', { ratio: b.d / pinch.d, cx: b.cx, cy: b.cy }); pinch.d = b.d; }
    if (pinch.panOn && (b.cx !== pinch.cx || b.cy !== pinch.cy)) { emit('cam:orbit', { dx: b.cx - pinch.cx, dy: b.cy - pinch.cy, fingers: 2 }); pinch.cx = b.cx; pinch.cy = b.cy; }
  }

  function up(e) {                        // e: {id,x,y,type,t}
    if (!ptrs.has(e.id)) return;
    ptrs.delete(e.id);
    if (st === 'cam2') { pinch = null; st = ptrs.size ? 'dead' : 'idle'; return; }   // R2
    if (st === 'dead') { if (!ptrs.size) st = 'idle'; return; }
    if (!g || g.id !== e.id) { if (!ptrs.size) st = 'idle'; return; }
    if (g.timer) clearTimer(g.timer);
    if (st === 'pending') {
      if (g.type === 'mouse' && g.owner === 'camera' && g.mode === 'none' && e.button !== 0 && e.button !== undefined) { /* right-click without drag: nothing */ }
      else if (g.long) emit('tool:release', { x: e.x, y: e.y, vx: 0, vy: 0, afterLongPress: true });
      else {
        emit(g.owner === 'tool' ? 'tool:tap' : 'world:tap', { x: e.x, y: e.y, hit: g.hit });
        if (lastTap && e.t - lastTap.t <= K.DOUBLE_MS && Math.hypot(e.x - lastTap.x, e.y - lastTap.y) <= K.DOUBLE_PX) { emit('doubletap', { x: e.x, y: e.y, hit: g.hit }); lastTap = null; }
        else lastTap = { t: e.t, x: e.x, y: e.y };
      }
    } else if (st === 'tool') {
      const v = releaseVelocity(g.samples, e.t); emit('tool:release', { x: e.x, y: e.y, vx: v.vx, vy: v.vy });
    } else if (st === 'cam1') {
      const v = releaseVelocity(g.samples, e.t); emit('cam:release', { vx: v.vx, vy: v.vy });
    }
    g = null; st = 'idle';
  }

  function cancel(e) {                    // pointercancel, lostpointercapture, blur, visibilitychange, stuck drag
    if (e && e.id !== undefined) ptrs.delete(e.id); else ptrs.clear();
    if (st === 'cam2') { pinch = null; st = ptrs.size ? 'dead' : 'idle'; return; }
    cancelTool(); g = null; st = ptrs.size ? 'dead' : 'idle';
  }

  return { down, move, up, cancel, frame, get state() { return st; } };
}
