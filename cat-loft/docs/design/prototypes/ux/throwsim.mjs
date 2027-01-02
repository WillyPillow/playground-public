// Which release-velocity estimator makes a flick-throw feel right?
// Synthetic flicks (mouse 60 Hz, touch 60/120 Hz) with realistic defects:
//  - position noise, timestamp jitter
//  - "lift hook": finger slows and veers during the last 15-40 ms before lift
//  - "stop then release": user parks the toy then lets go (must NOT throw)
// Intended velocity = peak velocity vector of the stroke.

let seed = 12345;
const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const gauss = () => { let u = 0, v = 0; while (u === 0) u = rnd(); v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const R = (a, b) => a + (b - a) * rnd();

function makeFlick({ hz, kind }) {
  // returns {samples:[{t,x,y}], tRelease, intended:{vx,vy}}
  const Vp = R(500, 3200);                 // px/s peak
  const Ta = R(0.10, 0.22);                // accel time
  const dir = R(0, Math.PI * 2);
  const hookAng = kind === 'sloppy' ? R(-0.6, 0.6) : 0;       // up to ~35 deg veer
  const Td = kind === 'sloppy' ? R(0.015, 0.045) : 0;         // decel phase before lift
  const endFrac = kind === 'sloppy' ? R(0.25, 0.8) : 1;       // speed fraction at lift
  const hold = kind === 'parked' ? R(0.05, 0.25) : 0;         // stationary before release ('braked' = released the instant it stops)
  const Tdec = (kind === 'parked' || kind === 'braked') ? R(0.02, 0.12) : 0;   // brake to zero (abrupt..gentle)
  const total = Ta + Td + Tdec + hold;
  // continuous trajectory integrated at 1 kHz
  let x = 0, y = 0; const path = [];
  for (let i = 0; i <= Math.round(total * 1000); i++) {
    const t = i / 1000; let sp, a = dir;
    if (t <= Ta) { const u = t / Ta; sp = Vp * (u * u * (3 - 2 * u)); }
    else if (t <= Ta + Td) { const u = (t - Ta) / Td; sp = Vp * (1 + (endFrac - 1) * u); a = dir + hookAng * u; }
    else if (t <= Ta + Td + Tdec) { const u = (t - Ta - Td) / Tdec; sp = Vp * (1 - u) * (1 - u); }
    else sp = 0;
    x += Math.cos(a) * sp / 1000; y += Math.sin(a) * sp / 1000;
    path.push({ t, x, y });
  }
  // sample at device rate with jitter + noise; a parked pointer emits no moves while stationary (as real devices do)
  const samples = []; const dt = 1 / hz; let t = R(0, dt); let last = null;
  while (t < total) {
    const tj = Math.min(total, Math.max(0, t + gauss() * 0.0015));
    const p = path[Math.min(path.length - 1, Math.round(tj * 1000))];
    const moving = tj <= Ta + Td + Tdec + 1e-9;      // a stationary pointer emits no move events
    const s = { t: tj, x: Math.round((p.x + gauss() * 0.6) * 2) / 2, y: Math.round((p.y + gauss() * 0.6) * 2) / 2 };
    if (moving && (!last || Math.hypot(s.x - last.x, s.y - last.y) >= 0.5)) { samples.push(s); last = s; }
    t += dt;
  }
  return { samples, tRelease: total, intended: { vx: Math.cos(dir) * Vp, vy: Math.sin(dir) * Vp }, Vp, kind };
}

// ---- estimators: (samples, tRelease) -> {vx,vy}
const win = (s, tR, ms) => s.filter(p => tR - p.t <= ms / 1000);
function lastTwo(s) { if (s.length < 2) return { vx: 0, vy: 0 }; const a = s[s.length - 2], b = s[s.length - 1]; const dt = Math.max(1e-3, b.t - a.t); return { vx: (b.x - a.x) / dt, vy: (b.y - a.y) / dt }; }
function endpoints(ms) { return (s, tR) => { const w = win(s, tR, ms); if (w.length < 2) return { vx: 0, vy: 0 }; const a = w[0], b = w[w.length - 1]; const dt = Math.max(1e-3, b.t - a.t); return { vx: (b.x - a.x) / dt, vy: (b.y - a.y) / dt }; }; }
function lsq(ms, tau = 0, stopMs = 0) {
  return (s, tR) => {
    if (stopMs && (s.length === 0 || tR - s[s.length - 1].t > stopMs / 1000)) return { vx: 0, vy: 0 };
    const w = win(s, tR, ms); if (w.length < 3) return w.length === 2 ? lastTwo(w) : { vx: 0, vy: 0 };
    let sw = 0, st = 0, sx = 0, sy = 0, stt = 0, stx = 0, sty = 0;
    for (const p of w) { const wt = tau ? Math.exp(-(tR - p.t) / (tau / 1000)) : 1; const t = p.t - tR; sw += wt; st += wt * t; sx += wt * p.x; sy += wt * p.y; stt += wt * t * t; stx += wt * t * p.x; sty += wt * t * p.y; }
    const den = sw * stt - st * st; if (Math.abs(den) < 1e-12) return { vx: 0, vy: 0 };
    return { vx: (sw * stx - st * sx) / den, vy: (sw * sty - st * sy) / den };
  };
}
function peakHold(ms, stopMs) {
  // direction from LSQ over the window, magnitude = max 3-sample speed in the window
  const dirEst = lsq(ms, 0, stopMs);
  return (s, tR) => {
    const d = dirEst(s, tR); const dm = Math.hypot(d.vx, d.vy); if (dm < 1) return { vx: 0, vy: 0 };
    const w = win(s, tR, ms + 20); let best = 0;
    for (let i = 2; i < w.length; i++) { const a = w[i - 2], b = w[i]; const sp = Math.hypot(b.x - a.x, b.y - a.y) / Math.max(1e-3, b.t - a.t); if (sp > best) best = sp; }
    const m = Math.max(dm, best); return { vx: d.vx / dm * m, vy: d.vy / dm * m };
  };
}
function proposed(s, tR) {
  if (s.length < 2 || tR - s[s.length - 1].t > 0.040) return { vx: 0, vy: 0 };            // rule 1: parked
  const v = lsq(100)(s, tR); const m = Math.hypot(v.vx, v.vy); if (m < 1) return { vx: 0, vy: 0 };
  const tailW = win(s, tR, 34); const tw = tailW.length >= 2 ? tailW : s.slice(-2);
  const a = tw[0], b = tw[tw.length - 1];
  const tail = Math.hypot(b.x - a.x, b.y - a.y) / Math.max(1e-3, b.t - a.t);
  if (tail < 0.2 * m && tail < 150) return { vx: 0, vy: 0 };                               // rule 2: braked to rest
  const w = win(s, tR, 120); let peak = 0;
  for (let i = 2; i < w.length; i++) { const p0 = w[i - 2], p1 = w[i]; peak = Math.max(peak, Math.hypot(p1.x - p0.x, p1.y - p0.y) / Math.max(1e-3, p1.t - p0.t)); }
  const mag = Math.min(Math.max(peak, m), 1.5 * m);                                        // rule 3: bounded peak-hold
  return { vx: v.vx / m * mag, vy: v.vy / m * mag };
}
const estimators = {
  'PROPOSED (see appendix)  ': proposed,
  'last 2 samples           ': (s, tR) => lastTwo(s),
  'endpoints, 100 ms        ': endpoints(100),
  'LSQ line 100 ms          ': lsq(100),
  'LSQ line 100 ms, stop 40 ': lsq(100, 0, 40),
  'LSQ line 80 ms, stop 40  ': lsq(80, 0, 40),
  'LSQ 120 ms, tau 50, stop ': lsq(120, 50, 40),
  'peak-hold 100 ms, stop 40': peakHold(100, 40),
};

function evalSet(label, hz, kind, N = 4000) {
  console.log(`\n${label}  (${hz} Hz, ${kind}, n=${N})`);
  console.log('  estimator                   speed err med / p90 (%)   dir err med / p90 (deg)   reads as throw (>=300 px/s)');
  for (const [name, est] of Object.entries(estimators)) {
    seed = 777; const sErr = [], dErr = []; let throws = 0;
    for (let i = 0; i < N; i++) {
      const f = makeFlick({ hz, kind }); const v = est(f.samples, f.tRelease);
      const m = Math.hypot(v.vx, v.vy); if (m >= 300) throws++;
      sErr.push(Math.abs(m - f.Vp) / f.Vp * 100);
      const dot = (v.vx * f.intended.vx + v.vy * f.intended.vy) / (Math.max(1e-6, m) * f.Vp);
      dErr.push(m < 1 ? 180 : Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI);
    }
    sErr.sort((a, b) => a - b); dErr.sort((a, b) => a - b);
    const q = (a, p) => a[Math.floor(a.length * p)];
    console.log('  ' + name, ' ', q(sErr, .5).toFixed(0).padStart(4), '/', q(sErr, .9).toFixed(0).padStart(4), '            ', q(dErr, .5).toFixed(1).padStart(5), '/', q(dErr, .9).toFixed(1).padStart(5), '            ', (throws / N * 100).toFixed(1) + '%');
  }
}
evalSet('CLEAN FLICK', 60, 'clean');
evalSet('SLOPPY FLICK (finger slows + hooks before lift)', 60, 'sloppy');
evalSet('SLOPPY FLICK (finger slows + hooks before lift)', 120, 'sloppy');
evalSet('PARKED 50-250 ms THEN RELEASED (should NOT throw)', 60, 'parked');
evalSet('BRAKED TO REST, RELEASED AT ONCE (should be a drop or a very gentle toss)', 60, 'braked');
