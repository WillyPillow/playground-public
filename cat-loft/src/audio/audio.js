// Cat Loft audio engine: the live half of the audio layer.
//
// The synthesis itself lives in ./synth.js (pure functions that schedule nodes on any BaseAudioContext).
// This file owns the AudioContext, the mix (buses -> compressor -> soft limiter -> master), polyphony and
// rate limiting, the continuous sounds (each cat's purr, the ambience, the lullaby) and the wiring from
// gameplay events on the bus to sounds.
//
//   const audio = createAudio({ bus, locate });
//   window.addEventListener('pointerup', () => audio.unlock());     // any user gesture; cheap to repeat
//   each frame: audio.update(dt, { cats: [{ id, purr, pan, gain, voice, asleep }], mode });
//
// Nothing here creates an AudioContext before unlock(), and nothing throws when audio is unavailable,
// suspended, interrupted or closed: every method just becomes a silent no-op.
import * as synth from './synth.js';
import { clamp, clamp01, lerp } from '../core/math.js';

export { synth };
export { SOUNDS, VOCALS, Patch, stats as synthStats, createPurr, createAmbience, createMusic } from './synth.js';

/** Mix levels. Cats on top, effects below, ambience and music far below. */
export const MIX = Object.freeze({
  voices: 1.0,
  purr: 0.6,
  fx: 0.62,
  ui: 0.55,
  ambience: 0.3,
  music: 0.22,
});
export const MAX_VOICES = 16;
const MAX_PURRS = 4;
const DEFAULT_VOLUME = 0.8;

// priorities for voice stealing: higher survives
const PRI = { voice: 4, chime: 3.5, ui: 3, big: 2.5, fx: 2, small: 1 };

const num = (x, fallback) => (Number.isFinite(x) ? x : fallback);
const DONE_FALSE = Promise.resolve(false);
const DONE_TRUE = Promise.resolve(true);

/** Soft limiter curve: transparent below 0.6, then bends smoothly toward a ceiling of 0.92. */
function limiterCurve() {
  const n = 2049;
  const curve = new Float32Array(n);
  const knee = 0.6;
  const ceil = 0.92;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    const y = a <= knee ? a : knee + (ceil - knee) * Math.tanh((a - knee) / (ceil - knee));
    curve[i] = Math.sign(x) * y;
  }
  return curve;
}

/**
 * @param {object} [opts]
 * @param {{ on(type: string, fn: Function): () => void }} [opts.bus]   the shared Emitter
 * @param {(pos: {x:number,y:number,z:number}) => { pan: number, gain: number }} [opts.locate]
 * @param {() => BaseAudioContext} [opts.contextFactory]  tests only: supply the context (e.g. an OfflineAudioContext)
 */
export function createAudio({ bus, locate, contextFactory } = {}) {
  let ctx = null; // created by unlock()
  let live = true; // false for an OfflineAudioContext (which has no clock of its own to suspend)
  let graph = null; // { voices, purr, fx, ui, ambience, music, world, master, nodes: [] }
  let disposed = false;
  let unavailable = false;
  let wantSuspended = false;
  let paused = false;
  let resuming = null;

  const settings = { muted: false, volume: DEFAULT_VOLUME, music: true };
  let mode = 'day';
  let frameMode = null;

  /** one-shots: Set<{ patch, pri, born, counted }> */
  const shots = new Set();
  let voiceCount = 0;
  /** last time a rate-limit key fired */
  const lastFired = new Map();
  /** the vocalisation each cat is in the middle of: cat id -> entry */
  const speaking = new Map();
  /** continuous purrs: cat id -> { purr, level, quietFor } */
  const purrs = new Map();
  let ambience = null;
  let music = null;
  let nextTick = 0;

  // ---------------------------------------------------------------------------------------- context

  const usable = () => !!ctx && !!graph && !disposed && (live ? ctx.state === 'running' : true);
  const now = () => ctx.currentTime;

  function buildGraph() {
    const nodes = [];
    const gain = (v) => {
      const g = ctx.createGain();
      g.gain.value = v;
      nodes.push(g);
      return g;
    };
    const pre = gain(1);
    // the cats' world can be ducked as one (game paused) without touching the UI, ambience or music
    const world = gain(1);
    world.connect(pre);
    const g = {
      nodes,
      world,
      voices: gain(MIX.voices),
      purr: gain(MIX.purr),
      fx: gain(MIX.fx),
      ui: gain(MIX.ui),
      ambience: gain(0),
      music: gain(settings.music ? MIX.music : 0),
    };
    g.voices.connect(world);
    g.purr.connect(world);
    g.fx.connect(world);
    g.ui.connect(pre);
    g.ambience.connect(pre);
    g.music.connect(pre);

    // gentle glue compression, its automatic make-up gain taken back out, then a soft limiter as a ceiling
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.knee.value = 10;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.22;
    nodes.push(comp);
    const trim = gain(0.62);
    const limiter = ctx.createWaveShaper();
    limiter.curve = limiterCurve();
    limiter.oversample = '2x';
    nodes.push(limiter);
    g.master = gain(0);
    pre.connect(comp);
    comp.connect(trim);
    trim.connect(limiter);
    limiter.connect(g.master);
    g.master.connect(ctx.destination);
    return g;
  }

  function masterTarget() {
    return settings.muted ? 0 : settings.volume ** 1.6;
  }
  function applyMaster(tau = 0.04) {
    if (!ctx || !graph) return;
    try {
      const t = now();
      graph.master.gain.cancelScheduledValues(t);
      graph.master.gain.setTargetAtTime(masterTarget(), t, tau);
    } catch {
      /* closed context */
    }
  }
  function fade(param, value, tau) {
    try {
      const t = now();
      param.cancelScheduledValues(t);
      param.setTargetAtTime(value, t, tau);
    } catch {
      /* closed context */
    }
  }

  function startBeds() {
    const t = now() + 0.02;
    try {
      ambience = synth.createAmbience(ctx, graph.ambience, t, { mode });
      graph.ambience.gain.setValueAtTime(0, t);
      graph.ambience.gain.linearRampToValueAtTime(MIX.ambience, t + 2.5);
      music = synth.createMusic(ctx, graph.music, t, { enabled: settings.music, firstNote: 3 + Math.random() * 3 });
    } catch (err) {
      console.warn('[audio] could not start the ambience', err);
    }
    nextTick = 0;
  }

  /** Drops every sound and the graph (context closed from outside, or dispose). */
  function teardown() {
    for (const e of [...shots]) e.patch.dispose();
    shots.clear();
    voiceCount = 0;
    speaking.clear();
    for (const p of purrs.values()) p.purr.patch.dispose();
    purrs.clear();
    ambience?.dispose();
    music?.dispose();
    ambience = music = null;
    if (graph) {
      for (const n of graph.nodes) {
        try {
          n.disconnect();
        } catch {
          /* not connected */
        }
      }
    }
    graph = null;
    lastFired.clear();
  }

  function createContext() {
    if (contextFactory) {
      ctx = contextFactory();
    } else {
      const Ctor = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      if (!Ctor) throw new Error('Web Audio is not available');
      ctx = new Ctor({ latencyHint: 'interactive' });
    }
    live = !(typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext);
    graph = buildGraph();
    if (live) {
      // iOS only opens the output once something has actually been played inside the gesture
      try {
        const blip = ctx.createBufferSource();
        blip.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
        blip.connect(ctx.destination);
        blip.onended = () => blip.disconnect();
        blip.start();
      } catch {
        /* not essential */
      }
    }
    graph.master.gain.value = 0;
    if (paused) graph.world.gain.value = 0;
    applyMaster(0.08);
    startBeds();
  }

  /**
   * Call from a user gesture (pointerup / click / keydown). Creates the AudioContext the first time, resumes
   * it when it is suspended or interrupted, and replaces it if it was closed. Cheap when already running.
   * Never throws or rejects. Resolves true when sound is running.
   */
  function unlock() {
    if (disposed || unavailable) return DONE_FALSE;
    if (ctx && (live ? ctx.state === 'running' : true) && graph) {
      wantSuspended = false;
      return DONE_TRUE;
    }
    try {
      if (ctx && ctx.state === 'closed') {
        teardown();
        ctx = null;
      }
      if (!ctx) createContext();
      if (!live) return DONE_TRUE;
      wantSuspended = false; // a gesture means the page is in front of the player
      if (ctx.state === 'running') return DONE_TRUE;
      if (!resuming) {
        const c = ctx;
        resuming = Promise.resolve()
          .then(() => c.resume())
          .then(
            () => c.state === 'running',
            () => false,
          )
          .then((ok) => {
            resuming = null;
            return ok;
          });
      }
      return resuming;
    } catch (err) {
      if (!ctx) {
        unavailable = true;
        console.warn('[audio] unavailable, continuing in silence:', err?.message ?? err);
      }
      return DONE_FALSE;
    }
  }

  /** Page hidden: stop the clock so nothing piles up or plays to nobody. */
  function suspend() {
    wantSuspended = true;
    if (!ctx || !live || disposed) return;
    try {
      if (ctx.state === 'running') ctx.suspend().catch(() => {});
    } catch {
      /* closed */
    }
  }

  /** Page visible again. (If the browser refuses without a gesture, the next unlock() does it.) */
  function resume() {
    wantSuspended = false;
    if (!ctx || !live || disposed) return;
    try {
      if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {});
    } catch {
      /* closed */
    }
  }

  // ---------------------------------------------------------------------------------------- one-shots

  /** True when `key` has not fired within `gap` seconds (and records that it now has). */
  function allow(key, gap) {
    const t = now();
    const last = lastFired.get(key);
    if (last !== undefined && t - last < gap && t >= last) return false;
    lastFired.set(key, t);
    return true;
  }

  function where(pos, floor = 0) {
    let pan = 0;
    let gain = 1;
    if (pos && typeof locate === 'function') {
      try {
        const r = locate(pos);
        pan = clamp(num(r?.pan, 0), -1, 1);
        gain = clamp01(num(r?.gain, 1));
      } catch {
        /* a broken locator must not silence the game */
      }
    }
    return { pan, gain: lerp(floor, 1, gain) };
  }

  /** Makes room for a sound of priority `pri`. Returns false when the new sound is the one to drop. */
  function makeRoom(pri) {
    while (voiceCount >= MAX_VOICES) {
      let victim = null;
      for (const e of shots) {
        if (!e.counted) continue;
        if (!victim || e.pri < victim.pri || (e.pri === victim.pri && e.born < victim.born)) victim = e;
      }
      if (!victim || victim.pri > pri) return false;
      release(victim);
      victim.patch.stop(now(), 0.03);
    }
    return true;
  }
  function release(entry) {
    if (!entry.counted) return;
    entry.counted = false;
    voiceCount--;
  }

  /**
   * Plays one sound. o: { bus, pri, pos, floor, level, key, gap }.
   * Returns the entry, or null when it was dropped (not running, rate-limited, out of voices).
   */
  function play(fn, params = {}, o = {}) {
    if (!usable() || typeof fn !== 'function') return null;
    try {
      if (o.key && !allow(o.key, o.gap ?? 0.05)) return null;
      const pri = o.pri ?? PRI.fx;
      if (!makeRoom(pri)) return null;
      const at = where(o.pos, o.floor ?? 0.12);
      const gain = at.gain * (o.level ?? 1);
      if (gain < 0.004) return null;
      const patch = fn(ctx, graph[o.bus ?? 'fx'], now() + 0.008, { ...params, gain, pan: at.pan });
      if (patch.done) return null;
      const entry = { patch, pri, born: now(), counted: true };
      shots.add(entry);
      voiceCount++;
      patch.onended = () => {
        release(entry);
        shots.delete(entry);
        if (entry.cat !== undefined && speaking.get(entry.cat) === entry) speaking.delete(entry.cat);
      };
      return entry;
    } catch (err) {
      console.warn('[audio] sound failed', err);
      return null;
    }
  }

  const voiceOf = (cat) => {
    const v = cat?.genome?.voice ?? cat?.voice;
    return { pitch: num(v?.pitch, 1), rasp: num(v?.rasp, 0.15) };
  };
  const posOf = (e) => e?.pos ?? e?.cat?.pos ?? e?.toy?.pos ?? e?.prop?.pos ?? null;
  const idOf = (x) => x?.id ?? '?';

  function vocal(e) {
    if (!e || !usable()) return;
    const fn = synth.VOCALS[e.kind];
    if (!fn) return;
    const id = idOf(e.cat);
    const intensity = clamp01(num(e.intensity, 0.6));
    // a cat that is already purring continuously does not need a purr burst on top
    if (e.kind === 'purr' && (purrs.get(id)?.level ?? 0) > 0.25) return;
    if (!allow(`vocal:${id}:${e.kind}`, 0.15)) return;
    // one mouth per cat: a new utterance cuts the old one short
    const prev = speaking.get(id);
    if (prev && !prev.patch.done) {
      prev.patch.stop(now(), 0.05);
      release(prev);
    }
    const entry = play(fn, { ...voiceOf(e.cat), intensity }, { bus: 'voices', pri: PRI.voice, pos: posOf(e), floor: 0.3 });
    if (entry) {
      entry.cat = id;
      speaking.set(id, entry);
    }
  }

  /** event name -> handler. Everything gameplay can make audible is in this one table. */
  const HANDLERS = {
    'game:start': () => play(synth.gameStart, {}, { bus: 'ui', pri: PRI.chime, key: 'game:start', gap: 1 }),
    'game:pause': () => {
      paused = true;
      if (usable()) fade(graph.world.gain, 0, 0.08);
    },
    'game:resume': () => {
      paused = false;
      if (usable()) fade(graph.world.gain, 1, 0.08);
    },
    'env:mode': (e) => setMode(e?.mode),
    moment: () => play(synth.momentChime, {}, { bus: 'ui', pri: PRI.chime, key: 'moment', gap: 0.6 }),
    'tool:change': () => play(synth.toolChange, {}, { bus: 'ui', pri: PRI.ui, key: 'tool', gap: 0.04 }),
    'laser:on': (e) => play(synth.laserOn, {}, { bus: 'ui', pri: PRI.ui, pos: e?.pos, floor: 0.8, key: 'laser:on', gap: 0.05 }),
    'laser:off': () => play(synth.laserOff, {}, { bus: 'ui', pri: PRI.ui, key: 'laser:off', gap: 0.05 }),
    'wand:swish': (e) => play(synth.wandSwish, { speed: num(e?.speed, 4) }, { pri: PRI.fx, pos: e?.pos, floor: 0.55, key: 'swish', gap: 0.13 }),
    'toy:throw': (e) => play(synth.throwToy, { speed: num(e?.speed, 5) }, { pri: PRI.fx, pos: posOf(e), floor: 0.6, key: 'throw', gap: 0.08 }),
    'toy:bounce': (e) => {
      const speed = num(e?.speed, 3);
      if (speed < 0.15 || !usable()) return;
      const id = idOf(e?.toy);
      // no machine-gun bounces: one per toy per 70 ms, and never two of anything within 25 ms
      if (!allow(`bounce:${id}`, 0.07) || !allow('bounce', 0.025)) return;
      const kind = e?.toy?.kind ?? 'ball';
      const hit = play(synth.bounce, { kind, on: e?.on, speed }, { pri: speed > 2.5 ? PRI.fx : PRI.small, pos: posOf(e) });
      if (hit && kind === 'ball') lastFired.set(`jingle:${id}`, now()); // the bounce already rang the bell
    },
    'toy:jingle': (e) => play(synth.jingle, { intensity: clamp01(num(e?.intensity, 0.5)) }, { pri: PRI.small, pos: posOf(e), key: `jingle:${idOf(e?.toy)}`, gap: 0.1 }),
    'toy:squeak': (e) => play(synth.squeak, {}, { pri: PRI.big, pos: posOf(e), key: `squeak:${idOf(e?.toy)}`, gap: 0.25 }),
    'treat:drop': (e) => play(synth.treatDrop, {}, { pri: PRI.fx, pos: e?.pos, floor: 0.3, key: 'treat', gap: 0.06 }),
    'catnip:drop': (e) => play(synth.catnipDrop, {}, { pri: PRI.fx, pos: e?.pos, floor: 0.3, key: 'catnip', gap: 0.15 }),
    call: () => play(synth.call, {}, { pri: PRI.big, key: 'call', gap: 0.5 }),
    'prop:nudge': (e) => play(synth.nudge, {}, { pri: PRI.small, pos: posOf(e), key: `nudge:${idOf(e?.prop)}`, gap: 0.18 }),
    'prop:fall': (e) => play(synth.propFall, {}, { pri: PRI.small, pos: posOf(e), key: `fall:${idOf(e?.prop)}`, gap: 0.3 }),
    'prop:land': (e) => play(synth.propLand, { kind: e?.prop?.kind ?? 'mug', speed: num(e?.speed, 3) }, { pri: PRI.big, pos: posOf(e), floor: 0.3, key: `land:${idOf(e?.prop)}`, gap: 0.3 }),
    'bird:arrive': (e) => play(synth.birdArrive, {}, { pri: PRI.fx, pos: e?.pos, floor: 0.35, level: 0.8, key: 'bird:arrive', gap: 0.5 }),
    'bird:chirp': (e) => play(synth.birdChirp, {}, { pri: PRI.fx, pos: e?.pos, floor: 0.35, level: 0.7, key: 'bird:chirp', gap: 0.25 }),
    'cat:vocal': vocal,
    'cat:jump': (e) => play(synth.jump, {}, { pri: PRI.small, pos: posOf(e), key: `jump:${idOf(e?.cat)}`, gap: 0.12 }),
    'cat:land': (e) => play(synth.land, { impact: clamp01(num(e?.impact, 0.5)) }, { pri: PRI.fx, pos: posOf(e), key: `land:${idOf(e?.cat)}`, gap: 0.1 }),
    'cat:pounce': (e) => play(synth.pounce, {}, { pri: PRI.fx, pos: posOf(e), key: `pounce:${idOf(e?.cat)}`, gap: 0.2 }),
    'cat:catch': (e) => play(synth.catchToy, voiceOf(e?.cat), { pri: PRI.big, pos: posOf(e), floor: 0.25, key: `catch:${idOf(e?.cat)}`, gap: 0.3 }),
    'cat:miss': (e) => play(synth.miss, {}, { pri: PRI.fx, pos: posOf(e), key: `miss:${idOf(e?.cat)}`, gap: 0.2 }),
    'cat:bat': (e) => play(synth.bat, { power: clamp01(num(e?.power, 0.5)) }, { pri: PRI.small, pos: posOf(e), key: `bat:${idOf(e?.cat)}`, gap: 0.07 }),
    'cat:bite': (e) => play(synth.bite, { what: e?.what }, { pri: PRI.small, pos: posOf(e), key: `bite:${idOf(e?.cat)}`, gap: 0.12 }),
    'cat:lap': (e) => play(synth.lap, {}, { pri: PRI.small, pos: posOf(e), key: `lap:${idOf(e?.cat)}`, gap: 0.1 }),
    'cat:scratch': (e) => play(synth.scratch, {}, { pri: PRI.fx, pos: posOf(e), key: `scratch:${idOf(e?.cat)}`, gap: 0.16 }),
    'cat:swat': (e) => play(synth.swat, {}, { pri: PRI.big, pos: posOf(e), floor: 0.5, key: `swat:${idOf(e?.cat)}`, gap: 0.2 }),
    'cat:zoomies': (e) => play(synth.zoomies, {}, { pri: PRI.fx, pos: posOf(e), key: `zoom:${idOf(e?.cat)}`, gap: 1 }),
    'cat:sleep': (e) => play(synth.sleepSigh, {}, { pri: PRI.fx, pos: posOf(e), floor: 0.3, key: `sleep:${idOf(e?.cat)}`, gap: 2 }),
    'cat:friendship': (e) => {
      if (num(e?.level, 0) > num(e?.prevLevel, 0)) play(synth.friendshipUp, {}, { bus: 'ui', pri: PRI.chime, key: 'friendship', gap: 0.5 });
    },
    // deliberately silent: toast, wand:on, wand:off, bird:leave, cat:behaviour, cat:emote, cat:pet (the purr
    // comes from the pose), cat:wake, cat:box, cat:greet, cat:gift (the sim sends the vocal itself)
  };

  const unsubscribe = [];
  if (bus && typeof bus.on === 'function') {
    for (const [type, handler] of Object.entries(HANDLERS)) {
      unsubscribe.push(
        bus.on(type, (payload) => {
          if (disposed) return;
          try {
            handler(payload);
          } catch (err) {
            console.warn(`[audio] handler for "${type}" failed`, err);
          }
        }),
      );
    }
  }

  // ---------------------------------------------------------------------------------------- continuous

  function setMode(m) {
    if (m !== 'day' && m !== 'evening') return;
    if (m === mode) return;
    mode = m;
    if (usable() && ambience) {
      try {
        ambience.setMode(mode, now(), 4);
      } catch {
        /* closed */
      }
    }
  }

  function updatePurrs(dt, cats) {
    const t = now();
    const k = 1 - Math.exp(-clamp(num(dt, 1 / 60), 0.001, 0.25) / 0.3);
    const seen = new Set();
    // only the few strongest purrs get a loop of their own
    const wanted = [];
    for (const c of cats) {
      if (!c || c.id === undefined) continue;
      const target = clamp01(num(c.purr, 0));
      if (target > 0.02 || purrs.has(c.id)) wanted.push({ c, target, weight: target * clamp01(num(c.gain, 1)) });
    }
    wanted.sort((a, b) => b.weight - a.weight);
    for (const { c, target } of wanted) {
      let p = purrs.get(c.id);
      if (!p) {
        if (purrs.size >= MAX_PURRS || target <= 0.02 || paused) continue;
        const purr = synth.createPurr(ctx, graph.purr, t + 0.01, { pitch: num(c.voice?.pitch, 1), rasp: num(c.voice?.rasp, 0.15), pan: clamp(num(c.pan, 0), -1, 1) });
        p = { purr, level: 0, quietFor: 0 };
        purrs.set(c.id, p);
      }
      seen.add(c.id);
      p.level += (target - p.level) * k;
      const dist = lerp(0.2, 1, clamp01(num(c.gain, 1)));
      // a sleeping cat purrs more softly and breathes more slowly
      p.purr.setStrength(p.level * dist * (c.asleep ? 0.7 : 1), t, 0.09);
      p.purr.setPan(num(c.pan, 0), t);
      p.purr.tick(t, t + 1.2, c.asleep ? 1.4 : 1);
      p.quietFor = target <= 0.02 && p.level < 0.01 ? p.quietFor + dt : 0;
      if (p.quietFor > 0.4) {
        p.purr.stop(t, 0.2);
        purrs.delete(c.id);
      }
    }
    // cats that left the frame fade out
    for (const [id, p] of purrs) {
      if (seen.has(id)) continue;
      p.purr.setStrength(0, t, 0.1);
      p.purr.stop(t + 0.4, 0.1);
      purrs.delete(id);
    }
  }

  /**
   * Once per rendered frame.
   * @param {number} dt seconds since the last frame
   * @param {{ cats?: { id: string, purr: number, pan?: number, gain?: number, voice?: { pitch: number, rasp: number }, asleep?: boolean }[], mode?: 'day'|'evening' }} [frame]
   */
  function update(dt, frame) {
    if (disposed) return;
    // the frame's mode wins when it changes; env:mode events are honoured in between
    const fm = frame?.mode;
    if ((fm === 'day' || fm === 'evening') && fm !== frameMode) {
      frameMode = fm;
      setMode(fm);
    }
    if (!usable()) return;
    try {
      updatePurrs(dt, Array.isArray(frame?.cats) ? frame.cats : []);
      const t = now();
      if (t >= nextTick) {
        nextTick = t + 0.25;
        // dead man's switch: if the game stops calling update() (tab in the background, a crash, a pause
        // nobody announced) the purrs fade out by themselves a second later instead of droning on forever
        const pg = graph.purr.gain;
        pg.cancelScheduledValues(t);
        pg.setTargetAtTime(MIX.purr, t, 0.05);
        pg.setTargetAtTime(0, t + 1.0, 0.25);
        if (ambience) {
          if (ambience.mode !== mode) ambience.setMode(mode, t, 4);
          ambience.tick(t, t + 1.5);
        }
        if (music && settings.music) music.tick(t, t + 1.5);
        // forget rate-limit keys that can no longer matter
        if (lastFired.size > 400) for (const [key, last] of lastFired) if (t - last > 5) lastFired.delete(key);
      }
    } catch (err) {
      console.warn('[audio] update failed', err);
    }
  }

  // ---------------------------------------------------------------------------------------- public

  const api = {
    unlock,
    update,
    suspend,
    resume,
    /** HUD feedback: 'click' | 'select' | 'open' | 'close' | 'error'. */
    ui(name) {
      if (disposed) return;
      const known = ['click', 'select', 'open', 'close', 'error'].includes(name) ? name : 'click';
      play(synth.uiSound, { name: known }, { bus: 'ui', pri: PRI.ui, key: `ui:${known}`, gap: 0.035 });
    },
    setMuted(on) {
      settings.muted = !!on;
      applyMaster(0.03);
    },
    setVolume(v) {
      settings.volume = clamp01(num(Number(v), settings.volume));
      applyMaster(0.04);
    },
    setMusic(on) {
      settings.music = !!on;
      if (!ctx || !graph || disposed) return;
      try {
        fade(graph.music.gain, settings.music ? MIX.music : 0, settings.music ? 0.4 : 0.15);
        music?.setEnabled(settings.music, now());
      } catch {
        /* closed */
      }
    },
    get muted() {
      return settings.muted;
    },
    get volume() {
      return settings.volume;
    },
    get music() {
      return settings.music;
    },
    /** 'day' | 'evening': what the ambience is playing (or will play once unlocked). */
    get mode() {
      return mode;
    },
    /** True once unlock() has succeeded and the context is running. */
    get unlocked() {
      return usable();
    },
    /** The AudioContext, or null before unlock(). For debugging and tests. */
    get context() {
      return ctx;
    },
    /** Live counts, for tests and a debug overlay. */
    stats() {
      return { state: ctx ? ctx.state : 'none', voices: voiceCount, purrs: purrs.size, patches: synth.stats.livePatches, nodes: synth.stats.liveNodes };
    },
    /** Audition any sound from the catalogue (synth.SOUNDS) through the engine's mix. */
    preview(name, params = {}) {
      const entry = synth.SOUNDS[name];
      if (!entry || disposed) return;
      const busName = { voice: 'voices', ui: 'ui' }[entry.group] ?? 'fx';
      play(entry.fn, { ...entry.params, ...params }, { bus: busName, pri: PRI.voice });
    },
    dispose() {
      if (disposed) return;
      for (const off of unsubscribe) off();
      unsubscribe.length = 0;
      teardown();
      disposed = true;
      const c = ctx;
      if (c && live) {
        try {
          if (c.state !== 'closed') c.close().catch(() => {});
        } catch {
          /* already closed */
        }
      }
    },
  };
  return api;
}
