// Cat Loft synthesis layer: every sound in the game, built from Web Audio nodes at the moment it is needed.
//
// Everything here is PURE with respect to the game: a sound is a function
//
//     sound(ctx, destination, when, params) -> Patch
//
// that schedules nodes on any BaseAudioContext (live or offline) starting at `when` (context time, clamped
// to "now") and connects them to `destination`. Common params: gain (linear, default 1), pan (-1..1).
// The returned Patch knows when it ends (patch.end), can be cut short (patch.stop(at, fade)) and releases
// all of its nodes by itself when its last source has finished (patch.onended is called then).
//
// The continuous generators (createPurr, createAmbience, createMusic) return small controller objects
// instead; they only schedule ahead when asked to (tick), so they can be rendered offline as well.
//
// No external files, no AudioWorklet: built-in nodes only.
import { clamp, clamp01, lerp } from '../core/math.js';

/** Bookkeeping used by the lab and the engine to prove that nothing leaks. */
export const stats = { liveNodes: 0, livePatches: 0, totalPatches: 0 };

const rand = (a, b) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const vary = (x, amount) => x * (1 + (Math.random() * 2 - 1) * amount);
const num = (x, fallback) => (Number.isFinite(x) ? x : fallback);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// ------------------------------------------------------------------------------------------ shared resources

const noiseCache = new WeakMap();
/** One shared buffer of white noise per context. */
function noiseBuffer(ctx) {
  let buf = noiseCache.get(ctx);
  if (!buf) {
    const len = Math.floor(ctx.sampleRate * 2.5);
    buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    noiseCache.set(ctx, buf);
  }
  return buf;
}

function harmonics(count, ampOf, cosine = false) {
  const real = new Float32Array(count + 1);
  const imag = new Float32Array(count + 1);
  for (let n = 1; n <= count; n++) (cosine ? real : imag)[n] = ampOf(n);
  return [real, imag];
}
const WAVES = {
  // Glottal-style source: every harmonic, falling about 8 dB per octave, so the formants have plenty to carve.
  glottal: () => harmonics(48, (n) => 1 / n ** 1.3),
  // A softer, rounder voice for small sounds.
  soft: () => harmonics(24, (n) => 1 / n ** 1.9),
  // Purr: one narrow pulse per cycle (cosine phases) whose energy sits at harmonics 3..14 of ~26 Hz,
  // i.e. 80 - 370 Hz, where laptop speakers can still reproduce it.
  // The phases are spread a little (a few milliseconds of group delay across the band) so each pulse is a
  // soft "thup" rather than a click: same spectrum, far lower peak, never buzzy.
  purr: () => {
    const real = new Float32Array(31);
    const imag = new Float32Array(31);
    for (let n = 1; n <= 30; n++) {
      const a = Math.exp(-((n - 6.5) ** 2) / 26) + 0.25 / n;
      real[n] = a * Math.cos(0.12 * n * n);
      imag[n] = a * Math.sin(0.12 * n * n);
    }
    return [real, imag];
  },
  // Rubber squeaker reed.
  reed: () => harmonics(16, (n) => (n % 2 ? 1 : 0.45) / n),
};
const waveCache = new WeakMap();
function periodicWave(ctx, name) {
  let map = waveCache.get(ctx);
  if (!map) waveCache.set(ctx, (map = new Map()));
  let w = map.get(name);
  if (!w) {
    const [real, imag] = WAVES[name]();
    w = ctx.createPeriodicWave(real, imag);
    map.set(name, w);
  }
  return w;
}

// ------------------------------------------------------------------------------------------ automation helpers

/** Piecewise curve through [u, value] points (u ascending in 0..1), eased between them. */
function pw(points, ease = true) {
  return (u) => {
    if (u <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++) {
      if (u <= points[i][0]) {
        const [u0, v0] = points[i - 1];
        const [u1, v1] = points[i];
        let k = (u - u0) / (u1 - u0 || 1);
        if (ease) k = k * k * (3 - 2 * k);
        return v0 + (v1 - v0) * k;
      }
    }
    return points[points.length - 1][1];
  };
}

/** Samples fn(u), u in 0..1, into a value curve on `param` over [t, t + dur]. One curve per param only. */
function curve(param, t, dur, fn, n = 64) {
  const arr = new Float32Array(Math.max(2, n | 0));
  const last = arr.length - 1;
  for (let i = 0; i <= last; i++) {
    const v = fn(i / last);
    arr[i] = Number.isFinite(v) ? v : 0;
  }
  param.value = arr[0];
  param.setValueCurveAtTime(arr, t, Math.max(dur, 0.002));
}

/** Percussive envelope: silent before t, linear attack, exponential decay. Returns the time it is inaudible. */
function perc(param, t, peak, attack, tau) {
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, t + attack);
  param.setTargetAtTime(0, t + attack, tau);
  return t + attack + tau * 7;
}

// ------------------------------------------------------------------------------------------ patch

/**
 * The node graph of one sound. Tracks everything it creates so it can be released in one go.
 */
export class Patch {
  /**
   * @param {BaseAudioContext} ctx
   * @param {AudioNode} dest
   * @param {number} [when]  context time; clamped so nothing is ever scheduled in the past
   * @param {{ gain?: number, pan?: number, pannable?: boolean }} [p]
   */
  constructor(ctx, dest, when, p = {}) {
    this.ctx = ctx;
    this.t0 = Math.max(num(when, 0), ctx.currentTime);
    this.end = this.t0;
    this.nodes = [];
    this.sources = [];
    this.done = false;
    /** @type {null | (() => void)} called once, when the patch has released its nodes */
    this.onended = null;
    /** Output gain. Reserved for the level and for stop() fades - sounds never automate it themselves. */
    this.out = this.gain(clamp(num(p.gain, 1), 0, 4));
    this.panner = null;
    const pan = clamp(num(p.pan, 0), -1, 1);
    if ((pan !== 0 || p.pannable) && typeof ctx.createStereoPanner === 'function') {
      this.panner = this.reg(ctx.createStereoPanner());
      this.panner.pan.value = pan;
      this.out.connect(this.panner);
      this.panner.connect(dest);
    } else {
      this.out.connect(dest);
    }
    stats.livePatches++;
    stats.totalPatches++;
  }

  reg(node) {
    this.nodes.push(node);
    stats.liveNodes++;
    return node;
  }

  gain(value = 0) {
    const g = this.ctx.createGain();
    g.gain.value = value;
    return this.reg(g);
  }

  filter(type, freq, q = 0.707, gainDb = 0) {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    f.gain.value = gainDb;
    return this.reg(f);
  }

  _source(node, t0, t1) {
    node.onended = () => this._sourceEnded();
    node.start(t0, ...(node.buffer ? [Math.random() * (node.buffer.duration - 0.1)] : []));
    if (t1 !== undefined) node.stop(t1);
    this.sources.push(node);
    const stopAt = t1 === undefined ? Infinity : t1;
    if (stopAt > this.end) this.end = stopAt;
    return this.reg(node);
  }

  /** Oscillator running from t0 to t1 (omit t1 for a source that runs until stop()). */
  osc(type, freq, t0, t1) {
    const o = this.ctx.createOscillator();
    if (typeof type === 'string') o.type = type;
    else o.setPeriodicWave(type);
    o.frequency.value = freq;
    return this._source(o, t0, t1);
  }

  /** Looping white noise. `rate` < 1 slows it down (and darkens it). */
  noise(t0, t1, rate = 1) {
    const s = this.ctx.createBufferSource();
    s.buffer = noiseBuffer(this.ctx);
    s.loop = true;
    s.playbackRate.value = rate;
    return this._source(s, t0, t1);
  }

  /** A slow random control signal in -1..1 that takes a new value about `hz` times per second. */
  wobble(t0, t1, hz) {
    return this.noise(t0, t1, hz / this.ctx.sampleRate);
  }

  /** Burst of filtered noise with a percussive envelope: taps, clicks, thuds. */
  hit(t, o) {
    const attack = o.attack ?? 0.002;
    const end = t + attack + o.tau * 7;
    const src = this.noise(t, end + 0.01);
    const f = this.filter(o.type ?? 'bandpass', o.freq, o.q ?? 1);
    if (o.freqTo) {
      f.frequency.setValueAtTime(o.freq, t);
      f.frequency.exponentialRampToValueAtTime(o.freqTo, t + (o.sweep ?? o.tau * 3));
    }
    const g = this.gain(0);
    perc(g.gain, t, o.peak, attack, o.tau);
    src.connect(f);
    f.connect(g);
    g.connect(o.to ?? this.out);
    return end;
  }

  /** Pitched blip with a percussive envelope and an optional glide: knocks, pings, bell partials. */
  ping(t, o) {
    const attack = o.attack ?? 0.002;
    const end = t + attack + o.tau * 7;
    const osc = this.osc(o.wave ?? 'sine', o.freq, t, end + 0.01);
    if (o.freqTo) {
      osc.frequency.setValueAtTime(o.freq, t);
      osc.frequency.exponentialRampToValueAtTime(o.freqTo, t + (o.sweep ?? o.tau * 2));
    }
    const g = this.gain(0);
    perc(g.gain, t, o.peak, attack, o.tau);
    osc.connect(g);
    g.connect(o.to ?? this.out);
    return end;
  }

  /** Filtered noise under a drawn envelope: whooshes, swishes, breaths, rasps. freq may be a function of u. */
  air(t, dur, o) {
    const src = this.noise(t, t + dur + 0.02);
    const f = this.filter(o.type ?? 'bandpass', 1000, o.q ?? 1);
    if (typeof o.freq === 'function') curve(f.frequency, t, dur, o.freq, 48);
    else f.frequency.value = o.freq;
    const g = this.gain(0);
    const n = clamp(Math.ceil(dur * (o.res ?? 200)), 24, 1024);
    const aIn = Math.min(0.01, dur * 0.2) / dur;
    const aOut = Math.min(0.02, dur * 0.3) / dur;
    const peak = o.peak ?? 0.2;
    curve(g.gain, t, dur, (u) => peak * Math.max(0, o.amp(u)) * Math.min(1, u / aIn, (1 - u) / aOut), n);
    src.connect(f);
    f.connect(g);
    g.connect(o.to ?? this.out);
    return f;
  }

  _sourceEnded() {
    if (!this.done && this.ctx.currentTime >= this.end - 0.02) this.dispose();
  }

  get duration() {
    return this.end - this.t0;
  }

  /** Call when the graph is complete. */
  finish() {
    if (!this.sources.length) this.dispose();
    return this;
  }

  /** Fades out and releases early (voice stealing, a cat interrupting itself, engine shutdown). */
  stop(at, fade = 0.04) {
    if (this.done) return;
    const t = Math.max(num(at, 0), this.ctx.currentTime);
    const tEnd = t + fade * 1.6;
    if (tEnd >= this.end) return; // already ending sooner than that by itself
    try {
      this.out.gain.cancelScheduledValues(t);
      this.out.gain.setTargetAtTime(0, t, fade / 4);
    } catch {
      /* a closed context: nothing left to fade */
    }
    this.end = tEnd;
    for (const s of this.sources) {
      try {
        s.stop(tEnd);
      } catch {
        /* already stopped */
      }
    }
  }

  /** Disconnects every node. Safe to call more than once. */
  dispose() {
    if (this.done) return;
    this.done = true;
    for (const s of this.sources) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        /* never started or already stopped */
      }
    }
    for (const n of this.nodes) {
      try {
        n.disconnect();
      } catch {
        /* not connected */
      }
    }
    stats.liveNodes -= this.nodes.length;
    stats.livePatches--;
    this.nodes.length = 0;
    this.sources.length = 0;
    const cb = this.onended;
    this.onended = null;
    if (cb) cb();
  }
}

// ------------------------------------------------------------------------------------------ the cat's voice

// Formant targets (Hz) of the vowels a cat's mouth passes through, for a middle-sized cat. A cat's vocal
// tract is short, so everything sits well above the human equivalents.
const VOWELS = {
  m: [380, 1250, 2700], // lips closed, sound through the nose
  i: [520, 3150, 4300],
  e: [760, 2800, 4000],
  a: [1250, 2150, 3900],
  o: [800, 1500, 3500],
  u: [500, 1100, 3300],
};
/** Formant trajectory through named vowels: [[u, 'm'], [0.2, 'e'], ...] -> (u) => [F1, F2, F3]. */
function vowelPath(points) {
  const tracks = [0, 1, 2].map((i) => pw(points.map(([u, name]) => [u, VOWELS[name][i]])));
  return (u) => [tracks[0](u), tracks[1](u), tracks[2](u)];
}

/** Reads the voice params every vocalisation accepts. */
function voiceOf(p) {
  const pitch = clamp(num(p.pitch, 1), 0.6, 1.6);
  return {
    pitch,
    rasp: clamp01(num(p.rasp, 0.15)),
    k: clamp01(num(p.intensity, 0.6)),
    // squeaky cats are small cats: a shorter tract moves every formant up
    tract: lerp(0.9, 1.14, clamp01((pitch - 0.75) / 0.6)),
  };
}

/**
 * The voiced core shared by every pitched vocalisation: a harmonic-rich glottal source (with jitter, and
 * subharmonic croak for raspy cats) plus breath noise, through three moving formants and a "mouth" low-pass.
 *
 * v: { t, dur, f0(u) Hz, amp(u) 0..1, vowel(u) -> [F1,F2,F3], open(u) 0..1, level, rasp, tract, breath,
 *      wave, body, bodyCut, res (curve points per second), to }
 */
function voice(P, v) {
  const ctx = P.ctx;
  const t = v.t ?? P.t0;
  const dur = v.dur;
  const t1 = t + dur + 0.03;
  const n = clamp(Math.ceil(dur * (v.res ?? 260)), 32, 1024);
  const nSlow = Math.min(n, 96);
  const rasp = clamp01(v.rasp ?? 0);
  const tract = v.tract ?? 1;
  const level = v.level ?? 0.4;

  const osc = P.osc(periodicWave(ctx, v.wave ?? 'glottal'), 440, t, t1);
  curve(osc.frequency, t, dur, v.f0, n);
  // No voice is perfectly steady: a little random pitch drift, a lot more of it for raspy cats.
  const jit = P.wobble(t, t1, 50 + rasp * 70);
  const jitAmt = P.gain(9 + rasp * 60);
  jit.connect(jitAmt);
  jitAmt.connect(osc.detune);

  // Croak: amplitude modulation at half the pitch adds subharmonics, like vocal fry.
  const rough = P.gain(1);
  osc.connect(rough);
  if (rasp > 0.05) {
    const sub = P.osc('sine', 220, t, t1);
    curve(sub.frequency, t, dur, (u) => v.f0(u) * 0.5, n);
    const subAmt = P.gain(rasp * 0.42);
    sub.connect(subAmt);
    subAmt.connect(rough.gain);
    jitAmt.connect(sub.detune);
  }

  const src = P.gain(1);
  rough.connect(src);
  const breath = v.breath ?? 0.05;
  if (breath > 0) {
    const nz = P.noise(t, t1);
    const nf = P.filter('bandpass', 2600 * tract, 0.6);
    const ng = P.gain(0);
    curve(ng.gain, t, dur, (u) => breath * Math.max(0, v.amp(u)), nSlow);
    nz.connect(nf);
    nf.connect(ng);
    ng.connect(src);
  }

  const mix = P.gain(1);
  const Q = [3.2, 4.5, 5.5];
  const A = [1, 0.75, 0.32];
  for (let i = 0; i < 3; i++) {
    const bp = P.filter('bandpass', 1000, Q[i]);
    curve(bp.frequency, t, dur, (u) => v.vowel(u)[i] * tract, nSlow);
    const g = P.gain(A[i]);
    src.connect(bp);
    bp.connect(g);
    g.connect(mix);
  }
  // Some unfiltered low end keeps the fundamental and the chest of the voice.
  const body = P.filter('lowpass', v.bodyCut ?? 900, 0.5);
  const bodyAmt = P.gain(v.body ?? 0.3);
  src.connect(body);
  body.connect(bodyAmt);
  bodyAmt.connect(mix);

  // The mouth: closed lips leave a muffled hum, opening lets the upper formants out.
  const mouth = P.filter('lowpass', 800, 0.7);
  curve(mouth.frequency, t, dur, (u) => lerp(520, 9000, clamp01(v.open(u)) ** 1.6), nSlow);
  const amp = P.gain(0);
  const aIn = Math.min(0.012, dur * 0.2) / dur;
  const aOut = Math.min(0.03, dur * 0.3) / dur;
  curve(amp.gain, t, dur, (u) => level * Math.max(0, v.amp(u)) * Math.min(1, u / aIn, (1 - u) / aOut), n);
  mix.connect(mouth);
  mouth.connect(amp);
  amp.connect(v.to ?? P.out);
  return t + dur;
}

/** The classic: "m-eh-ah-oo", pitch rising then falling. 0.5 - 0.9 s. */
export function meow(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const { pitch, rasp, k, tract } = voiceOf(p);
  const dur = clamp(rand(0.5, 0.68) + k * 0.2, 0.5, 0.9);
  const f = 510 * pitch * vary(1, 0.05);
  const peakU = rand(0.24, 0.38);
  const top = 1.2 + k * 0.2 + rand(-0.04, 0.06);
  const tail = rand(0.64, 0.8);
  const shape = pw([[0, rand(0.74, 0.86)], [peakU, top], [0.72, lerp(top, tail, 0.55)], [1, tail]]);
  const aU = peakU + rand(0.12, 0.2);
  voice(P, {
    dur,
    f0: (u) => f * shape(u),
    amp: pw([[0, 0], [0.06, 0.3], [peakU, 1], [0.68, 0.72], [0.88, 0.3], [1, 0]]),
    vowel: vowelPath([[0, 'm'], [0.07, 'm'], [peakU * 0.8, 'e'], [aU, 'a'], [0.8, 'o'], [1, 'u']]),
    open: pw([[0, 0], [0.07, 0.12], [peakU, 1], [0.66, 0.85], [1, 0.12]]),
    breath: 0.05 + rasp * 0.08,
    rasp,
    tract,
    level: 0.78 * (0.55 + 0.45 * k),
  });
  return P.finish();
}

/** Small, high and short: a kitten's polite request. */
export function mew(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const { pitch, rasp, k, tract } = voiceOf(p);
  const dur = rand(0.22, 0.36);
  const f = 860 * pitch * vary(1, 0.05);
  const shape = pw([[0, 0.86], [rand(0.25, 0.4), 1.12 + k * 0.1], [1, rand(0.76, 0.86)]]);
  voice(P, {
    dur,
    wave: 'soft',
    f0: (u) => f * shape(u),
    amp: pw([[0, 0], [0.2, 1], [0.6, 0.7], [1, 0]]),
    vowel: vowelPath([[0, 'i'], [0.4, 'e'], [1, 'u']]),
    open: pw([[0, 0.15], [0.3, 0.9], [1, 0.2]]),
    breath: 0.06,
    rasp: rasp * 0.5,
    tract: tract * 1.08,
    body: 0.45,
    bodyCut: 1500,
    level: 0.42 * (0.6 + 0.4 * k),
  });
  return P.finish();
}

/** The rolled, rising greeting: "brrrp". */
export function trill(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const { pitch, rasp, k, tract } = voiceOf(p);
  const dur = rand(0.32, 0.48);
  const f = 340 * pitch * vary(1, 0.05);
  const rise = rand(1.75, 2.1);
  const roll = rand(23, 29) * dur; // flutter cycles over the whole trill
  const env = pw([[0, 0], [0.12, 0.8], [0.7, 1], [1, 0]]);
  voice(P, {
    dur,
    res: 500,
    f0: (u) => f * (1 + (rise - 1) * u ** 1.5),
    amp: (u) => env(u) * (1 - 0.62 * (1 - u * 0.6) * (0.5 + 0.5 * Math.cos(Math.PI * 2 * roll * u))),
    vowel: vowelPath([[0, 'm'], [0.5, 'u'], [1, 'e']]),
    open: pw([[0, 0.05], [0.5, 0.3], [0.9, 0.7], [1, 0.4]]),
    breath: 0.05,
    rasp,
    tract,
    body: 0.5,
    level: 0.44 * (0.6 + 0.4 * k),
  });
  return P.finish();
}

/** A very short upward squeak at prey. */
export function chirp(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const { pitch, rasp, k, tract } = voiceOf(p);
  const dur = rand(0.085, 0.14);
  const f = 760 * pitch * vary(1, 0.06);
  const rise = rand(1.7, 2.1);
  voice(P, {
    dur,
    res: 600,
    wave: 'soft',
    f0: (u) => f * (1 + (rise - 1) * u ** 0.8),
    amp: pw([[0, 0], [0.25, 1], [0.7, 0.8], [1, 0]]),
    vowel: vowelPath([[0, 'e'], [1, 'i']]),
    open: () => 0.85,
    breath: 0.04,
    rasp: rasp * 0.4,
    tract,
    body: 0.5,
    bodyCut: 1800,
    level: 0.45 * (0.6 + 0.4 * k),
  });
  return P.finish();
}

/** "ek-ek-ek-ek": a stuttering run of tiny pitched clicks at a bird it cannot reach. */
export function chatter(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const { pitch, rasp, k, tract } = voiceOf(p);
  const count = randInt(5, 9);
  const gap = rand(0.078, 0.1);
  const len = rand(0.04, 0.052);
  const starts = [];
  let at = 0.005;
  for (let i = 0; i < count; i++) {
    starts.push(at);
    at += gap * vary(1, 0.14);
  }
  const dur = starts[count - 1] + len + 0.02;
  const f = 640 * pitch * vary(1, 0.05);
  const tune = starts.map(() => vary(1, 0.07));
  const loud = starts.map((_, i) => vary(1, 0.2) * (i === 0 ? 0.75 : 1));
  // which "ek" is sounding at u, and how far through it we are (x in 0..1), or -1 between them
  const where = (u) => {
    const s = u * dur;
    for (let i = count - 1; i >= 0; i--) if (s >= starts[i]) return [i, (s - starts[i]) / len];
    return [0, -1];
  };
  voice(P, {
    dur,
    res: 900,
    f0: (u) => {
      const [i, x] = where(u);
      return f * tune[i] * (1.12 - 0.2 * clamp01(x));
    },
    amp: (u) => {
      const [i, x] = where(u);
      return x < 0 || x > 1 ? 0 : loud[i] * Math.sin(Math.PI * x) ** 0.7;
    },
    vowel: vowelPath([[0, 'e'], [0.5, 'a'], [1, 'e']]),
    open: () => 0.7,
    breath: 0.12,
    rasp: Math.max(rasp, 0.25),
    tract,
    level: 0.56 * (0.6 + 0.4 * k),
  });
  // the teeth
  for (let i = 0; i < count; i++) {
    P.hit(P.t0 + starts[i], { type: 'highpass', freq: 2600, peak: 0.07 * loud[i], attack: 0.0008, tau: 0.004 });
  }
  return P.finish();
}

/** Breathy warning: broadband noise with a sharp onset and a long airy decay. */
export function hiss(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const { rasp, k, tract } = voiceOf(p);
  const t = P.t0;
  const dur = rand(0.7, 0.95);
  const lv = 0.5 + 0.5 * k;
  const hold = rand(0.18, 0.3);
  const flick = Array.from({ length: 24 }, () => vary(1, 0.14));
  const env = pw([[0, 0], [0.018, 1], [hold, 0.72], [0.6, 0.28], [1, 0]]);
  const amp = (u) => env(u) * flick[Math.min(23, Math.floor(u * 24))];
  const mixer = P.gain(1);
  const hp = P.filter('highpass', 1300, 0.6);
  mixer.connect(hp);
  hp.connect(P.out);
  P.air(t, dur, { freq: pw([[0, 3600 * tract], [1, 2900 * tract]]), q: 0.9, amp, peak: 0.34 * lv, to: mixer });
  P.air(t, dur, { freq: 6800 * tract, q: 1.1, amp, peak: 0.3 * lv, to: mixer });
  P.air(t, dur, { type: 'highpass', freq: 9000, q: 0.5, amp, peak: 0.07 * lv, to: mixer });
  // the "kh" of the throat at the very start
  P.hit(t, { freq: 1700, q: 1.2, peak: (0.3 + rasp * 0.2) * lv, attack: 0.004, tau: 0.03, to: mixer });
  return P.finish();
}

/** Low, rough displeasure. */
export function growl(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const { pitch, rasp, k, tract } = voiceOf(p);
  const dur = rand(0.9, 1.35);
  const f = 96 * pitch * vary(1, 0.06);
  const rate = rand(22, 30) * dur;
  const wander = pw([[0, 0.94], [0.3, 1.06], [0.65, 0.97], [1, 0.86]]);
  const env = pw([[0, 0], [0.12, 0.85], [0.5, 1], [0.8, 0.8], [1, 0]]);
  voice(P, {
    dur,
    res: 420,
    f0: (u) => f * wander(u),
    amp: (u) => env(u) * (1 - 0.6 * (0.5 + 0.5 * Math.cos(Math.PI * 2 * rate * u + Math.sin(u * 9) * 1.5))),
    vowel: (u) => [430 + 120 * u, 1000 + 250 * Math.sin(u * 3), 2500],
    open: pw([[0, 0.2], [0.5, 0.42], [1, 0.2]]),
    breath: 0.3,
    rasp: Math.max(rasp, 0.55),
    tract: tract * 0.9,
    body: 0.7,
    bodyCut: 500,
    level: 0.5 * (0.6 + 0.4 * k),
  });
  return P.finish();
}

/** The long, wavering, dramatic complaint. */
export function yowl(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const { pitch, rasp, k, tract } = voiceOf(p);
  const dur = rand(1.4, 1.9) + k * 0.2;
  const f = 430 * pitch * vary(1, 0.05);
  const vib = rand(5.2, 6.8) * dur;
  const shape = pw([[0, 0.7], [0.22, 1.05], [0.48, rand(1.25, 1.4)], [0.7, 1.12], [0.86, 1.2], [1, 0.72]]);
  voice(P, {
    dur,
    f0: (u) => f * shape(u) * (1 + (0.015 + 0.05 * u) * Math.sin(Math.PI * 2 * vib * u)),
    amp: pw([[0, 0], [0.08, 0.5], [0.3, 0.9], [0.5, 1], [0.85, 0.8], [1, 0]]),
    vowel: vowelPath([[0, 'm'], [0.06, 'm'], [0.2, 'a'], [0.42, 'o'], [0.6, 'a'], [0.82, 'o'], [1, 'u']]),
    open: pw([[0, 0], [0.06, 0.15], [0.22, 1], [0.42, 0.75], [0.6, 1], [0.85, 0.7], [1, 0.1]]),
    breath: 0.06,
    rasp: clamp01(rasp + 0.15),
    tract,
    level: 0.72 * (0.65 + 0.35 * k),
  });
  return P.finish();
}

/** Closed-mouth questioning grunt that rises at the end. */
export function mrrp(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  mrrpInto(P, P.t0, p, 1);
  return P.finish();
}
function mrrpInto(P, t, p, level) {
  const { pitch, rasp, k, tract } = voiceOf(p);
  const dur = rand(0.21, 0.33);
  const f = 335 * pitch * vary(1, 0.05);
  const roll = rand(24, 30) * dur;
  const shape = pw([[0, 1], [0.4, 0.93], [1, rand(1.5, 1.75)]]);
  voice(P, {
    t,
    dur,
    res: 600,
    f0: (u) => f * shape(u),
    amp: (u) => pw([[0, 0], [0.15, 0.9], [0.75, 1], [1, 0]])(u) * (1 - 0.5 * clamp01(1 - u * 1.6) * (0.5 + 0.5 * Math.cos(Math.PI * 2 * roll * u))),
    vowel: vowelPath([[0, 'm'], [0.6, 'u'], [1, 'e']]),
    open: pw([[0, 0.03], [0.6, 0.12], [1, 0.5]]),
    breath: 0.04,
    rasp,
    tract,
    body: 0.6,
    level: 0.46 * level * (0.6 + 0.4 * k),
  });
  return t + dur;
}

/** A soft breathy rise with a tiny squeak at the end. */
export function yawn(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const { pitch, rasp, tract } = voiceOf(p);
  const t = P.t0;
  const dur = rand(1.0, 1.3);
  const amp = pw([[0, 0], [0.5, 0.75], [0.72, 1], [0.9, 0.35], [1, 0]]);
  P.air(t, dur, { freq: pw([[0, 600 * tract], [0.75, 1700 * tract], [1, 1300 * tract]]), q: 1.3, amp, peak: 0.27 });
  P.air(t, dur, { freq: pw([[0, 1900 * tract], [0.75, 3600 * tract], [1, 3000 * tract]]), q: 1.6, amp, peak: 0.09 });
  const sq = rand(0.13, 0.19);
  const f = 820 * pitch * vary(1, 0.06);
  const shape = pw([[0, 0.9], [0.45, 1.5], [1, 1.2]]);
  voice(P, {
    t: t + dur * rand(0.7, 0.76),
    dur: sq,
    res: 600,
    wave: 'soft',
    f0: (u) => f * shape(u),
    amp: pw([[0, 0], [0.3, 1], [1, 0]]),
    vowel: vowelPath([[0, 'a'], [1, 'i']]),
    open: pw([[0, 0.9], [1, 0.5]]),
    breath: 0.15,
    rasp: rasp * 0.5,
    tract,
    body: 0.5,
    bodyCut: 1600,
    level: 0.16,
  });
  return P.finish();
}

// ------------------------------------------------------------------------------------------ purr

/**
 * A continuous purr: glottal pulses at 25 - 28 per second through chest and throat resonances, with breath
 * noise chopped by the same pulses, all riding a breathing cycle (louder and brighter on the inhale).
 * Returns a controller; nothing is audible until setStrength() raises it.
 *
 * @returns {{ patch: Patch, rate: number, setStrength(x: number, at: number, tau?: number): void,
 *             setPan(x: number, at: number): void, tick(now: number, horizon: number, slow?: number): void,
 *             stop(at: number, fade?: number): void }}
 */
export function createPurr(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, { ...p, pannable: true });
  const t0 = P.t0;
  const pitch = clamp(num(p.pitch, 1), 0.6, 1.6);
  const rasp = clamp01(num(p.rasp, 0.15));
  const rate = 26 * (0.86 + 0.14 * pitch) * vary(1, 0.025);

  const osc = P.osc(periodicWave(ctx, 'purr'), rate, t0);
  const drift = P.wobble(t0, undefined, 6);
  const driftAmt = P.gain(30 + rasp * 45);
  drift.connect(driftAmt);
  driftAmt.connect(osc.detune);

  const chest = P.filter('peaking', 135 * (0.8 + 0.2 * pitch), 1.1, 6);
  const throat = P.filter('peaking', 300 * (0.75 + 0.25 * pitch), 1.3, 5);
  const pulses = P.gain(0.3);
  osc.connect(chest);
  chest.connect(throat);
  throat.connect(pulses);

  // breath through the fluttering glottis: noise switched on and off by the pulse train
  const nz = P.noise(t0, undefined);
  const nbp = P.filter('bandpass', 520, 0.7);
  const chop = P.gain(0);
  const chopDepth = P.gain(0.3 + rasp * 0.35);
  const air = P.gain(0.03 + rasp * 0.04);
  nz.connect(nbp);
  nbp.connect(chop);
  nbp.connect(air);
  osc.connect(chopDepth);
  chopDepth.connect(chop.gain);

  const breath = P.gain(0.7);
  const tone = P.filter('lowpass', 700, 0.5);
  // nothing useful lives below the chest resonance: sub-bass only eats headroom and rattles small speakers
  const subCut = P.filter('highpass', 62, 0.6);
  const strength = P.gain(0);
  pulses.connect(breath);
  chop.connect(breath);
  air.connect(breath);
  breath.connect(tone);
  tone.connect(subCut);
  subCut.connect(strength);
  strength.connect(P.out);

  const st = { phase: 'out', next: t0 };
  const breathe = (phase, at) => {
    const inhale = phase === 'in';
    breath.gain.setTargetAtTime(0.28, at, 0.035); // the little catch as the breath turns round
    breath.gain.setTargetAtTime(inhale ? 1 : 0.62, at + 0.1, 0.13);
    tone.frequency.setTargetAtTime(inhale ? 1050 : 620, at, 0.15);
    nbp.frequency.setTargetAtTime(inhale ? 680 : 430, at, 0.15);
    osc.frequency.setTargetAtTime(rate * (inhale ? 1.05 : 0.95), at, 0.12);
  };
  return {
    patch: P,
    rate,
    setStrength(x, at, tau = 0.12) {
      const t = Math.max(at, ctx.currentTime);
      strength.gain.cancelScheduledValues(t);
      strength.gain.setTargetAtTime(clamp(x, 0, 1), t, tau);
    },
    setPan(x, at) {
      if (!P.panner) return;
      const t = Math.max(at, ctx.currentTime);
      P.panner.pan.cancelScheduledValues(t);
      P.panner.pan.setTargetAtTime(clamp(x, -1, 1), t, 0.1);
    },
    /** Schedules breath phases up to `horizon`. `slow` > 1 stretches the cycle (a sleeping cat). */
    tick(now, horizon, slow = 1) {
      while (st.next < horizon) {
        const at = Math.max(st.next, now);
        st.phase = st.phase === 'in' ? 'out' : 'in';
        breathe(st.phase, at);
        st.next = at + (st.phase === 'in' ? rand(0.95, 1.25) : rand(1.2, 1.6)) * slow;
      }
    },
    stop(at, fade = 0.3) {
      P.stop(at, fade);
    },
  };
}

/** One-off purr burst (cat:vocal kind 'purr'): one or two breaths of purring. */
export function purrBurst(ctx, dest, when, p = {}) {
  const k = clamp01(num(p.intensity, 0.6));
  const purr = createPurr(ctx, dest, when, p);
  const t = purr.patch.t0;
  const dur = rand(1.3, 1.7);
  purr.tick(t, t + dur);
  purr.setStrength(0.4 + 0.35 * k, t, 0.07);
  purr.setStrength(0, t + dur - 0.45, 0.1);
  purr.patch.stop(t + dur - 0.1, 0.06);
  return purr.patch;
}

/** Lab demo of the continuous purr: fades in, breathes for a few seconds, fades out. */
export function purrDemo(ctx, dest, when, p = {}) {
  const purr = createPurr(ctx, dest, when, p);
  const t = purr.patch.t0;
  const dur = num(p.seconds, 6);
  purr.tick(t, t + dur);
  purr.setStrength(clamp01(num(p.purr, 1)), t, 0.25);
  purr.setStrength(0, t + dur - 0.9, 0.18);
  purr.patch.stop(t + dur - 0.1, 0.06);
  return purr.patch;
}

// ------------------------------------------------------------------------------------------ cat body

/** Soft whoosh of a cat launching itself. */
export function pounce(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const dur = rand(0.22, 0.3);
  P.air(P.t0, dur, { freq: pw([[0, 380], [0.45, 1050], [1, 450]]), q: 0.9, amp: pw([[0, 0], [0.4, 1], [1, 0]]), peak: 0.5 });
  return P.finish();
}

/** Padded thud of four paws; impact 0..1. */
export function land(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const t = P.t0;
  const k = clamp01(num(p.impact, 0.5));
  const lv = 0.3 + 0.7 * k;
  P.ping(t, { freq: vary(125, 0.1) + 35 * k, freqTo: 55, sweep: 0.07, peak: 0.42 * lv, attack: 0.004, tau: 0.03 + 0.02 * k });
  P.ping(t, { freq: vary(260, 0.08), freqTo: 150, sweep: 0.05, peak: 0.2 * lv, attack: 0.003, tau: 0.02 });
  P.hit(t, { type: 'lowpass', freq: 450 + 500 * k, peak: 0.5 * lv, attack: 0.003, tau: 0.018 });
  // the hind paws arrive a moment after the front ones
  P.hit(t + rand(0.035, 0.06), { type: 'lowpass', freq: 380, peak: 0.22 * lv, attack: 0.003, tau: 0.014 });
  return P.finish();
}

/** Tiny push-off. */
export function jump(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const t = P.t0;
  P.hit(t, { freq: 650, freqTo: 1100, sweep: 0.05, q: 1.2, peak: 0.3, attack: 0.008, tau: 0.02 });
  P.ping(t, { freq: 190, freqTo: 120, sweep: 0.04, peak: 0.12, attack: 0.004, tau: 0.018 });
  return P.finish();
}

/** Light tap of a paw on a toy; power 0..1. */
export function bat(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const t = P.t0;
  const lv = 0.35 + 0.65 * clamp01(num(p.power, 0.5));
  P.ping(t, { freq: vary(420, 0.12), freqTo: 210, sweep: 0.025, peak: 0.22 * lv, attack: 0.0015, tau: 0.011 });
  P.hit(t, { freq: vary(1500, 0.15), q: 1.1, peak: 0.34 * lv, attack: 0.001, tau: 0.007 });
  return P.finish();
}

/** Soft grab, then a tiny satisfied "mrr" in the cat's own voice. */
export function catchToy(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const t = P.t0;
  P.hit(t, { type: 'lowpass', freq: 650, peak: 0.42, attack: 0.004, tau: 0.022 });
  P.hit(t + 0.012, { freq: 1300, q: 1, peak: 0.12, attack: 0.004, tau: 0.02 });
  mrrpInto(P, t + rand(0.09, 0.14), { ...p, intensity: 0.4 }, 0.6);
  return P.finish();
}

/** Paws scuffing the floor after a missed pounce. */
export function miss(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const dur = rand(0.13, 0.18);
  const grit = Array.from({ length: 16 }, () => rand(0.45, 1));
  P.air(P.t0, dur, {
    freq: pw([[0, 1700], [1, 800]]),
    q: 1.1,
    res: 500,
    amp: (u) => pw([[0, 0], [0.15, 1], [1, 0]])(u) * grit[Math.min(15, Math.floor(u * 16))],
    peak: 0.45,
  });
  return P.finish();
}

/** One crunch: dry and bright for kibble, softer for a treat. */
export function bite(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const t = P.t0;
  const kibble = p.what !== 'treat';
  const n = kibble ? randInt(3, 5) : randInt(2, 3);
  let at = t;
  for (let i = 0; i < n; i++) {
    if (kibble) {
      P.hit(at, { freq: vary(3200, 0.25), q: 1.4, peak: rand(0.3, 0.5), attack: 0.0006, tau: 0.0045 });
      P.hit(at, { freq: vary(1300, 0.2), q: 2, peak: rand(0.12, 0.22), attack: 0.0006, tau: 0.006 });
    } else {
      P.hit(at, { freq: vary(1500, 0.2), q: 1.2, peak: rand(0.28, 0.42), attack: 0.0015, tau: 0.009 });
    }
    at += rand(0.012, 0.035);
  }
  return P.finish();
}

/** One wet lap at the water bowl. */
export function lap(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const t = P.t0;
  const f = vary(620, 0.15);
  P.ping(t, { freq: f, freqTo: f * 2.3, sweep: 0.03, peak: 0.22, attack: 0.003, tau: 0.013 });
  P.hit(t + 0.004, { freq: vary(2400, 0.15), q: 2.5, peak: 0.3, attack: 0.002, tau: 0.008 });
  P.ping(t + rand(0.03, 0.045), { freq: f * 1.5, freqTo: f * 2.6, sweep: 0.02, peak: 0.08, attack: 0.002, tau: 0.008 });
  return P.finish();
}

/** One rake of claws down the sisal post. */
export function scratch(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const dur = rand(0.24, 0.32);
  const fibres = rand(70, 110) * dur;
  const grit = Array.from({ length: 40 }, () => rand(0.5, 1));
  const env = pw([[0, 0], [0.12, 1], [0.7, 0.7], [1, 0]]);
  const amp = (u) => env(u) * grit[Math.min(39, Math.floor(u * 40))] * (0.45 + 0.55 * Math.abs(Math.sin(Math.PI * fibres * u)));
  P.air(P.t0, dur, { freq: pw([[0, 2300], [1, 1500]]), q: 1.3, res: 900, amp, peak: 0.5 });
  P.air(P.t0, dur, { freq: pw([[0, 5200], [1, 3800]]), q: 1.5, res: 900, amp, peak: 0.22 });
  return P.finish();
}

/** A quick, harmless pat with a paw: "no". */
export function swat(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const t = P.t0;
  P.air(t, 0.07, { freq: pw([[0, 900], [1, 2200]]), q: 1, amp: pw([[0, 0], [0.7, 1], [1, 0]]), peak: 0.22 });
  P.hit(t + 0.06, { type: 'lowpass', freq: 900, peak: 0.5, attack: 0.002, tau: 0.014 });
  P.ping(t + 0.06, { freq: 300, freqTo: 170, sweep: 0.03, peak: 0.2, attack: 0.002, tau: 0.014 });
  return P.finish();
}

/** The scrabble of paws as the zoomies begin. */
export function zoomies(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  let at = P.t0;
  let gap = rand(0.085, 0.1);
  const n = randInt(9, 13);
  for (let i = 0; i < n; i++) {
    const lv = 0.5 + 0.5 * Math.sin((Math.PI * (i + 1)) / (n + 1));
    P.hit(at, { freq: vary(1150, 0.3), freqTo: 700, sweep: 0.03, q: 1.3, peak: 0.34 * lv, attack: 0.002, tau: 0.011 });
    P.hit(at, { type: 'lowpass', freq: 330, peak: 0.3 * lv, attack: 0.003, tau: 0.012 });
    at += gap * vary(1, 0.18);
    gap = Math.max(0.045, gap * 0.92);
  }
  return P.finish();
}

/** The sigh of a cat settling down to sleep. */
export function sleepSigh(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const dur = rand(1.0, 1.3);
  const amp = pw([[0, 0], [0.18, 1], [0.5, 0.6], [1, 0]]);
  P.air(P.t0, dur, { freq: pw([[0, 1000], [0.2, 900], [1, 480]]), q: 1.1, amp, peak: 0.3 });
  P.air(P.t0, dur, { freq: pw([[0, 2600], [1, 1500]]), q: 1.4, amp, peak: 0.07 });
  return P.finish();
}

// ------------------------------------------------------------------------------------------ toys and room

/** One strike of the little bell: inharmonic partials between 2.9 and 6.2 kHz and a metallic tick. */
function bellStrike(P, t, level, ring = 1, to) {
  const base = 2900 * vary(1, 0.004);
  const ratio = [1, 1.47, 1.83, 2.13];
  const amp = [1, 0.7, 0.5, 0.32];
  const tau = [0.075, 0.058, 0.042, 0.03];
  for (let i = 0; i < 4; i++) {
    P.ping(t, { freq: base * ratio[i] * vary(1, 0.002), peak: level * amp[i], attack: 0.001, tau: tau[i] * ring, to });
  }
  P.hit(t, { type: 'highpass', freq: 5000, peak: level * 0.8, attack: 0.0005, tau: 0.003, to });
}
function bellRattle(P, t, level, strikes, ring = 1, to) {
  let at = t;
  for (let i = 0; i < strikes; i++) {
    bellStrike(P, at, level * (i === 0 ? 1 : rand(0.35, 0.75)), ring, to);
    at += rand(0.035, 0.08);
  }
}

/** The bell in the ball; intensity 0..1. */
export function jingle(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const k = clamp01(num(p.intensity, 0.6));
  bellRattle(P, P.t0, 0.1 + 0.16 * k, 1 + Math.round(k * 2 + Math.random()));
  return P.finish();
}

/** Short whoosh of a thrown toy; speed in m/s. */
export function throwToy(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const v = clamp01(num(p.speed, 5) / 10);
  const dur = 0.16 + 0.1 * v;
  P.air(P.t0, dur, {
    freq: pw([[0, 500], [0.5, 1200 + 1400 * v], [1, 700 + 500 * v]]),
    q: 1.2,
    amp: pw([[0, 0], [0.35, 1], [1, 0]]),
    peak: 0.3 + 0.35 * v,
  });
  return P.finish();
}

/**
 * A toy hitting something. kind: 'ball' | 'yarn' | 'mouse' | 'treat'; on: 'floor' | 'wall' | 'furniture' | 'soft';
 * speed = impact speed in m/s (quieter when slower).
 */
export function bounce(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const t = P.t0;
  const kind = p.kind ?? 'ball';
  const soft = p.on === 'soft';
  const v = clamp01(num(p.speed, 3) / 7) ** 0.7;
  const lv = 0.12 + 0.88 * v;
  if (soft) {
    // upholstery swallows the click and leaves a dull thump
    P.hit(t, { type: 'lowpass', freq: 420, peak: 0.55 * lv, attack: 0.004, tau: 0.024 });
    P.ping(t, { freq: 170, freqTo: 90, sweep: 0.06, peak: 0.22 * lv, attack: 0.004, tau: 0.028 });
    if (kind === 'ball' && v > 0.2) {
      const muffle = P.filter('lowpass', 3600, 0.5);
      muffle.connect(P.out);
      bellRattle(P, t + 0.006, 0.05 * lv, 1, 0.5, muffle);
    }
  } else if (kind === 'ball') {
    // hollow plastic: two short resonances and a click, and the bell inside answers
    P.hit(t, { freq: vary(1750, 0.06), q: 5, peak: 1.5 * lv, attack: 0.0008, tau: 0.008 });
    P.hit(t, { freq: vary(3400, 0.06), q: 5, peak: 1.1 * lv, attack: 0.0008, tau: 0.006 });
    P.ping(t, { freq: vary(900, 0.05), freqTo: 720, sweep: 0.03, peak: 0.14 * lv, attack: 0.001, tau: 0.012 });
    if (p.on === 'furniture') P.ping(t, { freq: 330, freqTo: 230, sweep: 0.04, peak: 0.16 * lv, attack: 0.002, tau: 0.02 });
    bellRattle(P, t + 0.005, 0.1 * lv, v > 0.45 ? 2 : 1);
  } else if (kind === 'yarn') {
    P.hit(t, { type: 'lowpass', freq: 520, peak: 0.6 * lv, attack: 0.004, tau: 0.022 });
    P.ping(t, { freq: 190, freqTo: 100, sweep: 0.06, peak: 0.24 * lv, attack: 0.004, tau: 0.03 });
  } else if (kind === 'mouse') {
    P.hit(t, { type: 'lowpass', freq: 850, peak: 0.55 * lv, attack: 0.003, tau: 0.015 });
    P.hit(t, { freq: 1700, q: 1, peak: 0.1 * lv, attack: 0.003, tau: 0.012 });
    P.ping(t, { freq: 260, freqTo: 160, sweep: 0.04, peak: 0.12 * lv, attack: 0.003, tau: 0.016 });
  } else {
    // a treat: dry tick
    P.hit(t, { type: 'highpass', freq: 2800, peak: 0.42 * lv, attack: 0.0006, tau: 0.004 });
    P.ping(t, { freq: vary(2700, 0.1), peak: 0.1 * lv, attack: 0.0008, tau: 0.006 });
  }
  return P.finish();
}

/** The toy mouse squeaks when bitten: squeeze "eek", release "ook". */
export function squeak(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const t = P.t0;
  const f = vary(1900, 0.06);
  const horn = P.filter('bandpass', 3300, 1.4);
  horn.connect(P.out);
  const part = (at, dur, f0, f1, peak) => {
    const o = P.osc(periodicWave(ctx, 'reed'), f0, at, at + dur + 0.02);
    curve(o.frequency, at, dur, pw([[0, f0], [0.5, f1], [1, lerp(f0, f1, 0.6)]]), 32);
    const g = P.gain(0);
    curve(g.gain, at, dur, (u) => peak * pw([[0, 0], [0.15, 1], [0.7, 0.8], [1, 0]])(u), 48);
    o.connect(g);
    g.connect(horn);
  };
  const d1 = rand(0.11, 0.15);
  part(t, d1, f, f * 1.38, 0.5);
  part(t + d1 + rand(0.02, 0.04), rand(0.08, 0.11), f * 1.15, f * 0.86, 0.26);
  return P.finish();
}

/** A treat landing: a dry tick and a couple of tiny hops. */
export function treatDrop(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  let at = P.t0;
  let lv = 1;
  let gap = rand(0.085, 0.11);
  for (let i = 0; i < 3; i++) {
    P.hit(at, { type: 'highpass', freq: 2500, peak: 0.4 * lv, attack: 0.0006, tau: 0.004 });
    P.ping(at, { freq: vary(2500, 0.1), peak: 0.1 * lv, attack: 0.0008, tau: 0.006 });
    P.hit(at, { freq: 900, q: 1.5, peak: 0.25 * lv, attack: 0.001, tau: 0.008 });
    at += gap;
    gap *= 0.6;
    lv *= 0.5;
  }
  return P.finish();
}

/** A pinch of catnip: a dry, leafy shake. */
export function catnipDrop(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const dur = rand(0.3, 0.4);
  const grains = Array.from({ length: 48 }, () => (Math.random() < 0.55 ? rand(0.3, 1) : 0.08));
  const env = pw([[0, 0], [0.12, 1], [0.45, 0.6], [1, 0]]);
  const amp = (u) => env(u) * grains[Math.min(47, Math.floor(u * 48))];
  P.air(P.t0, dur, { type: 'highpass', freq: 3200, q: 0.7, res: 1200, amp, peak: 0.26 });
  P.air(P.t0, dur, { freq: 1900, q: 1.2, res: 1200, amp, peak: 0.22 });
  return P.finish();
}

/** "pspsps": the player calling the cats. */
export function call(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  let at = P.t0;
  const n = randInt(3, 4);
  for (let i = 0; i < n; i++) {
    const s = rand(0.07, 0.095);
    // "p": a tiny pop of the lips
    P.hit(at, { freq: 1100, q: 0.8, peak: 0.3, attack: 0.001, tau: 0.006 });
    // "s"
    P.air(at + 0.012, s, { freq: vary(6800, 0.06), q: 1.6, amp: pw([[0, 0], [0.2, 1], [0.7, 0.8], [1, 0]]), peak: 0.42 });
    P.air(at + 0.012, s, { type: 'highpass', freq: 8500, q: 0.6, amp: pw([[0, 0], [0.2, 1], [1, 0]]), peak: 0.1 });
    at += s + rand(0.05, 0.075);
  }
  return P.finish();
}

/** A prop pushed a little way across a table. */
export function nudge(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const dur = rand(0.12, 0.17);
  const grit = Array.from({ length: 20 }, () => rand(0.4, 1));
  const amp = (u) => pw([[0, 0], [0.2, 1], [1, 0]])(u) * grit[Math.min(19, Math.floor(u * 20))];
  P.air(P.t0, dur, { freq: vary(900, 0.15), q: 2.2, res: 700, amp, peak: 0.55 });
  P.air(P.t0, dur, { freq: vary(2400, 0.15), q: 1.5, res: 700, amp, peak: 0.14 });
  return P.finish();
}

/** A prop going over the edge: barely a breath of air. */
export function propFall(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  P.air(P.t0, 0.26, { freq: pw([[0, 500], [1, 1400]]), q: 1.5, amp: pw([[0, 0], [0.6, 1], [1, 0]]), peak: 0.14 });
  return P.finish();
}

/**
 * A prop hitting the floor. kind: mug / cup / pot / vase clink like ceramic, remote / pen clatter like
 * plastic, book slaps, ball clacks; each with a couple of smaller secondary bounces. speed in m/s.
 */
export function propLand(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const t = P.t0;
  const kind = p.kind ?? 'mug';
  const lv = 0.35 + 0.65 * clamp01(num(p.speed, 3) / 5) ** 0.7;
  const ceramic = { mug: 1900, cup: 2350, pot: 1350, vase: 1600 }[kind];
  if (ceramic) {
    const base = vary(ceramic, 0.04);
    const ratio = [1, 1.59, 2.41, 3.17];
    const strike = (at, level, ring) => {
      for (let i = 0; i < 4; i++) {
        P.ping(at, { freq: base * ratio[i] * vary(1, 0.003), peak: level * [0.2, 0.15, 0.09, 0.05][i], attack: 0.0008, tau: [0.05, 0.035, 0.022, 0.014][i] * ring });
      }
      P.hit(at, { type: 'highpass', freq: 3000, peak: level * 0.3, attack: 0.0005, tau: 0.003 });
      P.hit(at, { type: 'lowpass', freq: 500, peak: level * 0.35, attack: 0.002, tau: 0.012 });
    };
    strike(t, lv, 1);
    const g1 = rand(0.11, 0.15);
    strike(t + g1, lv * 0.42, 0.7);
    strike(t + g1 + rand(0.06, 0.085), lv * 0.2, 0.5);
    // and it rocks to a standstill
    P.air(t + g1 + 0.1, 0.22, { freq: base * 0.55, q: 6, res: 600, amp: (u) => (1 - u) * Math.abs(Math.sin(u * 22)), peak: 0.16 * lv });
  } else if (kind === 'book') {
    P.hit(t, { type: 'lowpass', freq: 900, peak: 0.75 * lv, attack: 0.002, tau: 0.02 });
    P.ping(t, { freq: 140, freqTo: 75, sweep: 0.06, peak: 0.34 * lv, attack: 0.003, tau: 0.035 });
    P.hit(t + 0.004, { freq: 2200, q: 0.8, peak: 0.16 * lv, attack: 0.001, tau: 0.01 });
    P.hit(t + rand(0.07, 0.1), { type: 'lowpass', freq: 600, peak: 0.2 * lv, attack: 0.003, tau: 0.016 });
  } else if (kind === 'ball') {
    let at = t;
    let level = lv;
    let gap = rand(0.14, 0.18);
    for (let i = 0; i < 3; i++) {
      P.hit(at, { freq: vary(1750, 0.05), q: 5, peak: 1.4 * level, attack: 0.0008, tau: 0.008 });
      P.hit(at, { freq: vary(3400, 0.05), q: 5, peak: 1.0 * level, attack: 0.0008, tau: 0.006 });
      at += gap;
      gap *= 0.62;
      level *= 0.5;
    }
  } else {
    // remote / pen: light hollow plastic that clatters several times
    const f1 = kind === 'pen' ? 2600 : 1250;
    const f2 = kind === 'pen' ? 5200 : 2900;
    let at = t;
    let level = lv;
    const n = randInt(4, 5);
    for (let i = 0; i < n; i++) {
      P.hit(at, { freq: vary(f1, 0.08), q: 6, peak: 1.5 * level, attack: 0.0007, tau: 0.007 });
      P.hit(at, { freq: vary(f2, 0.08), q: 5, peak: 0.9 * level, attack: 0.0007, tau: 0.005 });
      P.hit(at, { type: 'lowpass', freq: 600, peak: 0.25 * level, attack: 0.002, tau: 0.01 });
      at += rand(0.045, 0.1) * (1 - i * 0.12);
      level *= rand(0.5, 0.75);
    }
  }
  return P.finish();
}

/** A tweet: a quick sine swoop with a faint octave. */
function tweet(P, t, f0, f1, f2, dur, peak, to) {
  const shape = pw([[0, f0], [0.45, f1], [1, f2]]);
  const o = P.osc('sine', f0, t, t + dur + 0.02);
  curve(o.frequency, t, dur, shape, 32);
  const o2 = P.osc('sine', f0 * 2, t, t + dur + 0.02);
  curve(o2.frequency, t, dur, (u) => shape(u) * 2, 32);
  const g = P.gain(0);
  curve(g.gain, t, dur, (u) => peak * Math.sin(Math.PI * u) ** 0.8, 40);
  const g2 = P.gain(0.18);
  o.connect(g);
  o2.connect(g2);
  g2.connect(g);
  g.connect(to ?? P.out);
}
function birdPhrase(P, t, level, to) {
  let at = t;
  const n = randInt(2, 3);
  const base = rand(3300, 4300);
  for (let i = 0; i < n; i++) {
    const d = rand(0.055, 0.09);
    const f = base * vary(1, 0.08);
    if (Math.random() < 0.5) tweet(P, at, f, f * rand(1.25, 1.5), f * rand(0.95, 1.15), d, level * rand(0.7, 1), to);
    else tweet(P, at, f * 1.35, f * 0.95, f * 1.2, d, level * rand(0.7, 1), to);
    at += d + rand(0.04, 0.09);
  }
  return at;
}

/** A bird lands on the sill: a flutter of wings. */
export function birdArrive(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const dur = rand(0.45, 0.6);
  const flaps = rand(17, 22) * dur;
  const amp = (u) => pw([[0, 0], [0.15, 1], [0.6, 0.7], [1, 0]])(u) * Math.max(0, Math.sin(Math.PI * 2 * flaps * u * (1 - 0.25 * u))) ** 1.5;
  P.air(P.t0, dur, { freq: pw([[0, 1500], [1, 2300]]), q: 0.9, res: 700, amp, peak: 0.42 });
  P.air(P.t0, dur, { type: 'lowpass', freq: 500, q: 0.5, res: 700, amp, peak: 0.3 });
  return P.finish();
}

/** Two or three bright tweets from the bird at the window. */
export function birdChirp(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  birdPhrase(P, P.t0, 0.3);
  return P.finish();
}

/** The laser pointer's button. */
export function laserOn(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  P.hit(P.t0, { type: 'highpass', freq: 3000, peak: 0.22, attack: 0.0005, tau: 0.003 });
  P.ping(P.t0, { freq: 2300, peak: 0.12, attack: 0.0008, tau: 0.007 });
  return P.finish();
}
export function laserOff(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  P.hit(P.t0, { type: 'highpass', freq: 2200, peak: 0.16, attack: 0.0005, tau: 0.003 });
  P.ping(P.t0, { freq: 1500, peak: 0.1, attack: 0.0008, tau: 0.007 });
  return P.finish();
}

/** The feather wand whipped through the air; speed in m/s. */
export function wandSwish(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const v = clamp01(num(p.speed, 4) / 9);
  const dur = 0.24 - 0.08 * v;
  const amp = pw([[0, 0], [0.45, 1], [1, 0]]);
  P.air(P.t0, dur, { freq: pw([[0, 900], [0.5, 2200 + 2200 * v], [1, 1300]]), q: 1.8, amp, peak: 0.25 + 0.4 * v });
  P.air(P.t0, dur, { type: 'highpass', freq: 5000, q: 0.6, amp, peak: 0.04 + 0.08 * v });
  return P.finish();
}

// ------------------------------------------------------------------------------------------ feedback

/** A warm bell-like note: fundamental, soft octave, softer twelfth. */
function chimeNote(P, t, freq, peak, tau, to) {
  P.ping(t, { freq, peak, attack: 0.006, tau, to });
  P.ping(t, { freq: freq * 2, peak: peak * 0.28, attack: 0.004, tau: tau * 0.55, to });
  P.ping(t, { freq: freq * 3.01, peak: peak * 0.08, attack: 0.003, tau: tau * 0.3, to });
}

/** Tool changed: a soft tick. */
export function toolChange(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  P.ping(P.t0, { freq: 950, freqTo: 760, sweep: 0.03, peak: 0.16, attack: 0.002, tau: 0.012 });
  P.hit(P.t0, { freq: 2200, q: 1, peak: 0.08, attack: 0.001, tau: 0.004 });
  return P.finish();
}

/** A Moment was unlocked: a warm three-note chime. */
export function momentChime(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const notes = [659.26, 783.99, 1046.5]; // E5 G5 C6
  notes.forEach((f, i) => chimeNote(P, P.t0 + i * 0.15, f, 0.17, 0.3 + i * 0.06));
  return P.finish();
}

/** Friendship level went up: a short rising arpeggio. */
export function friendshipUp(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const notes = [523.25, 659.26, 783.99, 1046.5, 1318.5]; // C5 E5 G5 C6 E6
  notes.forEach((f, i) => chimeNote(P, P.t0 + i * 0.075, f, 0.13 + (i === 4 ? 0.03 : 0), i === 4 ? 0.3 : 0.12));
  return P.finish();
}

/** The game begins: one gentle chord. */
export function gameStart(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const notes = [261.63, 392.0, 493.88, 659.26, 880.0]; // C4 G4 B4 E5 A5: Cmaj13, open and gentle
  notes.forEach((f, i) => {
    const t = P.t0 + i * 0.035;
    P.ping(t, { freq: f, peak: 0.085, attack: 0.05, tau: 0.42 });
    P.ping(t, { freq: f * 2, peak: 0.02, attack: 0.03, tau: 0.2 });
  });
  return P.finish();
}

/** HUD feedback: 'click' | 'select' | 'open' | 'close' | 'error'. */
export function uiSound(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const t = P.t0;
  switch (p.name) {
    case 'select':
      P.ping(t, { freq: 700, peak: 0.12, attack: 0.003, tau: 0.03 });
      P.ping(t + 0.06, { freq: 1050, peak: 0.12, attack: 0.003, tau: 0.045 });
      break;
    case 'open':
      P.ping(t, { freq: 520, freqTo: 880, sweep: 0.09, peak: 0.13, attack: 0.008, tau: 0.04 });
      break;
    case 'close':
      P.ping(t, { freq: 820, freqTo: 480, sweep: 0.09, peak: 0.13, attack: 0.008, tau: 0.04 });
      break;
    case 'error':
      P.ping(t, { wave: 'triangle', freq: 233, peak: 0.16, attack: 0.004, tau: 0.035 });
      P.ping(t + 0.11, { wave: 'triangle', freq: 196, peak: 0.16, attack: 0.004, tau: 0.05 });
      break;
    default:
      // click
      P.ping(t, { freq: 1250, freqTo: 1000, sweep: 0.02, peak: 0.13, attack: 0.0015, tau: 0.009 });
      P.hit(t, { freq: 2600, q: 1, peak: 0.07, attack: 0.0008, tau: 0.003 });
  }
  return P.finish();
}

// ------------------------------------------------------------------------------------------ ambience

/**
 * The room at rest. 'day' = room tone and sparse, distant birdsong; 'evening' = quieter room tone and
 * crickets. Persistent beds plus sparse events scheduled by tick(now, horizon).
 *
 * @returns {{ patch: Patch, mode: string, setMode(mode: 'day'|'evening', at: number, fade?: number): void,
 *             tick(now: number, horizon: number): void, stop(at: number, fade?: number): void }}
 */
export function createAmbience(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const t0 = P.t0;
  const evening = p.mode === 'evening';
  // room tone: a soft low rumble and the faintest breath of air
  const room = P.gain(evening ? 0.6 : 1);
  const nz = P.noise(t0, undefined);
  const lp1 = P.filter('lowpass', 150, 0.5);
  const lp2 = P.filter('lowpass', 420, 0.5);
  const rumble = P.gain(0.5);
  nz.connect(lp1);
  lp1.connect(lp2);
  lp2.connect(rumble);
  rumble.connect(room);
  const nz2 = P.noise(t0, undefined);
  const airBand = P.filter('bandpass', 1800, 0.35);
  const airAmt = P.gain(0.0035);
  nz2.connect(airBand);
  airBand.connect(airAmt);
  airAmt.connect(room);
  // the room tone breathes very slowly so it never sounds like a held tape hiss
  const sway = P.wobble(t0, undefined, 0.6);
  const swayAmt = P.gain(0.12);
  sway.connect(swayAmt);
  swayAmt.connect(rumble.gain);
  room.connect(P.out);

  // each mode's sparse events go through their own fader, so a mode change crossfades them too
  const day = P.gain(evening ? 0 : 1);
  const far = P.filter('lowpass', 5200, 0.5); // birds are outside the window
  far.connect(day);
  day.connect(P.out);
  const eve = P.gain(evening ? 1 : 0);
  eve.connect(P.out);
  // a distant field of crickets behind the nearer soloists
  const nz3 = P.noise(t0, undefined);
  const field = P.filter('bandpass', 5600, 9);
  const fieldAmt = P.gain(0.02);
  const shimmer = P.osc('sine', 31, t0);
  const shimmerAmt = P.gain(0.014);
  nz3.connect(field);
  field.connect(fieldAmt);
  fieldAmt.connect(eve);
  shimmer.connect(shimmerAmt);
  shimmerAmt.connect(fieldAmt.gain);

  const st = {
    mode: evening ? 'evening' : 'day',
    nextBird: t0 + rand(1.5, 4),
    crickets: [
      { f: vary(4700, 0.03), pan: -0.5, next: t0 + rand(0.3, 1), rest: 0, gap: rand(0.5, 0.62), level: 1 },
      { f: vary(5250, 0.03), pan: 0.45, next: t0 + rand(0.8, 2), rest: 0, gap: rand(0.62, 0.78), level: 0.65 },
    ],
  };
  const live = new Set();
  const spawn = (at, to, pan, build) => {
    const E = new Patch(ctx, to, at, { pan });
    build(E);
    live.add(E);
    E.onended = () => live.delete(E);
    E.finish();
  };
  const cricketChirp = (E, c, at) => {
    // one chirp = three or four wing strokes, each a short burst of a nearly pure tone
    const strokes = randInt(3, 4);
    const stroke = 0.021;
    const dur = strokes * stroke;
    const o = E.osc('sine', c.f * vary(1, 0.004), at, at + dur + 0.02);
    const g = E.gain(0);
    curve(g.gain, at, dur, (u) => 0.03 * c.level * Math.sin(Math.PI * ((u * strokes) % 1)) ** 2 * (0.7 + 0.3 * u), strokes * 16);
    o.connect(g);
    g.connect(E.out);
  };

  return {
    patch: P,
    get mode() {
      return st.mode;
    },
    setMode(mode, at, fade = 4) {
      const m = mode === 'evening' ? 'evening' : 'day';
      const t = Math.max(at, ctx.currentTime);
      st.mode = m;
      const tau = Math.max(0.01, fade / 3.5);
      for (const [param, v] of [[room.gain, m === 'evening' ? 0.6 : 1], [day.gain, m === 'day' ? 1 : 0], [eve.gain, m === 'evening' ? 1 : 0]]) {
        param.cancelScheduledValues(t);
        param.setTargetAtTime(v, t, tau);
      }
      if (m === 'day') st.nextBird = Math.max(st.nextBird, t + rand(1, 3));
      else for (const c of st.crickets) c.next = Math.max(c.next, t + rand(0.5, 2));
    },
    tick(now, horizon) {
      if (st.mode === 'day') {
        while (st.nextBird < horizon) {
          const at = Math.max(st.nextBird, now);
          spawn(at, far, rand(-0.8, 0.8), (E) => {
            let t = at;
            const phrases = Math.random() < 0.3 ? 2 : 1;
            for (let i = 0; i < phrases; i++) t = birdPhrase(E, t, rand(0.012, 0.03)) + rand(0.15, 0.3);
          });
          st.nextBird = at + rand(3.5, 10);
        }
      } else {
        for (const c of st.crickets) {
          while (c.next < horizon) {
            const at = Math.max(c.next, now);
            spawn(at, eve, c.pan, (E) => cricketChirp(E, c, at));
            // crickets sing in runs and then fall silent for a while
            c.rest = c.rest > 0 ? c.rest - 1 : 0;
            if (c.rest === 0 && Math.random() < 0.07) {
              c.next = at + rand(1.5, 5);
              c.rest = randInt(4, 8);
            } else {
              c.next = at + c.gap * vary(1, 0.05);
            }
          }
        }
      }
    },
    stop(at, fade = 0.3) {
      for (const E of [...live]) E.stop(at, Math.min(fade, 0.05));
      P.stop(at, fade);
    },
    /** Releases everything at once (engine shutdown). */
    dispose() {
      for (const E of [...live]) E.dispose();
      P.dispose();
    },
  };
}

/** Lab demo of the ambience: p.mode for `seconds`, or 'crossfade' from day into evening half way. */
export function ambienceDemo(ctx, dest, when, p = {}) {
  const dur = num(p.seconds, 12);
  const cross = p.mode === 'crossfade';
  const amb = createAmbience(ctx, dest, when, { ...p, mode: cross ? 'day' : p.mode });
  const t = amb.patch.t0;
  // fade the bed in so the demo starts cleanly, as the engine does
  amb.patch.out.gain.setValueAtTime(0, t);
  amb.patch.out.gain.linearRampToValueAtTime(num(p.gain, 1), t + 0.4);
  if (cross) {
    amb.tick(t, t + dur * 0.4);
    amb.setMode('evening', t + dur * 0.4, 3);
  }
  amb.tick(t, t + dur - 1);
  amb.stop(t + dur - 0.6, 0.3);
  return amb.patch;
}

// ------------------------------------------------------------------------------------------ music

const PENTATONIC = [0, 2, 4, 7, 9];
const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);

/** One music-box note: a soft tine with a quickly fading octave and the faint "tink" of the comb. */
function boxNote(P, t, freq, vel, to) {
  const tau = clamp(0.62 * (520 / freq) ** 0.35, 0.3, 0.8);
  P.ping(t, { freq, peak: 0.22 * vel, attack: 0.006, tau, to });
  P.ping(t, { freq: freq * 2.003, peak: 0.045 * vel, attack: 0.004, tau: tau * 0.4, to });
  if (freq * 5.4 < 9000) P.ping(t, { freq: freq * 5.4, peak: 0.012 * vel, attack: 0.001, tau: 0.02, to });
}

/**
 * A sparse generative lullaby: short pentatonic phrases on a music box, long gaps between them, a different
 * key and a different wander every time. Schedules ahead only when tick() is called.
 *
 * @returns {{ patch: Patch, tick(now: number, horizon: number): void, setEnabled(on: boolean, at: number): void,
 *             stop(at: number, fade?: number): void, dispose(): void }}
 */
export function createMusic(ctx, dest, when, p = {}) {
  const P = new Patch(ctx, dest, when, p);
  const t0 = P.t0;
  // bus: notes -> soft low-pass -> out, plus a dark feedback echo for a little dreaminess
  const input = P.gain(1);
  const soften = P.filter('lowpass', 3400, 0.5);
  input.connect(soften);
  soften.connect(P.out);
  const echo = ctx.createDelay(1);
  P.reg(echo);
  echo.delayTime.value = 0.37;
  const fb = P.gain(0.34);
  const dark = P.filter('lowpass', 1700, 0.5);
  const wet = P.gain(0.3);
  soften.connect(echo);
  echo.connect(dark);
  dark.connect(fb);
  fb.connect(echo);
  dark.connect(wet);
  wet.connect(P.out);
  // a silent source keeps the patch (and its echo) alive until stop()
  const keep = P.osc('sine', 20, t0);
  const mute = P.gain(0);
  keep.connect(mute);
  mute.connect(P.out);

  const st = {
    on: p.enabled !== false,
    root: pick([60, 62, 63, 65, 67]) + 12, // the phrase register starts an octave above middle C
    degree: randInt(2, 6),
    next: t0 + num(p.firstNote, rand(1.5, 4)),
    left: 0, // notes left in the current phrase
    first: false,
    beat: rand(0.85, 1.1),
  };
  const live = new Set();
  const hz = (degree) => midiHz(st.root + 12 * Math.floor(degree / 5) + PENTATONIC[((degree % 5) + 5) % 5]);

  return {
    patch: P,
    setEnabled(on, at) {
      st.on = !!on;
      if (st.on) st.next = Math.max(st.next, Math.max(at, ctx.currentTime) + rand(1, 3));
    },
    tick(now, horizon) {
      if (!st.on) return;
      while (st.next < horizon) {
        const at = Math.max(st.next, now);
        if (st.left <= 0) {
          // a new phrase: new length, new tempo, and now and then a low note under its first step
          st.left = randInt(3, 6);
          st.first = true;
          st.beat = rand(0.8, 1.1);
          if (Math.random() < 0.3) st.degree = pick([0, 2, 4, 5, 7]);
        }
        const last = st.left === 1;
        // wander by steps, lean back toward the middle, and come to rest on the tonic, third or fifth
        let step = pick([-2, -1, -1, 1, 1, 2]);
        if (st.degree > 8) step = -Math.abs(step);
        if (st.degree < 1) step = Math.abs(step);
        st.degree += step;
        if (last) st.degree = [0, 2, 3, 5, 7, 8].reduce((a, b) => (Math.abs(b - st.degree) < Math.abs(a - st.degree) ? b : a));
        const degree = st.degree;
        const first = st.first;
        st.first = false;
        const E = new Patch(ctx, input, at, { pan: rand(-0.25, 0.25) });
        boxNote(E, at, hz(degree), rand(0.55, 1) * (last ? 0.8 : 1));
        if (first && Math.random() < 0.6) boxNote(E, at, hz(degree % 5) / 4, 0.5);
        live.add(E);
        E.onended = () => live.delete(E);
        E.finish();
        st.left--;
        const beats = last ? 0 : pick([1, 1, 1, 2, 2, 0.5]);
        st.next = at + (last ? rand(4, 9.5) : st.beat * beats * vary(1, 0.03));
      }
    },
    stop(at, fade = 0.5) {
      st.on = false;
      for (const E of [...live]) E.stop(at, Math.min(fade, 0.2));
      P.stop(at, fade);
    },
    dispose() {
      for (const E of [...live]) E.dispose();
      P.dispose();
    },
  };
}

/** Lab demo of the music: `seconds` of lullaby. */
export function musicDemo(ctx, dest, when, p = {}) {
  const dur = num(p.seconds, 40);
  const music = createMusic(ctx, dest, when, { ...p, firstNote: 0.3 });
  const t = music.patch.t0;
  music.tick(t, t + dur - 4.5);
  music.patch.stop(t + dur - 0.5, 0.25);
  return music.patch;
}

// ------------------------------------------------------------------------------------------ catalogue

/** cat:vocal kind -> synth function. */
export const VOCALS = { meow, mew, trill, chirp, chatter, purr: purrBurst, hiss, growl, yowl, mrrp, yawn };

const def = (fn, dur, extra = {}) => ({ fn, dur, group: 'fx', params: {}, ...extra });
const withParams = (fn, base) => (ctx, dest, when, p = {}) => fn(ctx, dest, when, { ...base, ...p });

/**
 * Every sound by name, for the lab, the checker and anything else that wants to audition one.
 *   fn      (ctx, dest, when, params) -> Patch
 *   dur     [min, max] intended audible duration in seconds
 *   group   'voice' | 'fx' | 'ui' | 'ambience' | 'music'
 *   pitch   [fmin, fmax] Hz when the sound has a fundamental worth tracking
 *   render  seconds the lab should render (default: max duration + 0.5)
 */
export const SOUNDS = {
  meow: def(meow, [0.5, 0.9], { group: 'voice', pitch: [200, 1400] }),
  mew: def(mew, [0.2, 0.4], { group: 'voice', pitch: [400, 2000] }),
  trill: def(trill, [0.28, 0.52], { group: 'voice', pitch: [180, 1200] }),
  chirp: def(chirp, [0.07, 0.16], { group: 'voice', pitch: [400, 2600] }),
  chatter: def(chatter, [0.35, 1.0], { group: 'voice', pitch: [300, 1400] }),
  purrBurst: def(purrBurst, [1.0, 1.8], { group: 'voice', pitch: [16, 60] }),
  hiss: def(hiss, [0.6, 1.0], { group: 'voice' }),
  growl: def(growl, [0.8, 1.4], { group: 'voice', pitch: [50, 300] }),
  yowl: def(yowl, [1.3, 2.2], { group: 'voice', pitch: [200, 1400] }),
  mrrp: def(mrrp, [0.18, 0.36], { group: 'voice', pitch: [180, 1100] }),
  yawn: def(yawn, [0.9, 1.4], { group: 'voice', pitch: [400, 2400] }),
  purr: def(purrDemo, [5, 6.2], { group: 'voice', pitch: [16, 60], render: 6.4 }),

  pounce: def(pounce, [0.15, 0.32]),
  land: def(land, [0.06, 0.4], { params: { impact: 0.7 } }),
  jump: def(jump, [0.04, 0.25]),
  bat: def(bat, [0.02, 0.15], { params: { power: 0.6 } }),
  catch: def(catchToy, [0.25, 0.6], { pitch: [180, 1100] }),
  miss: def(miss, [0.1, 0.2]),
  biteKibble: def(withParams(bite, { what: 'kibble' }), [0.03, 0.25]),
  biteTreat: def(withParams(bite, { what: 'treat' }), [0.03, 0.2]),
  lap: def(lap, [0.04, 0.2]),
  scratch: def(scratch, [0.2, 0.35]),
  swat: def(swat, [0.08, 0.25]),
  zoomies: def(zoomies, [0.45, 1.2]),
  sleep: def(sleepSigh, [0.7, 1.35]),

  throw: def(throwToy, [0.12, 0.3], { params: { speed: 6 } }),
  bounceBall: def(withParams(bounce, { kind: 'ball', on: 'floor', speed: 4 }), [0.08, 0.7]),
  bounceBallSoft: def(withParams(bounce, { kind: 'ball', on: 'soft', speed: 4 }), [0.05, 0.5]),
  bounceYarn: def(withParams(bounce, { kind: 'yarn', on: 'floor', speed: 4 }), [0.04, 0.3]),
  bounceMouse: def(withParams(bounce, { kind: 'mouse', on: 'floor', speed: 4 }), [0.03, 0.25]),
  bounceTreat: def(withParams(bounce, { kind: 'treat', on: 'floor', speed: 3 }), [0.01, 0.12]),
  jingle: def(jingle, [0.15, 0.8], { params: { intensity: 0.7 } }),
  squeak: def(squeak, [0.18, 0.36], { pitch: [900, 3200] }),
  treatDrop: def(treatDrop, [0.1, 0.3]),
  catnipDrop: def(catnipDrop, [0.2, 0.42]),
  call: def(call, [0.35, 0.75]),
  nudge: def(nudge, [0.08, 0.2]),
  propFall: def(propFall, [0.12, 0.3]),
  landMug: def(withParams(propLand, { kind: 'mug', speed: 3.5 }), [0.3, 0.75]),
  landVase: def(withParams(propLand, { kind: 'vase', speed: 3.5 }), [0.3, 0.75]),
  landRemote: def(withParams(propLand, { kind: 'remote', speed: 3.5 }), [0.15, 0.5]),
  landPen: def(withParams(propLand, { kind: 'pen', speed: 3.5 }), [0.12, 0.5]),
  landBook: def(withParams(propLand, { kind: 'book', speed: 3.5 }), [0.08, 0.35]),
  birdArrive: def(birdArrive, [0.35, 0.62]),
  birdChirp: def(birdChirp, [0.15, 0.55], { pitch: [2000, 7000] }),
  laserOn: def(laserOn, [0.01, 0.08]),
  laserOff: def(laserOff, [0.01, 0.08]),
  wandSwish: def(wandSwish, [0.1, 0.26], { params: { speed: 5 } }),

  toolChange: def(toolChange, [0.02, 0.12], { group: 'ui' }),
  moment: def(momentChime, [0.9, 2.6], { group: 'ui', pitch: [400, 1400], render: 3.8 }),
  friendship: def(friendshipUp, [0.6, 2.2], { group: 'ui', pitch: [400, 1600] }),
  gameStart: def(gameStart, [1.2, 3.4], { group: 'ui' }),
  uiClick: def(withParams(uiSound, { name: 'click' }), [0.01, 0.1], { group: 'ui' }),
  uiSelect: def(withParams(uiSound, { name: 'select' }), [0.1, 0.4], { group: 'ui' }),
  uiOpen: def(withParams(uiSound, { name: 'open' }), [0.08, 0.35], { group: 'ui' }),
  uiClose: def(withParams(uiSound, { name: 'close' }), [0.08, 0.35], { group: 'ui' }),
  uiError: def(withParams(uiSound, { name: 'error' }), [0.2, 0.5], { group: 'ui' }),

  ambienceDay: def(withParams(ambienceDemo, { mode: 'day' }), [10, 12.2], { group: 'ambience', render: 12.2 }),
  ambienceEvening: def(withParams(ambienceDemo, { mode: 'evening' }), [10, 12.2], { group: 'ambience', render: 12.2 }),
  ambienceCrossfade: def(withParams(ambienceDemo, { mode: 'crossfade' }), [10, 12.2], { group: 'ambience', render: 12.2 }),
  music: def(musicDemo, [25, 40.2], { group: 'music', render: 40.2 }),
};
