// Audio Lab: "hearing" the synthesised sounds without ears.
//
//   dev/audio-lab.html?sound=<name>[&pitch=1.2&rasp=0.5&intensity=0.9...][&from=1&to=2][&fft=1024]
//       renders one sound with an OfflineAudioContext, draws its waveform and a log-frequency spectrogram
//       and puts the measurements in window.__lab.
//   ?sound=all[&group=voice|fx|ui|ambience|music]   contact sheet of every sound
//   ?sound=engine        drives the real engine through a simulated minute on an OfflineAudioContext
//   ?sound=engine-live   the engine on a real AudioContext (needs a click, or autoplay allowed)
//
// window.__ready becomes true when the page is done; window.__lab holds the results.
import { SOUNDS, stats } from '../src/audio/synth.js';
import { Emitter } from '../src/core/events.js';
import { VOCAL_KINDS } from '../src/sim/types.js';

const query = new URLSearchParams(location.search);
const SR = 48000;
const canvas = document.getElementById('c');
const g = canvas.getContext('2d');
const info = document.getElementById('info');
const F_MIN = 40;
const F_MAX = 20000;

function queryParams() {
  const out = {};
  for (const [k, v] of query) {
    if (['sound', 'from', 'to', 'fft', 'group'].includes(k)) continue;
    const n = Number(v);
    out[k] = v !== '' && Number.isFinite(n) ? n : v;
  }
  return out;
}

// ------------------------------------------------------------------------------------------ rendering

async function renderSound(name, extra = {}) {
  const entry = SOUNDS[name];
  if (!entry) throw new Error(`unknown sound "${name}"`);
  const params = { ...entry.params, ...extra };
  const seconds = entry.render ?? entry.dur[1] + 0.5;
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * SR), SR);
  const before = stats.liveNodes;
  const patch = entry.fn(ctx, ctx.destination, 0.05, params);
  const scheduled = patch.duration;
  const buffer = await ctx.startRendering();
  await new Promise((r) => setTimeout(r, 40)); // let the last onended callbacks release their nodes
  return { name, entry, buffer, scheduled, leak: stats.liveNodes - before };
}

// ------------------------------------------------------------------------------------------ analysis

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k;
        const b = a + half;
        const xr = re[b] * cr - im[b] * ci;
        const xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

const hannCache = new Map();
function hann(n) {
  let w = hannCache.get(n);
  if (!w) {
    w = new Float32Array(n);
    for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    hannCache.set(n, w);
  }
  return w;
}

/** Fundamental-frequency track by autocorrelation. Returns [{ t, f, clarity }] for voiced frames. */
function trackPitch(mono, sr, fmin, fmax, gate) {
  let win = 1024;
  while (win < (3 * sr) / fmin && win < 16384) win <<= 1;
  const hop = Math.max(256, win >> 3);
  const w = hann(win);
  const re = new Float32Array(win * 2);
  const im = new Float32Array(win * 2);
  const lagMin = Math.max(2, Math.floor(sr / fmax));
  const lagMax = Math.min(win - 2, Math.ceil(sr / fmin));
  const track = [];
  for (let start = 0; start + win <= mono.length; start += hop) {
    let energy = 0;
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < win; i++) {
      const v = mono[start + i] * w[i];
      re[i] = v;
      energy += v * v;
    }
    if (Math.sqrt(energy / win) < gate) continue;
    fft(re, im);
    for (let i = 0; i < re.length; i++) {
      re[i] = re[i] * re[i] + im[i] * im[i];
      im[i] = 0;
    }
    fft(re, im); // power spectrum -> autocorrelation (real, even)
    const r0 = re[0] || 1;
    let best = -1;
    let bestV = 0;
    for (let lag = lagMin; lag <= lagMax; lag++) {
      const v = re[lag];
      if (v > re[lag - 1] && v >= re[lag + 1] && v > bestV) {
        bestV = v;
        best = lag;
      }
    }
    if (best < 0) continue;
    // prefer the shortest lag that is nearly as good: avoids reporting an octave too low
    for (let lag = lagMin; lag < best; lag++) {
      const v = re[lag];
      if (v > re[lag - 1] && v >= re[lag + 1] && v > bestV * 0.88) {
        best = lag;
        bestV = v;
        break;
      }
    }
    const clarity = bestV / r0;
    if (clarity < 0.35) continue;
    const a = re[best - 1];
    const b = re[best];
    const c = re[best + 1];
    const shift = a - 2 * b + c !== 0 ? (0.5 * (a - c)) / (a - 2 * b + c) : 0;
    track.push({ t: (start + win / 2) / sr, f: sr / (best + shift), clarity });
  }
  return track;
}

const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[s.length >> 1];
};

/** Everything measurable about a rendered buffer, plus the spectrogram used to draw it. */
function analyze(buffer, entry = {}, opts = {}) {
  const sr = buffer.sampleRate;
  const L = buffer.getChannelData(0);
  const R = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : L;
  const n = L.length;
  const mono = new Float32Array(n);
  let peak = 0;
  let nan = 0;
  let clipped = 0;
  for (let i = 0; i < n; i++) {
    const a = L[i];
    const b = R[i];
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
      nan++;
      continue;
    }
    const m = Math.max(Math.abs(a), Math.abs(b));
    if (m > peak) peak = m;
    if (m >= 0.999) clipped++;
    mono[i] = (a + b) / 2;
  }
  const gate = Math.max(peak * 0.02, 1e-4);
  let first = -1;
  let last = -1;
  for (let i = 0; i < n; i++) {
    if (Math.abs(L[i]) > gate || Math.abs(R[i]) > gate) {
      if (first < 0) first = i;
      last = i;
    }
  }
  const duration = first < 0 ? 0 : (last - first + 1) / sr;
  let sum = 0;
  for (let i = Math.max(0, first); i <= last; i++) sum += (L[i] * L[i] + R[i] * R[i]) / 2;
  const rms = first < 0 ? 0 : Math.sqrt(sum / (last - first + 1));

  // spectrogram
  const lowPitched = entry.pitch && entry.pitch[0] < 80;
  const size = opts.fft ?? (lowPitched ? 1024 : 2048);
  const hop = Math.max(64, Math.ceil(n / (opts.frames ?? 1100)));
  const frames = Math.floor(n / hop) + 1;
  const bins = size >> 1;
  const w = hann(size);
  const re = new Float32Array(size);
  const im = new Float32Array(size);
  const spec = new Float32Array(frames * bins);
  const avg = new Float64Array(bins);
  let maxDb = -200;
  for (let f = 0; f < frames; f++) {
    const centre = f * hop;
    im.fill(0);
    for (let i = 0; i < size; i++) {
      const k = centre - (size >> 1) + i;
      re[i] = k >= 0 && k < n ? mono[k] * w[i] : 0;
    }
    fft(re, im);
    for (let b = 0; b < bins; b++) {
      const p = (re[b] * re[b] + im[b] * im[b]) / ((size * size) / 16); // a full-scale sine reads about 0 dB
      avg[b] += p;
      const db = 10 * Math.log10(p + 1e-14);
      spec[f * bins + b] = db;
      if (db > maxDb) maxDb = db;
    }
  }
  let cNum = 0;
  let cDen = 0;
  let lowBand = 0;
  for (let b = 1; b < bins; b++) {
    const hz = (b * sr) / size;
    cNum += hz * avg[b];
    cDen += avg[b];
    if (hz >= 80 && hz <= 400) lowBand += avg[b];
  }
  const centroid = cDen > 0 ? cNum / cDen : 0;

  const out = {
    duration: +duration.toFixed(3),
    start: first < 0 ? 0 : +(first / sr).toFixed(3),
    peak: +peak.toFixed(4),
    rms: +rms.toFixed(4),
    centroid: Math.round(centroid),
    band80to400: +(cDen > 0 ? lowBand / cDen : 0).toFixed(3),
    nan,
    clipped,
    silent: peak < 1e-4,
  };
  let track = [];
  if (entry.pitch) {
    track = trackPitch(mono, sr, entry.pitch[0], entry.pitch[1], Math.max(peak * 0.03, 1e-4));
    if (track.length) {
      const fs = track.map((p) => p.f);
      const third = Math.max(1, Math.round(track.length / 5));
      out.f0 = {
        start: Math.round(median(fs.slice(0, third))),
        peak: Math.round(Math.max(...fs)),
        min: Math.round(Math.min(...fs)),
        end: Math.round(median(fs.slice(-third))),
        median: Math.round(median(fs)),
        voicedFrames: track.length,
        peakAt: +track[fs.indexOf(Math.max(...fs))].t.toFixed(2),
      };
    }
  }
  return { measures: out, spec, frames, bins, hop, size, sr, maxDb, mono, L, R, track };
}

// ------------------------------------------------------------------------------------------ drawing

const STOPS = [[0, 0, 4], [40, 11, 84], [101, 21, 110], [159, 42, 99], [212, 72, 66], [245, 125, 21], [250, 193, 39], [252, 255, 164]];
function colour(x, out, o) {
  const t = Math.min(0.9999, Math.max(0, x)) * (STOPS.length - 1);
  const i = Math.floor(t);
  const k = t - i;
  const a = STOPS[i];
  const b = STOPS[i + 1];
  out[o] = a[0] + (b[0] - a[0]) * k;
  out[o + 1] = a[1] + (b[1] - a[1]) * k;
  out[o + 2] = a[2] + (b[2] - a[2]) * k;
  out[o + 3] = 255;
}

function niceStep(span, target) {
  const raw = span / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const r = raw / mag;
  return (r < 1.5 ? 1 : r < 3.5 ? 2 : r < 7.5 ? 5 : 10) * mag;
}

function drawPanel(x, y, w, h, title, a, opts = {}) {
  const compact = !!opts.compact;
  const left = compact ? 30 : 46;
  const bottom = compact ? 12 : 18;
  const top = compact ? 14 : 20;
  const waveH = Math.round((h - top - bottom) * (compact ? 0.2 : 0.22));
  const px = x + left;
  const pw = w - left - 6;
  const wy = y + top;
  const sy = wy + waveH + 3;
  const sh = h - top - bottom - waveH - 3;
  const total = a.mono.length / a.sr;
  const t0 = opts.from ?? 0;
  const t1 = opts.to ?? total;

  g.fillStyle = '#1c1924';
  g.fillRect(x, y, w, h);
  g.fillStyle = '#e8e2d8';
  g.font = `${compact ? 10 : 12}px ui-monospace, Menlo, monospace`;
  g.textBaseline = 'top';
  g.textAlign = 'left';
  g.fillText(title, x + 4, y + 2, w - 8);

  // waveform (min / max per pixel column), full scale marked
  g.fillStyle = '#0d0c11';
  g.fillRect(px, wy, pw, waveH);
  g.fillStyle = '#7fd4c1';
  const mid = wy + waveH / 2;
  for (let c = 0; c < pw; c++) {
    const i0 = Math.floor(((t0 + ((t1 - t0) * c) / pw) * a.sr));
    const i1 = Math.max(i0 + 1, Math.floor((t0 + ((t1 - t0) * (c + 1)) / pw) * a.sr));
    let lo = 0;
    let hi = 0;
    for (let i = i0; i < i1 && i < a.L.length; i++) {
      const v = a.L[i];
      const u = a.R[i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
      if (u < lo) lo = u;
      if (u > hi) hi = u;
    }
    g.fillRect(px + c, mid - hi * (waveH / 2), 1, Math.max(1, (hi - lo) * (waveH / 2)));
  }
  g.fillStyle = '#8c8496';
  g.textAlign = 'right';
  g.textBaseline = 'middle';
  if (!compact) {
    g.fillText('+1', px - 4, wy + 4);
    g.fillText('-1', px - 4, wy + waveH - 4);
  }

  // spectrogram, log frequency
  const img = g.createImageData(pw, sh);
  const range = opts.range ?? 72;
  const floor = a.maxDb - range;
  const lf = Math.log(F_MAX / F_MIN);
  const binOf = (row) => (F_MIN * Math.exp(lf * (1 - row / sh)) * a.size) / a.sr;
  for (let c = 0; c < pw; c++) {
    const f = Math.min(a.frames - 1, Math.max(0, Math.round(((t0 + ((t1 - t0) * (c + 0.5)) / pw) * a.sr) / a.hop)));
    const base = f * a.bins;
    for (let r = 0; r < sh; r++) {
      const bHi = binOf(r);
      const bLo = binOf(r + 1);
      let db;
      if (bHi - bLo <= 1) {
        const b = Math.min(a.bins - 2, Math.max(0, (bHi + bLo) / 2));
        const i = Math.floor(b);
        db = a.spec[base + i] + (a.spec[base + i + 1] - a.spec[base + i]) * (b - i);
      } else {
        db = -200;
        for (let b = Math.max(0, Math.floor(bLo)); b <= Math.min(a.bins - 1, Math.ceil(bHi)); b++) if (a.spec[base + b] > db) db = a.spec[base + b];
      }
      colour((db - floor) / range, img.data, (r * pw + c) * 4);
    }
  }
  g.putImageData(img, px, sy);

  const yOf = (hz) => sy + sh * (1 - Math.log(hz / F_MIN) / lf);
  g.textAlign = 'right';
  g.textBaseline = 'middle';
  for (const hz of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
    const major = hz === 100 || hz === 1000 || hz === 10000;
    g.fillStyle = major ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.13)';
    g.fillRect(px, Math.round(yOf(hz)), pw, 1);
    if (major) {
      g.fillStyle = '#c9c1d3';
      g.fillText(hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`, px - 3, yOf(hz));
    }
  }
  // fundamental-frequency track
  if (a.track.length) {
    g.fillStyle = '#6ef2ff';
    for (const p of a.track) {
      if (p.t < t0 || p.t > t1 || p.f < F_MIN) continue;
      g.fillRect(px + ((p.t - t0) / (t1 - t0)) * pw - 1, yOf(p.f) - 1, 3, 3);
    }
  }
  // time axis
  const step = niceStep(t1 - t0, compact ? 4 : 10);
  g.textAlign = 'center';
  g.textBaseline = 'top';
  for (let t = Math.ceil(t0 / step) * step; t <= t1 + 1e-9; t += step) {
    const cx = px + ((t - t0) / (t1 - t0)) * pw;
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.fillRect(Math.round(cx), sy, 1, sh + 3);
    g.fillStyle = '#c9c1d3';
    g.fillText(`${+t.toFixed(3)}${compact ? '' : ' s'}`, cx, sy + sh + 3);
  }
}

function titleOf(name, m, leak) {
  let s = `${name}  ${m.duration}s  pk ${m.peak}  rms ${m.rms}  c ${m.centroid}Hz`;
  if (m.f0) s += `  f0 ${m.f0.start}>${m.f0.peak}>${m.f0.end}`;
  if (m.nan) s += `  NaN ${m.nan}`;
  if (m.clipped) s += `  CLIP ${m.clipped}`;
  if (leak) s += `  LEAK ${leak}`;
  return s;
}

// ------------------------------------------------------------------------------------------ modes

async function single(name) {
  const r = await renderSound(name, queryParams());
  const fftSize = query.has('fft') ? Number(query.get('fft')) : undefined;
  const a = analyze(r.buffer, r.entry, { fft: fftSize });
  canvas.width = 1280;
  canvas.height = 760;
  drawPanel(0, 0, canvas.width, canvas.height, titleOf(name, a.measures, r.leak), a, {
    from: query.has('from') ? Number(query.get('from')) : undefined,
    to: query.has('to') ? Number(query.get('to')) : undefined,
  });
  window.__lab = { sound: name, ...a.measures, scheduled: +r.scheduled.toFixed(3), leak: r.leak, expected: r.entry.dur, group: r.entry.group };
  info.textContent = JSON.stringify(window.__lab, null, 1);
}

async function sheet() {
  const group = query.get('group');
  const names = Object.keys(SOUNDS).filter((n) => !group || SOUNDS[n].group === group);
  const cols = Math.min(names.length, Number(query.get('cols') ?? 4));
  const cw = 400;
  const ch = 230;
  canvas.width = cols * cw;
  canvas.height = Math.ceil(names.length / cols) * ch;
  g.fillStyle = '#14121a';
  g.fillRect(0, 0, canvas.width, canvas.height);
  const results = {};
  for (let i = 0; i < names.length; i++) {
    const r = await renderSound(names[i], queryParams());
    const a = analyze(r.buffer, r.entry, { frames: 500 });
    drawPanel((i % cols) * cw + 2, Math.floor(i / cols) * ch + 2, cw - 4, ch - 4, titleOf(names[i], a.measures, r.leak), a, { compact: true });
    results[names[i]] = { ...a.measures, leak: r.leak, expected: r.entry.dur, group: r.entry.group };
  }
  window.__lab = { sounds: results };
}

// ---- engine tests

const CATS = [
  { id: 'mochi', name: 'Mochi', genome: { id: 'mochi', voice: { pitch: 1.0, rasp: 0.2 } }, pos: { x: 1.2, y: 0, z: 0.4 }, yaw: 0 },
  { id: 'pixel', name: 'Pixel', genome: { id: 'pixel', voice: { pitch: 1.3, rasp: 0.05 } }, pos: { x: -1.5, y: 0.4, z: -1 }, yaw: 1 },
  { id: 'bear', name: 'Bear', genome: { id: 'bear', voice: { pitch: 0.78, rasp: 0.8 } }, pos: { x: 0, y: 0, z: 1.5 }, yaw: 2 },
];
function catalogue() {
  const pos = () => ({ x: Math.random() * 4 - 2, y: 0, z: Math.random() * 4 - 2 });
  const cat = () => CATS[Math.floor(Math.random() * CATS.length)];
  const toy = (kind) => ({ id: `toy-${kind}`, kind, pos: pos() });
  const prop = (kind) => ({ id: `prop-${kind}`, kind, pos: pos() });
  const list = [
    ['game:start', {}],
    ['env:mode', { mode: 'day' }],
    ['toast', { text: 'hello', kind: 'tip' }],
    ['moment', { id: 'first-pounce', title: 'First pounce', text: '...', cat: cat() }],
    ['tool:change', { tool: 'laser', prev: 'hand' }],
    ['laser:on', { pos: pos() }],
    ['laser:off', {}],
    ['wand:on', {}],
    ['wand:swish', { pos: pos(), speed: 2 + Math.random() * 7 }],
    ['wand:off', {}],
    ['treat:drop', { pos: pos() }],
    ['catnip:drop', { pos: pos() }],
    ['call', { pos: pos() }],
    ['bird:arrive', { pos: pos() }],
    ['bird:chirp', { pos: pos() }],
    ['bird:leave', {}],
    ['cat:behaviour', { cat: cat(), name: 'nap', prev: 'idle' }],
    ['cat:emote', { cat: cat(), emote: 'heart', pos: pos() }],
    ['cat:jump', { cat: cat(), pos: pos(), style: 'leap' }],
    ['cat:land', { cat: cat(), pos: pos(), impact: Math.random() }],
    ['cat:pounce', { cat: cat(), target: null, pos: pos() }],
    ['cat:catch', { cat: cat(), toy: toy('mouse'), pos: pos() }],
    ['cat:miss', { cat: cat(), toy: toy('ball'), pos: pos() }],
    ['cat:bat', { cat: cat(), toy: toy('ball'), pos: pos(), power: Math.random() }],
    ['cat:bite', { cat: cat(), what: 'kibble', pos: pos() }],
    ['cat:bite', { cat: cat(), what: 'treat', pos: pos() }],
    ['cat:lap', { cat: cat(), pos: pos() }],
    ['cat:scratch', { cat: cat(), pos: pos() }],
    ['cat:pet', { cat: cat(), zone: 'head', liking: 0.8, pos: pos() }],
    ['cat:swat', { cat: cat(), pos: pos() }],
    ['cat:sleep', { cat: cat() }],
    ['cat:wake', { cat: cat() }],
    ['cat:zoomies', { cat: cat() }],
    ['cat:box', { cat: cat() }],
    ['cat:greet', { cat: cat() }],
    ['cat:gift', { cat: cat(), toy: toy('mouse') }],
    ['cat:friendship', { cat: cat(), level: 2, prevLevel: 1 }],
    ['cat:friendship', { cat: cat(), level: 1, prevLevel: 2 }],
    ['game:pause', {}],
    ['game:resume', {}],
    ['toy:squeak', { toy: toy('mouse'), pos: pos() }],
    ['toy:jingle', { toy: toy('ball'), pos: pos(), intensity: Math.random() }],
    ['prop:nudge', { prop: prop('mug'), cat: cat(), pos: pos() }],
    ['prop:fall', { prop: prop('mug'), cat: cat(), pos: pos() }],
  ];
  for (const kind of ['ball', 'yarn', 'mouse']) {
    list.push(['toy:throw', { toy: toy(kind), pos: pos(), speed: 3 + Math.random() * 6 }]);
    for (const on of ['floor', 'wall', 'furniture', 'soft']) list.push(['toy:bounce', { toy: toy(kind), pos: pos(), speed: 0.5 + Math.random() * 6, on }]);
  }
  for (const kind of ['mug', 'cup', 'pot', 'pen', 'book', 'ball', 'remote', 'vase']) list.push(['prop:land', { prop: prop(kind), pos: pos(), speed: 2 + Math.random() * 3 }]);
  for (const kind of VOCAL_KINDS) list.push(['cat:vocal', { cat: cat(), kind, intensity: Math.random(), pos: pos() }]);
  // things the simulation should never send, but must not break the audio if it does
  list.push(['cat:vocal', undefined], ['cat:vocal', { cat: null, kind: 'nonsense' }], ['toy:bounce', {}], ['prop:land', { prop: null }], ['cat:land', { impact: NaN }], ['env:mode', {}]);
  return list;
}
const locate = (pos) => {
  if (!pos) return { pan: 0, gain: 1 };
  const d = Math.hypot(pos.x, pos.z);
  return { pan: Math.max(-1, Math.min(1, pos.x / 3)), gain: 1 / (1 + d * 0.25) };
};
const frameAt = (t, purring = true) => ({
  mode: t > 24 && t < 44 ? 'evening' : 'day',
  cats: CATS.map((c, i) => ({
    id: c.id,
    purr: purring ? Math.max(0, Math.sin(t * 0.35 + i * 2)) : 0,
    ...locate(c.pos),
    voice: c.genome.voice,
    asleep: i === 2 && t > 20,
  })),
});

function watchErrors() {
  const seen = [];
  const original = console.error;
  console.error = (...args) => {
    seen.push(args.map(String).join(' '));
    original.apply(console, args);
  };
  window.addEventListener('error', (e) => seen.push(String(e.message)));
  window.addEventListener('unhandledrejection', (e) => seen.push(`unhandled: ${e.reason}`));
  return seen;
}

async function engineOffline() {
  const { createAudio } = await import('../src/audio/audio.js');
  const errors = watchErrors();
  const out = { errors };

  // 1. constructing and using the engine before any gesture must not create an AudioContext
  let made = 0;
  const Real = window.AudioContext;
  window.AudioContext = class extends Real {
    constructor(...args) {
      super(...args);
      made++;
    }
  };
  const bus0 = new Emitter();
  const idle = createAudio({ bus: bus0 });
  idle.update(1 / 60, frameAt(0));
  for (const [type, payload] of catalogue()) bus0.emit(type, payload);
  idle.ui('click');
  idle.setVolume(0.4);
  idle.setMuted(true);
  idle.setMusic(false);
  idle.suspend();
  idle.resume();
  out.contextsBeforeUnlock = made;
  out.settingsBeforeUnlock = { muted: idle.muted, volume: idle.volume, music: idle.music };
  idle.dispose();
  idle.dispose();
  bus0.emit('cat:vocal', { cat: CATS[0], kind: 'meow', intensity: 1 });
  out.listenersAfterDispose = [...bus0.listeners.values()].reduce((n, set) => n + set.size, 0);
  window.AudioContext = Real;

  // 2. a simulated minute of play on an OfflineAudioContext, stepping it 30 times a second
  const seconds = Number(query.get('seconds') ?? 60);
  const ctx = new OfflineAudioContext(2, seconds * SR, SR);
  const bus = new Emitter();
  const audio = createAudio({ bus, locate, contextFactory: () => ctx });
  await audio.unlock();
  await audio.unlock();
  const baseStats = { ...stats };
  const timeline = [];
  let queue = [];
  const quantum = 128 / SR;
  const dt = Math.round(1 / 30 / quantum) * quantum;
  let fired = 0;
  let maxVoices = 0;
  let maxNodes = 0;
  const quietFrom = seconds - 9;
  for (let k = 1; k * dt < seconds - 0.05; k++) {
    const t = k * dt;
    ctx.suspend(t).then(() => {
      try {
        if (t < quietFrom) {
          // one catalogue event every 4 frames, and a deliberate pile-up every 10 s
          if (k % 4 === 0) {
            if (!queue.length) queue = catalogue();
            const [type, payload] = queue.shift();
            bus.emit(type, payload);
            fired++;
          }
          if (k % 300 === 150) {
            for (let i = 0; i < 40; i++) bus.emit('toy:bounce', { toy: { id: `b${i % 5}`, kind: 'ball' }, pos: { x: 0, y: 0, z: 0 }, speed: 5, on: 'floor' });
            for (const c of CATS) bus.emit('cat:vocal', { cat: c, kind: 'meow', intensity: 1, pos: c.pos });
            for (let i = 0; i < 12; i++) audio.ui(['click', 'select', 'open', 'close', 'error'][i % 5]);
            // and a flood that no rate limit catches: the polyphony cap has to
            for (let i = 0; i < 30; i++) audio.preview(['bat', 'lap', 'jingle', 'mew', 'landMug'][i % 5]);
          }
          if (k % 450 === 200) audio.setVolume(0.5 + Math.random() * 0.5);
          if (k === 600) audio.setMuted(true);
          if (k === 630) audio.setMuted(false);
          if (k === 900) audio.setMusic(false);
          if (k === 1000) audio.setMusic(true);
        } else if (k === Math.round(quietFrom / dt) + 1) {
          audio.setVolume(0.8);
          audio.setMusic(false);
        }
        audio.update(dt, frameAt(t, t < quietFrom));
        const s = audio.stats();
        if (k === 1) out.idle = { nodes: stats.liveNodes, patches: stats.livePatches };
        maxVoices = Math.max(maxVoices, s.voices);
        maxNodes = Math.max(maxNodes, stats.liveNodes);
        if (k % 30 === 0) timeline.push({ t: +t.toFixed(1), voices: s.voices, purrs: s.purrs, nodes: stats.liveNodes, patches: stats.livePatches });
      } catch (err) {
        errors.push(`step ${t.toFixed(2)}: ${err?.stack ?? err}`);
      }
      ctx.resume();
    });
  }
  const buffer = await ctx.startRendering();
  await new Promise((r) => setTimeout(r, 100));
  const a = analyze(buffer, {}, { frames: 1200 });
  const end = audio.stats();
  out.minute = {
    seconds,
    eventsFired: fired,
    patchesCreated: stats.totalPatches - baseStats.totalPatches,
    maxVoices,
    maxNodes,
    idle: out.idle,
    baseline: timeline[0],
    end: { voices: end.voices, purrs: end.purrs, nodes: stats.liveNodes, patches: stats.livePatches },
    mix: a.measures,
  };
  out.timeline = timeline;
  audio.dispose();
  out.afterDispose = { nodes: stats.liveNodes, patches: stats.livePatches };
  bus.emit('cat:vocal', { cat: CATS[0], kind: 'meow', intensity: 1 });
  audio.update(dt, frameAt(1));
  audio.ui('click');
  await audio.unlock();

  canvas.width = 1280;
  canvas.height = 620;
  drawPanel(0, 0, 1280, 620, `engine: one simulated minute, master output   pk ${a.measures.peak}  rms ${a.measures.rms}  events ${fired}  max voices ${maxVoices}  max nodes ${maxNodes}`, a, {});
  window.__lab = out;
  info.textContent = JSON.stringify({ ...out, timeline: undefined }, null, 1) + '\n' + timeline.map((r) => JSON.stringify(r)).join('\n');
}

async function engineLive() {
  const { createAudio } = await import('../src/audio/audio.js');
  const errors = watchErrors();
  const out = { errors };
  const bus = new Emitter();
  const audio = createAudio({ bus, locate });
  out.contextBeforeUnlock = audio.context ? 'created' : 'none';
  info.textContent = 'click anywhere to start the live engine test';
  await new Promise((resolve) => {
    window.__go = resolve;
    window.addEventListener('pointerdown', resolve, { once: true });
    if (query.has('auto')) resolve();
  });
  out.unlocked = await audio.unlock();
  out.state = audio.context?.state;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const start = performance.now();
  let t = 0;
  const pump = setInterval(() => {
    t = (performance.now() - start) / 1000;
    audio.update(1 / 60, frameAt(t, t < 5));
  }, 16);
  await sleep(300);
  const base = { nodes: stats.liveNodes, patches: stats.livePatches };
  const time0 = audio.context?.currentTime ?? 0;
  for (const [type, payload] of catalogue()) {
    bus.emit(type, payload);
    await sleep(25);
  }
  audio.ui('select');
  const busy = { nodes: stats.liveNodes, patches: stats.livePatches, ...audio.stats() };
  // visibility change, and a context that was suspended behind our back
  audio.suspend();
  await sleep(200);
  out.stateSuspended = audio.context?.state;
  bus.emit('cat:vocal', { cat: CATS[0], kind: 'meow', intensity: 1, pos: CATS[0].pos });
  audio.resume();
  await sleep(300);
  out.stateResumed = audio.context?.state;
  audio.setMusic(false);
  await sleep(5200); // everything rings out; purrs fade as frame.purr drops to 0 after 5 s
  const quiet = { nodes: stats.liveNodes, patches: stats.livePatches, ...audio.stats() };
  out.timeAdvanced = +((audio.context?.currentTime ?? 0) - time0).toFixed(2);
  out.base = base;
  out.busy = busy;
  out.quiet = quiet;
  clearInterval(pump);
  // a context closed from outside must not break anything, and the next unlock starts a fresh one
  const old = audio.context;
  await old?.close();
  bus.emit('cat:vocal', { cat: CATS[1], kind: 'trill', intensity: 1, pos: CATS[1].pos });
  audio.update(1 / 60, frameAt(1));
  audio.ui('click');
  out.unlockedAgain = await audio.unlock();
  out.freshContext = audio.context !== old && audio.context?.state;
  audio.dispose();
  out.afterDispose = { nodes: stats.liveNodes, patches: stats.livePatches, state: audio.context?.state ?? 'none' };
  window.__lab = out;
  info.textContent = JSON.stringify(out, null, 1);
}

// ------------------------------------------------------------------------------------------ boot

const sound = query.get('sound') ?? 'meow';
const bar = document.getElementById('bar');
bar.innerHTML = `<span>audio lab</span><select id="pick">${['all', 'engine', 'engine-live', ...Object.keys(SOUNDS)].map((n) => `<option${n === sound ? ' selected' : ''}>${n}</option>`).join('')}</select><button id="play">play</button>`;
document.getElementById('pick').addEventListener('change', (e) => {
  location.search = `?sound=${e.target.value}`;
});
// For human ears: play the selected sound on a real context.
let liveCtx = null;
document.getElementById('play').addEventListener('click', () => {
  const entry = SOUNDS[sound];
  if (!entry) return;
  liveCtx ??= new AudioContext();
  liveCtx.resume();
  entry.fn(liveCtx, liveCtx.destination, liveCtx.currentTime + 0.05, { ...entry.params, ...queryParams() });
});

try {
  if (sound === 'all') await sheet();
  else if (sound === 'engine') await engineOffline();
  else if (sound === 'engine-live') await engineLive();
  else await single(sound);
} catch (err) {
  console.error(err?.stack ?? err);
  window.__lab = { error: String(err?.stack ?? err) };
  info.textContent = String(err?.stack ?? err);
}
window.__ready = true;
