// Gesture arbiter: one state machine in front of every tool and the camera.
// It turns raw Pointer Events into two unambiguous streams of plain callbacks and knows nothing about the game.
//
//   createArbiter()  pure logic, no DOM: feed it normalised pointer records (unit-testable in Node)
//   createGestures() the DOM wiring around it: pointer capture, touch-action, wheel, context menu, blur
//
// Ownership rules (docs/design/controls-and-ux.md, appendix 1b):
//   R1  Two fingers are ALWAYS the camera. A second finger cancels the tool gesture (cancel is never a release).
//   R2  After a two-finger gesture the remaining finger is DEAD until every finger has lifted.
//   R3  One finger / the left button belongs to the tool only if the game CLAIMS what was pressed, through
//       options.claim(x, y, pointerType) -> 'immediate' | 'press' | 'taps' | 'none':
//         'immediate'  the tool owns it from pointerdown (laser, wand): toolDown at once, no slop wait
//         'press'      the tool owns it; tap / drag / long-press are told apart by slop and time
//         'taps'       the tool gets tap and long-press only; a DRAG orbits the camera
//         'none'       not claimed: a drag orbits the camera, a tap is still reported (claim: 'none')
//   R4  Right / middle mouse button, or Alt / Shift + left, is always the camera. The wheel is always zoom.
//   R5  Leaving slop re-anchors the gesture at the current point, so nothing jumps by the slop distance.
//   R6  pointercancel, lostpointercapture, blur, visibility loss and a mouse move with buttons == 0 end the
//       gesture as CANCEL, never as a release.
//   R7  Two-finger maths runs once per animation frame from the newest position of both fingers.

export const K = Object.freeze({
  SLOP: Object.freeze({ mouse: 4, pen: 6, touch: 10 }), // px before a press becomes a drag
  LONG_MS: 450, // stationary press -> long-press
  DOUBLE_MS: 300, // second tap window
  DOUBLE_PX: 30,
  FLICK_WINDOW_MS: 100, // least-squares line fit for the direction
  FLICK_STOP_MS: 40, // newest sample older than this: parked, velocity 0
  FLICK_TAIL_MS: 34, // braked-to-rest check
  FLICK_PEAK_MS: 120, // peak 3-sample speed window
  FLICK_PEAK_CAP: 1.5,
  MOVE_V_MS: 60, // window of the running velocity carried by toolMove events
  PINCH_DEADZONE: 0.04, // |ratio - 1| before zoom engages, then re-anchor
  TWO_FINGER_PAN_DEADZONE: 8, // px of centroid travel before orbit engages, then re-anchor
  WHEEL_Z_PER_PX: 0.0012, // zoom units (0 = ROOM .. 1 = CLOSE) per wheel pixel
  WHEEL_LINE_PX: 16,
  WHEEL_PAGE_PX: 100,
  WHEEL_CLAMP_PX: 100,
  WHEEL_CTRL_GAIN: 8, // trackpad pinch arrives as ctrl + wheel with tiny deltas
  MAX_SAMPLES: 32,
});

const CLAIMS = ['immediate', 'press', 'taps', 'none'];

/**
 * Release velocity in px/s from a list of { t (ms), x, y } samples.
 * Direction: least-squares line over the last 100 ms. Magnitude: peak 3-sample speed in the last 120 ms,
 * capped at 1.5x the fitted speed. Zero when parked (newest sample older than 40 ms) or braked to rest.
 */
export function releaseVelocity(samples, tRelease) {
  const n = samples.length;
  if (n < 2 || !(tRelease - samples[n - 1].t <= K.FLICK_STOP_MS)) return { vx: 0, vy: 0 };
  const w = samples.filter((p) => tRelease - p.t <= K.FLICK_WINDOW_MS);
  let vx;
  let vy;
  if (w.length >= 3) {
    let st = 0, sx = 0, sy = 0, stt = 0, stx = 0, sty = 0;
    const m = w.length;
    for (const p of w) {
      const t = (p.t - tRelease) / 1000;
      st += t; sx += p.x; sy += p.y; stt += t * t; stx += t * p.x; sty += t * p.y;
    }
    const den = m * stt - st * st;
    if (Math.abs(den) < 1e-12) return { vx: 0, vy: 0 };
    vx = (m * stx - st * sx) / den;
    vy = (m * sty - st * sy) / den;
  } else {
    const a = samples[n - 2], b = samples[n - 1];
    const dt = Math.max(1, b.t - a.t) / 1000;
    vx = (b.x - a.x) / dt;
    vy = (b.y - a.y) / dt;
  }
  const mag = Math.hypot(vx, vy);
  if (!(mag >= 1)) return { vx: 0, vy: 0 };
  let tw = samples.filter((p) => tRelease - p.t <= K.FLICK_TAIL_MS);
  if (tw.length < 2) tw = samples.slice(-2);
  const t0 = tw[0], t1 = tw[tw.length - 1];
  const tail = Math.hypot(t1.x - t0.x, t1.y - t0.y) / (Math.max(1, t1.t - t0.t) / 1000);
  if (tail < 0.2 * mag && tail < 150) return { vx: 0, vy: 0 };
  const pw = samples.filter((p) => tRelease - p.t <= K.FLICK_PEAK_MS);
  let peak = 0;
  for (let i = 2; i < pw.length; i++) {
    peak = Math.max(peak, Math.hypot(pw[i].x - pw[i - 2].x, pw[i].y - pw[i - 2].y) / (Math.max(1, pw[i].t - pw[i - 2].t) / 1000));
  }
  const out = Math.min(Math.max(peak, mag), K.FLICK_PEAK_CAP * mag);
  return { vx: (vx / mag) * out, vy: (vy / mag) * out };
}

/** Running velocity (px/s) for move events: plain difference over the last MOVE_V_MS of samples. */
function moveVelocity(samples, tNow) {
  const n = samples.length;
  if (n < 2) return { vx: 0, vy: 0 };
  let i = n - 2;
  while (i > 0 && tNow - samples[i].t < K.MOVE_V_MS) i--;
  const a = samples[i], b = samples[n - 1];
  const dt = (b.t - a.t) / 1000;
  if (!(dt > 0)) return { vx: 0, vy: 0 };
  return { vx: (b.x - a.x) / dt, vy: (b.y - a.y) / dt };
}

/**
 * Wheel event -> zoom delta in z units (positive = zoom in).
 * Lines mode x16, page mode x100, ctrl-wheel (trackpad pinch) x8, |delta| clamped to 100 px per event:
 * one mouse notch is 0.12, about 8 notches from ROOM to CLOSE.
 */
export function wheelDeltaZ(e) {
  let dy = Number(e.deltaY);
  if (!Number.isFinite(dy)) return 0;
  if (e.deltaMode === 1) dy *= K.WHEEL_LINE_PX;
  else if (e.deltaMode === 2) dy *= K.WHEEL_PAGE_PX;
  if (e.ctrlKey) dy *= K.WHEEL_CTRL_GAIN;
  dy = Math.max(-K.WHEEL_CLAMP_PX, Math.min(K.WHEEL_CLAMP_PX, dy));
  const dz = -dy * K.WHEEL_Z_PER_PX;
  return dz === 0 ? 0 : dz; // no negative zero
}

const noop = () => {};

/**
 * Pure arbiter. Records fed to down / move / up / cancel:
 *   { id, x, y, type: 'mouse'|'pen'|'touch', button, buttons, t (ms), shift, alt, ctrl }
 * Call frame(tMs) once per animation frame while pointers are down (R7).
 *
 * @param {object} cfg
 * @param {object} cfg.handlers  see createGestures
 * @param {(x:number,y:number,pointerType:string)=>string} [cfg.claim]  default: always 'press'
 * @param {boolean} [cfg.homeOnDoubleTap=true]  double-tap on an unclaimed spot also calls camHome()
 * @param {string[]} [cfg.orbitModifiers=['alt','shift']]  modifiers that turn a left-button drag into an orbit
 */
export function createArbiter({ handlers = {}, claim, homeOnDoubleTap = true, orbitModifiers = ['alt', 'shift'], setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  const h = (name) => (typeof handlers[name] === 'function' ? handlers[name] : noop);
  const ptrs = new Map(); // id -> { id, x, y, type }
  let st = 'idle'; // idle | pending | tool | cam1 | cam2 | dead
  let g = null; // current single-pointer gesture
  let pinch = null; // two-finger baseline
  let lastTap = null;
  let lastT = 0;

  const emit = (name, ...args) => {
    try {
      h(name)(...args);
    } catch (err) {
      // A throwing handler must never leave the state machine half-way through a transition.
      if (typeof console !== 'undefined') console.error('[gestures] handler "' + name + '" threw', err);
    }
  };

  const toolEvent = (e, extra) => {
    const x = Number.isFinite(e.x) ? e.x : g ? g.lx : 0;
    const y = Number.isFinite(e.y) ? e.y : g ? g.ly : 0;
    return {
      x, y, dx: 0, dy: 0, vx: 0, vy: 0,
      pointerType: e.type || (g ? g.type : 'mouse'),
      time: Number.isFinite(e.t) ? e.t : lastT,
      buttons: e.buttons | 0,
      shift: !!e.shift, alt: !!e.alt, ctrl: !!e.ctrl,
      id: e.id !== undefined ? e.id : g ? g.id : -1,
      x0: g ? g.x0 : x, y0: g ? g.y0 : y,
      claim: g ? g.mode : 'none',
      ...extra,
    };
  };

  const clearLongTimer = () => {
    if (g && g.timer !== null) { clearTimer(g.timer); g.timer = null; }
  };

  const endLong = (e, reason) => {
    if (g && g.long) { g.long = false; emit('longPressEnd', toolEvent(e, { reason })); }
  };

  /** Ends whatever the single pointer was doing as a CANCEL. Never emits toolUp. */
  const cancelSingle = (e, reason) => {
    if (!g) return;
    clearLongTimer();
    const rec = e || { id: g.id, x: g.lx, y: g.ly, type: g.type, t: lastT, buttons: 0 };
    endLong(rec, 'cancel');
    if (st === 'tool') emit('toolCancel', toolEvent(rec, { reason }));
    else if (st === 'cam1') emit('camOrbitEnd', 0, 0);
    g = null;
  };

  const two = () => {
    const [a, b] = [...ptrs.values()];
    return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
  };

  const endCam2 = (vx = 0, vy = 0) => {
    const orbiting = pinch && pinch.panOn;
    pinch = null;
    if (orbiting) emit('camOrbitEnd', vx, vy);
  };

  const wantsOrbit = (e) => orbitModifiers.some((m) => e[m]);

  function down(e) {
    if (!e || !Number.isFinite(e.x) || !Number.isFinite(e.y)) return;
    if (Number.isFinite(e.t)) lastT = e.t;
    if (ptrs.has(e.id)) return; // duplicate pointerdown
    const isTouch = e.type === 'touch';
    if (!isTouch) {
      // Mouse and pen never take part in two-pointer gestures.
      if (st !== 'idle' || ptrs.size) return;
      ptrs.set(e.id, { id: e.id, x: e.x, y: e.y, type: e.type });
      const camButton = (e.type === 'mouse' && e.button !== 0) || (e.button === 0 && wantsOrbit(e)); // R4
      const mode = camButton ? 'none' : resolveClaim(e);
      startSingle(e, mode, camButton);
      return;
    }
    if (st === 'dead' || ptrs.size >= 2) return; // R2, third finger
    if (ptrs.size === 1 && [...ptrs.values()][0].type !== 'touch') return; // finger while the mouse is down
    ptrs.set(e.id, { id: e.id, x: e.x, y: e.y, type: e.type });
    if (ptrs.size === 2) {
      // R1: the second finger takes everything away from the tool.
      const wasCam1 = st === 'cam1';
      if (wasCam1) { g = null; } else cancelSingle(null, 'second-finger');
      g = null;
      st = 'cam2';
      const b = two();
      // A one-finger orbit that grows into two fingers keeps orbiting without a dead zone.
      pinch = { cx0: b.cx, cy0: b.cy, d0: b.d, cx: b.cx, cy: b.cy, d: b.d, zoomOn: false, panOn: wasCam1, samples: [{ t: lastT, x: b.cx, y: b.cy }] };
      return;
    }
    startSingle(e, resolveClaim(e), false);
  }

  function resolveClaim(e) {
    let mode = 'press';
    if (typeof claim === 'function') {
      try { mode = claim(e.x, e.y, e.type); } catch { mode = 'none'; }
    }
    return CLAIMS.includes(mode) ? mode : 'none';
  }

  function startSingle(e, mode, camButton) {
    g = {
      id: e.id, type: e.type, mode, camButton, button: e.button | 0,
      owner: mode === 'none' ? 'camera' : 'tool',
      x0: e.x, y0: e.y, lx: e.x, ly: e.y, t0: e.t,
      samples: [{ t: e.t, x: e.x, y: e.y }],
      long: false, timer: null, moved: false,
    };
    if (mode === 'immediate') {
      st = 'tool';
      emit('toolDown', toolEvent(e, { afterLongPress: false }));
      return;
    }
    st = 'pending';
    if (mode === 'press' || mode === 'taps') {
      const mine = g;
      g.timer = setTimer(() => {
        if (g !== mine || st !== 'pending') return;
        g.timer = null;
        g.long = true;
        emit('longPress', toolEvent({ id: g.id, x: g.lx, y: g.ly, type: g.type, t: g.t0 + K.LONG_MS, buttons: 1 }));
      }, K.LONG_MS);
    }
  }

  function move(e) {
    if (!e || !Number.isFinite(e.x) || !Number.isFinite(e.y)) return;
    if (Number.isFinite(e.t)) lastT = e.t;
    const p = ptrs.get(e.id);
    if (!p) {
      if (e.type !== 'touch' && st === 'idle' && !(e.buttons | 0)) emit('hover', toolEvent(e));
      return;
    }
    if (e.type === 'mouse' && (e.buttons | 0) === 0 && g && g.id === e.id) { cancel(e, 'buttons-lost'); return; } // R6 stuck drag
    const px = p.x, py = p.y;
    p.x = e.x; p.y = e.y;
    if (st === 'cam2') return; // R7: evaluated in frame()
    if (!g || g.id !== e.id) return;
    g.samples.push({ t: e.t, x: e.x, y: e.y });
    if (g.samples.length > K.MAX_SAMPLES) g.samples.shift();
    g.lx = e.x; g.ly = e.y;
    if (st === 'pending') {
      if (Math.hypot(e.x - g.x0, e.y - g.y0) <= (K.SLOP[g.type] ?? K.SLOP.touch)) return;
      clearLongTimer();
      const wasLong = g.long;
      endLong(e, 'drag');
      g.moved = true;
      // R5: the gesture starts here; the slop distance is never replayed as a jump.
      if (g.owner === 'tool' && g.mode === 'press') {
        st = 'tool';
        emit('toolDown', toolEvent(e, { afterLongPress: wasLong }));
      } else {
        g.owner = 'camera';
        st = 'cam1';
      }
      return;
    }
    const dx = e.x - px, dy = e.y - py;
    if (st === 'tool') {
      if (!g.moved && Math.hypot(e.x - g.x0, e.y - g.y0) > (K.SLOP[g.type] ?? K.SLOP.touch)) g.moved = true;
      const v = moveVelocity(g.samples, e.t);
      emit('toolMove', toolEvent(e, { dx, dy, vx: v.vx, vy: v.vy }));
    } else if (st === 'cam1') {
      if (dx !== 0 || dy !== 0) emit('camOrbit', dx, dy, g.type);
    }
  }

  // R7. Each finger fires its own pointermove, one after the other; pinch distance evaluated per EVENT sees
  // finger A moved / finger B not yet, a fake +-8 % zoom wobble on every parallel drag. So: once per frame.
  function frame(tMs) {
    if (Number.isFinite(tMs)) lastT = Math.max(lastT, tMs);
    if (st !== 'cam2' || ptrs.size < 2 || !pinch) return;
    const b = two();
    if (!pinch.zoomOn && pinch.d0 > 1 && Math.abs(b.d / pinch.d0 - 1) > K.PINCH_DEADZONE) { pinch.zoomOn = true; pinch.d = b.d; }
    if (!pinch.panOn && Math.hypot(b.cx - pinch.cx0, b.cy - pinch.cy0) > K.TWO_FINGER_PAN_DEADZONE) { pinch.panOn = true; pinch.cx = b.cx; pinch.cy = b.cy; }
    if (pinch.zoomOn && b.d > 1 && pinch.d > 1 && b.d !== pinch.d) {
      emit('camZoom', { ratio: b.d / pinch.d }, b.cx, b.cy);
      pinch.d = b.d;
    }
    if (pinch && pinch.panOn && (b.cx !== pinch.cx || b.cy !== pinch.cy)) {
      emit('camOrbit', b.cx - pinch.cx, b.cy - pinch.cy, 'touch');
      pinch.cx = b.cx; pinch.cy = b.cy;
    }
    if (pinch) {
      const s = pinch.samples;
      const t = Number.isFinite(tMs) ? tMs : lastT;
      if (!s.length || t > s[s.length - 1].t) { s.push({ t, x: b.cx, y: b.cy }); if (s.length > K.MAX_SAMPLES) s.shift(); }
    }
  }

  function up(e) {
    if (!e || !ptrs.has(e.id)) return;
    if (Number.isFinite(e.t)) lastT = e.t;
    if (st === 'cam2') {
      frame(e.t); // flush the last positions before a finger leaves
      const v = pinch && pinch.panOn ? releaseVelocity(pinch.samples, e.t) : { vx: 0, vy: 0 };
      ptrs.delete(e.id);
      endCam2(v.vx, v.vy);
      st = ptrs.size ? 'dead' : 'idle'; // R2
      return;
    }
    ptrs.delete(e.id);
    if (st === 'dead') { if (!ptrs.size) st = 'idle'; return; }
    if (!g || g.id !== e.id) { if (!ptrs.size) st = 'idle'; return; }
    clearLongTimer();
    const x = Number.isFinite(e.x) ? e.x : g.lx;
    const y = Number.isFinite(e.y) ? e.y : g.ly;
    const rec = { ...e, x, y };
    if (st === 'pending') {
      if (g.camButton) {
        // right / middle / modifier click without a drag: nothing
      } else if (g.long) {
        endLong(rec, 'up');
      } else {
        const ev = toolEvent(rec);
        emit('tap', ev);
        if (lastTap && e.t - lastTap.t <= K.DOUBLE_MS && Math.hypot(x - lastTap.x, y - lastTap.y) <= K.DOUBLE_PX) {
          const both = lastTap.claim === 'none' && g.mode === 'none';
          lastTap = null;
          emit('doubleTap', toolEvent(rec));
          if (both && homeOnDoubleTap) emit('camHome');
        } else lastTap = { t: e.t, x, y, claim: g.mode };
      }
    } else if (st === 'tool') {
      const last = g.samples[g.samples.length - 1];
      if (last.x !== x || last.y !== y) g.samples.push({ t: e.t, x, y });
      const v = releaseVelocity(g.samples, e.t);
      emit('toolUp', toolEvent(rec, { dx: x - last.x, dy: y - last.y, vx: v.vx, vy: v.vy, moved: g.moved, duration: e.t - g.t0 }));
    } else if (st === 'cam1') {
      const v = releaseVelocity(g.samples, e.t);
      emit('camOrbitEnd', v.vx, v.vy);
    }
    g = null;
    st = ptrs.size ? 'dead' : 'idle';
  }

  /** pointercancel / lostpointercapture (pass the record) or blur / visibility loss / disable (no argument). */
  function cancel(e, reason = 'cancel') {
    const all = !e || e.id === undefined;
    if (!all && !ptrs.has(e.id)) return;
    if (!all && Number.isFinite(e.t)) lastT = e.t;
    if (st === 'cam2') {
      if (all) ptrs.clear(); else ptrs.delete(e.id);
      endCam2(0, 0);
      st = ptrs.size ? 'dead' : 'idle';
      return;
    }
    if (all) {
      cancelSingle(null, reason);
      ptrs.clear();
      st = 'idle';
      return;
    }
    ptrs.delete(e.id);
    if (g && g.id === e.id) cancelSingle(Number.isFinite(e.x) && Number.isFinite(e.y) ? e : null, reason);
    st = ptrs.size ? 'dead' : 'idle';
  }

  function wheel(e) {
    const dz = wheelDeltaZ(e);
    if (dz !== 0) emit('camZoom', { deltaZ: dz }, e.x, e.y);
  }

  return {
    down, move, up, cancel, frame, wheel,
    get state() { return st; },
    get pointerCount() { return ptrs.size; },
    /** True while frame() has work to do (two fingers down). */
    get needsFrame() { return st === 'cam2'; },
  };
}

/**
 * DOM wiring around the arbiter.
 *
 * handlers (all optional, plain callbacks):
 *   toolDown(ev)  toolMove(ev)  toolUp(ev)  toolCancel(ev)
 *   hover(ev)  tap(ev)  doubleTap(ev)  longPress(ev)  longPressEnd(ev)
 *   camOrbit(dxPx, dyPx, pointerType)  camOrbitEnd(vxPx, vyPx)  camZoom({ deltaZ } | { ratio }, cx, cy)  camHome()
 *
 * options:
 *   claim(x, y, pointerType) -> 'immediate' | 'press' | 'taps' | 'none'   (default: 'press' everywhere)
 *   homeOnDoubleTap (true)   orbitModifiers (['alt', 'shift'])   focusOnDown (true)
 *   window, document (default: globals), raf / caf (default: requestAnimationFrame / cancelAnimationFrame)
 *
 * @returns {{ dispose(): void, setEnabled(on: boolean): void, cancelAll(): void, frame(tMs?: number): void, state: string }}
 */
export function createGestures({ element, handlers = {}, options = {} } = {}) {
  if (!element) throw new Error('createGestures: element is required');
  const win = options.window ?? (typeof window !== 'undefined' ? window : null);
  const doc = options.document ?? (typeof document !== 'undefined' ? document : null);
  const raf = options.raf ?? (win && win.requestAnimationFrame ? win.requestAnimationFrame.bind(win) : null);
  const caf = options.caf ?? (win && win.cancelAnimationFrame ? win.cancelAnimationFrame.bind(win) : null);
  const focusOnDown = options.focusOnDown !== false;

  const arb = createArbiter({
    handlers,
    claim: options.claim,
    homeOnDoubleTap: options.homeOnDoubleTap,
    orbitModifiers: options.orbitModifiers,
    setTimer: options.setTimer ?? setTimeout,
    clearTimer: options.clearTimer ?? clearTimeout,
  });

  let enabled = true;
  let disposed = false;
  let rect = null;
  let rafId = null;
  const saved = {};

  // No default scrolling, zooming, text selection or long-press callout on the canvas.
  if (element.style) {
    for (const [k, v] of [['touchAction', 'none'], ['userSelect', 'none'], ['webkitUserSelect', 'none'], ['webkitTouchCallout', 'none'], ['webkitTapHighlightColor', 'transparent']]) {
      saved[k] = element.style[k];
      element.style[k] = v;
    }
  }

  const refreshRect = () => { rect = element.getBoundingClientRect ? element.getBoundingClientRect() : { left: 0, top: 0 }; };
  const invalidateRect = () => { rect = null; };
  const norm = (e) => {
    if (!rect) refreshRect();
    return {
      id: e.pointerId, x: e.clientX - rect.left, y: e.clientY - rect.top,
      type: e.pointerType === 'touch' || e.pointerType === 'pen' ? e.pointerType : 'mouse',
      button: e.button, buttons: e.buttons, t: e.timeStamp,
      shift: !!e.shiftKey, alt: !!e.altKey, ctrl: !!e.ctrlKey || !!e.metaKey,
    };
  };

  const tick = (t) => {
    rafId = null;
    if (disposed) return;
    arb.frame(t);
    if (arb.needsFrame) schedule();
  };
  const schedule = () => { if (raf && rafId === null && arb.needsFrame) rafId = raf(tick); };

  const onDown = (e) => {
    if (!enabled) return;
    refreshRect();
    try { element.setPointerCapture?.(e.pointerId); } catch { /* pointer already gone */ }
    if (focusOnDown && doc && doc.activeElement !== element) {
      try { element.focus?.({ preventScroll: true }); } catch { /* not focusable */ }
    }
    if (e.pointerType === 'mouse' && e.button === 1) e.preventDefault?.(); // no middle-click autoscroll
    arb.down(norm(e));
    schedule();
  };
  const onMove = (e) => { if (enabled) arb.move(norm(e)); };
  const onUp = (e) => {
    if (!enabled) return;
    arb.up(norm(e));
    try { element.releasePointerCapture?.(e.pointerId); } catch { /* already released */ }
  };
  const onCancel = (e) => { if (enabled) arb.cancel(norm(e), 'pointercancel'); };
  // Fires after every normal pointerup too; by then the arbiter has forgotten the pointer and ignores it.
  const onLost = (e) => { if (enabled) arb.cancel(norm(e), 'lostcapture'); };
  const onLeave = (e) => {
    // Mouse left the element without a button down: tell the tool the pointer is gone.
    if (enabled && e.pointerType !== 'touch' && arb.state === 'idle' && typeof handlers.hoverEnd === 'function') handlers.hoverEnd();
  };
  const onWheel = (e) => {
    e.preventDefault?.(); // otherwise the host page scrolls (or ctrl-wheel zooms the page)
    if (!enabled) return;
    if (!rect) refreshRect();
    arb.wheel({ deltaY: e.deltaY, deltaMode: e.deltaMode, ctrlKey: e.ctrlKey, x: e.clientX - rect.left, y: e.clientY - rect.top });
  };
  const prevent = (e) => { e.preventDefault?.(); };
  const onTouchStart = (e) => { if (e.cancelable !== false) e.preventDefault?.(); }; // older iOS: no page pan / zoom
  const onBlur = () => { arb.cancel(undefined, 'blur'); };
  const onVisibility = () => { if (doc && (doc.hidden || doc.visibilityState === 'hidden')) arb.cancel(undefined, 'hidden'); };
  const onPageHide = () => { arb.cancel(undefined, 'hidden'); };

  const el = [
    ['pointerdown', onDown], ['pointermove', onMove], ['pointerup', onUp], ['pointercancel', onCancel],
    ['lostpointercapture', onLost], ['pointerleave', onLeave],
    ['wheel', onWheel, { passive: false }], ['contextmenu', prevent],
    ['touchstart', onTouchStart, { passive: false }],
    ['gesturestart', prevent], ['gesturechange', prevent], ['dragstart', prevent], ['selectstart', prevent],
  ];
  for (const [type, fn, opt] of el) element.addEventListener(type, fn, opt);
  const winL = [['blur', onBlur], ['pagehide', onPageHide], ['resize', invalidateRect], ['scroll', invalidateRect, { passive: true, capture: true }]];
  if (win && win.addEventListener) for (const [type, fn, opt] of winL) win.addEventListener(type, fn, opt);
  if (doc && doc.addEventListener) doc.addEventListener('visibilitychange', onVisibility);

  return {
    dispose() {
      if (disposed) return;
      arb.cancel(undefined, 'dispose');
      disposed = true;
      if (rafId !== null && caf) caf(rafId);
      rafId = null;
      for (const [type, fn, opt] of el) element.removeEventListener(type, fn, opt);
      if (win && win.removeEventListener) for (const [type, fn, opt] of winL) win.removeEventListener(type, fn, opt);
      if (doc && doc.removeEventListener) doc.removeEventListener('visibilitychange', onVisibility);
      if (element.style) for (const k of Object.keys(saved)) element.style[k] = saved[k];
    },
    /** Disabling cancels whatever is in flight; while disabled nothing is emitted (the wheel is still swallowed). */
    setEnabled(on) {
      on = !!on;
      if (on === enabled) return;
      if (!on) arb.cancel(undefined, 'disabled');
      enabled = on;
    },
    cancelAll() { arb.cancel(undefined, 'cancelAll'); },
    /** Optional: run the two-finger maths now (the arbiter also does it by itself on requestAnimationFrame). */
    frame(tMs) { arb.frame(tMs); },
    invalidateRect,
    get state() { return arb.state; },
    get enabled() { return enabled; },
  };
}
