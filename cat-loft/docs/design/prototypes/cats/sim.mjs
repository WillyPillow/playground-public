// Headless tuning sim for "Cat Loft" autonomy numbers (reviewer scratch, not game code).
// Goal: check that the proposed need rates + utility scores give a room that is
// never dead (all asleep) and never chaotic (too many loud events / twitchy switching).
//
// usage: node sim.mjs [minutes=40] [seed=1] [trio=cuddlebug,gremlin,wallflower]

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x, a, b) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

export const ARCH = {
  //            playful energetic bold cuddly mischief vocal foodie patient
  cuddlebug:  { playful: 0.50, energetic: 0.45, bold: 0.85, cuddly: 0.95, mischief: 0.25, vocal: 0.60, foodie: 0.90, patient: 0.85 },
  hunter:     { playful: 0.95, energetic: 0.95, bold: 0.70, cuddly: 0.40, mischief: 0.50, vocal: 0.45, foodie: 0.50, patient: 0.40 },
  loaf:       { playful: 0.35, energetic: 0.15, bold: 0.60, cuddly: 0.65, mischief: 0.10, vocal: 0.20, foodie: 0.75, patient: 0.95 },
  wallflower: { playful: 0.60, energetic: 0.55, bold: 0.10, cuddly: 0.70, mischief: 0.15, vocal: 0.15, foodie: 0.45, patient: 0.55 },
  gremlin:    { playful: 0.85, energetic: 0.80, bold: 0.90, cuddly: 0.45, mischief: 0.95, vocal: 0.55, foodie: 0.70, patient: 0.35 },
  diva:       { playful: 0.45, energetic: 0.50, bold: 0.65, cuddly: 0.35, mischief: 0.40, vocal: 0.90, foodie: 0.60, patient: 0.15 },
};

// ---- tunables (seconds for a need to travel 0 -> 1 at multiplier 1) ----
const FLAGS = { floor: process.env.NO_FLOOR ? false : true, gap: process.env.NO_GAP ? false : true, loud: process.env.NO_LOUD ? false : true };
export const P = {
  energyDrain: 300,   // awake, activity 1.0, energetic 0.5
  napRestore: 140,    // asleep
  hungerRise: 540,
  playRise: 210,
  groomRise: 260,
  thirstRise: 700,
  socialRise: 300,
  quietGapMax: 25,
  evalNoise: 0.12,
  softmaxT: 0.07,
  soloFloor: 0.30,
  loudCooldown: 12,
  commitBonus: 0.0,
};

// behaviour table: dur [min,max] seconds, activity = energy drain multiplier
const B = {
  sleep:     { dur: [999, 999], act: 0, quiet: true },
  wake:      { dur: [3.0, 4.5], act: 0.5, chain: true },          // yawn + stretch
  loaf:      { dur: [18, 40], act: 0.4, quiet: true },
  watch:     { dur: [9, 22], act: 0.6, quiet: true },             // window / sit and look
  groom:     { dur: [8, 20], act: 0.6 },
  eat:       { dur: [15, 22], act: 0.7 },
  drink:     { dur: [6, 10], act: 0.7 },
  wander:    { dur: [5, 12], act: 1.0 },
  explore:   { dur: [6, 12], act: 1.0, cd: 20 },                  // sniff object / box / shelf
  perch:     { dur: [14, 35], act: 0.6, cd: 30 },                 // jump up, sit high
  scratch:   { dur: [4, 7], act: 1.4, cd: 60 },
  soloplay:  { dur: [10, 24], act: 2.2 },                         // bat found object, toy, tail
  mischief:  { dur: [6, 10], act: 1.5, cd: 45, loud: true },      // knock thing off table
  zoomies:   { dur: [8, 15], act: 4.0, cd: 120, loud: true },
  social:    { dur: [6, 14], act: 1.2, cd: 25 },                  // nose touch, allogroom, sit together
  chase:     { dur: [6, 12], act: 3.5, cd: 60, loud: true },      // play chase / wrestle with another cat
};

class Cat {
  constructor(name, arch, rng, phase) {
    this.name = name; this.arch = arch; this.t = ARCH[arch]; this.rng = rng;
    this.lazy = 1 - this.t.energetic;
    this.curious = 0.5 * this.t.bold + 0.5 * this.t.playful;
    this.n = { energy: 0.45 + 0.5 * phase, hunger: 0.15 + 0.4 * rng(), play: 0.2 + 0.4 * rng(), groom: 0.3 * rng(), thirst: 0.4 * rng(), social: 0.3 * rng() };
    this.cur = 'loaf'; this.tLeft = 2 + 6 * rng(); this.cd = {}; this.lastDone = {}; this.justWoke = 0; this.wakeAt = 0.9;
    this.time = {}; this.starts = {}; this.switches = 0; this.napLens = []; this.napStart = 0; this.awakeStart = 0; this.awakeLens = [];
  }
  get asleep() { return this.cur === 'sleep'; }
}

function scoreAll(cat, world) {
  const n = cat.n, t = cat.t;
  const S = 1 - n.energy;
  const others = world.cats.filter((c) => c !== cat);
  const asleepOthers = others.filter((c) => c.asleep).length;
  const awakeOthers = others.filter((c) => !c.asleep && !B[c.cur].loud && c.cur !== 'eat');
  const s = {};
  // --- maintenance ---
  let sleep = 1.5 * smooth(S, 0.5, 0.85) * (0.6 + 0.8 * cat.lazy);
  if (FLAGS.floor && asleepOthers === others.length - 1 && others.length > 1) sleep *= 0.8;
  if (FLAGS.floor && asleepOthers === others.length && n.energy > 0.08 && !world.playerIdleLong) sleep *= 0.25; // director: awake floor
  s.sleep = sleep;
  s.loaf = 0.12 + 0.65 * smooth(S, 0.3, 0.7) + 0.15 * cat.lazy;
  s.watch = 0.24 + (world.bird ? 0.7 * (0.4 + t.playful) : 0);
  s.groom = 0.10 + 1.0 * Math.pow(n.groom, 1.5);
  s.eat = 1.6 * smooth(n.hunger, 0.45, 0.8);
  s.drink = 1.2 * smooth(n.thirst, 0.5, 0.85);
  // --- exploration (itch: rises with time since last done) ---
  const itch = (id, period) => Math.min(1, (world.now - (cat.lastDone[id] ?? -period * cat.rng())) / period);
  s.wander = 0.34 * (0.4 + n.energy) * (0.6 + 0.6 * cat.curious);
  s.explore = 0.36 * (0.4 + n.energy) * (0.4 + 0.9 * cat.curious) * itch('explore', 60);
  s.perch = 0.40 * (0.5 + 0.5 * n.energy) * (0.5 + 0.5 * t.bold) * itch('perch', 90);
  s.scratch = 0.12 + (cat.justWoke > 0 ? 0.8 : 0.25 * itch('scratch', 150));
  // --- play (solo play cannot push the play need below P.soloFloor: the player is needed) ---
  s.soloplay = 1.1 * smooth(n.play, 0.35, 0.7) * (0.4 + n.energy) * (0.15 + 1.1 * t.playful) * (0.5 + 0.5 * itch('soloplay', 40));
  s.mischief = 1.5 * smooth(n.play, 0.4, 0.75) * (0.05 + 1.2 * t.mischief) * (0.3 + n.energy) * itch('mischief', 80);
  s.zoomies = 1.7 * (0.4 + 0.6 * smooth(n.play, 0.3, 0.7)) * smooth(n.energy, 0.5, 0.85) * (0.1 + 1.1 * t.playful) * Math.pow(Math.min(1, (world.now - world.lastZoomies) / 360), 3);
  // --- cat-cat ---
  const partner = awakeOthers.length > 0;
  s.social = partner ? 0.75 * smooth(n.social, 0.3, 0.8) * (0.3 + 0.7 * t.bold) : 0;
  s.chase = partner ? 3.0 * smooth(n.play, 0.4, 0.75) * smooth(n.energy, 0.35, 0.75) * (0.1 + 1.0 * t.playful) * (0.4 + 0.6 * t.bold) * itch('chase', 90) : 0;
  if (FLAGS.gap && world.now - world.lastBeat > P.quietGapMax) { s.loaf *= 0.3; s.watch *= 0.5; s.sleep *= 0.6; }
  // cooldowns + loud budget
  for (const id of Object.keys(s)) {
    if ((cat.cd[id] || 0) > world.now) s[id] = 0;
    if (FLAGS.loud && B[id].loud && world.loudUntil > world.now) s[id] = 0;
    if (id === cat.last && !['sleep'].includes(id)) s[id] *= 0.35; // no immediate repeats
    if (s[id] > 0) s[id] += P.evalNoise * cat.rng();
  }
  return s;
}

function pick(cat, world) {
  const s = scoreAll(cat, world);
  const top = Object.entries(s).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 3);
  // softmax over top 3
  const mx = top[0][1];
  const w = top.map(([, v]) => Math.exp((v - mx) / P.softmaxT));
  let r = cat.rng() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < top.length; i++) { r -= w[i]; if (r <= 0) return top[i][0]; }
  return top[0][0];
}

function start(cat, id, world) {
  const b = B[id];
  if (cat.cur !== id) cat.switches++;
  if (id === 'sleep') { cat.napStart = world.now; cat.awakeLens.push(world.now - cat.awakeStart); cat.wakeAt = 0.78 + 0.17 * cat.rng(); }
  cat.last = cat.cur; cat.cur = id;
  cat.tLeft = b.dur[0] + (b.dur[1] - b.dur[0]) * cat.rng();
  cat.starts[id] = (cat.starts[id] || 0) + 1;
  cat.lastDone[id] = world.now + cat.tLeft;
  if (b.cd) cat.cd[id] = world.now + cat.tLeft + b.cd;
  if (id === 'zoomies') world.lastZoomies = world.now + cat.tLeft;
  if (b.loud) { world.loudUntil = world.now + cat.tLeft + P.loudCooldown; world.loudEvents++; world.loudLog.push(world.now); }
  if (!b.quiet && !b.chain) { world.beats.push(world.now); world.lastBeat = world.now; }
  if (id === 'chase' || id === 'social') {
    // pull a partner in
    const cands = world.cats.filter((c) => c !== cat && !c.asleep && !B[c.cur].loud && c.cur !== 'eat');
    if (cands.length) { const p = cands[Math.floor(cat.rng() * cands.length)]; p.last = p.cur; p.cur = id; p.tLeft = cat.tLeft; p.switches++; p.starts[id] = (p.starts[id] || 0) + 1; p.n.social *= 0.4; }
    cat.n.social *= 0.4;
  }
}

function step(world, dt) {
  world.now += dt;
  // bird schedule
  if (world.now >= world.nextBird) { world.bird = true; world.birdEnd = world.now + 12 + 8 * world.rng(); world.nextBird = world.birdEnd + 70 + 60 * world.rng(); world.beats.push(world.now); world.lastBeat = world.now; }
  if (world.bird && world.now >= world.birdEnd) world.bird = false;
  for (const cat of world.cats) {
    const n = cat.n, t = cat.t, b = B[cat.cur];
    cat.time[cat.cur] = (cat.time[cat.cur] || 0) + dt;
    // needs
    if (cat.asleep) n.energy = clamp01(n.energy + dt / (P.napRestore * (0.7 + 0.6 * cat.lazy)));
    else n.energy = clamp01(n.energy - (dt / P.energyDrain) * b.act * (1.6 - 1.2 * t.energetic));
    n.hunger = clamp01(n.hunger + (dt / P.hungerRise) * (cat.asleep ? 0.5 : 1) * (0.8 + 0.4 * t.foodie));
    const playing = ['soloplay', 'mischief', 'zoomies', 'chase'].includes(cat.cur);
    if (!playing) n.play = clamp01(n.play + (dt / P.playRise) * (0.25 + t.playful) * (cat.asleep ? 0.3 : 1));
    n.groom = clamp01(n.groom + dt / P.groomRise * (cat.asleep ? 0.3 : 1));
    n.thirst = clamp01(n.thirst + dt / P.thirstRise);
    n.social = clamp01(n.social + (dt / P.socialRise) * (cat.asleep ? 0.3 : 1));
    // behaviour effects
    if (cat.cur === 'eat') n.hunger = clamp01(n.hunger - dt * 0.75 / 18);
    if (cat.cur === 'drink') n.thirst = clamp01(n.thirst - dt / 7);
    if (cat.cur === 'groom') n.groom = clamp01(n.groom - dt / 14);
    if (cat.cur === 'soloplay') n.play = Math.max(Math.min(n.play, P.soloFloor), n.play - dt / 45);
    if (cat.cur === 'mischief') n.play = Math.max(Math.min(n.play, P.soloFloor), n.play - dt / 30);
    if (cat.cur === 'zoomies') n.play = Math.max(Math.min(n.play, 0.15), n.play - dt / 18);
    if (cat.cur === 'chase') n.play = Math.max(Math.min(n.play, 0.2), n.play - dt / 22);
    if (cat.justWoke > 0) cat.justWoke -= dt;
    // transitions
    cat.tLeft -= dt;
    let done = cat.tLeft <= 0;
    if (cat.asleep) done = n.energy >= cat.wakeAt || (n.hunger > 0.9 && n.energy > 0.5);
    // urgent interruption of quiet behaviours
    if (!done && b.quiet && !cat.asleep && n.energy < 0.12) done = true;
    if (done) {
      if (cat.asleep) { cat.napLens.push(world.now - cat.napStart); cat.awakeStart = world.now; cat.justWoke = 12; start(cat, 'wake', world); continue; }
      if (cat.cur === 'eat') n.groom = clamp01(n.groom + 0.3);
      if (playing) n.groom = clamp01(n.groom + 0.1);
      start(cat, pick(cat, world), world);
    }
  }
  // director: relief wake - if everyone is asleep, wake the best-rested sleeper early (yawn + stretch looks natural)
  if (FLAGS.floor && world.cats.every((c) => c.asleep) && !world.playerIdleLong) {
    const best = world.cats.slice().sort((x, y) => y.n.energy - x.n.energy)[0];
    if (best.n.energy >= 0.45) { best.napLens.push(world.now - best.napStart); best.awakeStart = world.now; best.justWoke = 12; start(best, 'wake', world); world.reliefWakes++; }
  }
  // director: quiet-gap injection - cut a quiet awake behaviour short so the cat re-picks with quiet options down-weighted
  if (FLAGS.gap && world.now - world.lastBeat > P.quietGapMax) {
    const c = world.cats.find((c) => !c.asleep && B[c.cur].quiet && c.tLeft > 1.5);
    if (c) { c.tLeft = 1.5; world.cuts++; }
  }
  const asleep = world.cats.filter((c) => c.asleep).length;
  world.asleepHist[asleep] += dt;
  if (asleep === world.cats.length) { world.allAsleepRun += dt; world.allAsleepMax = Math.max(world.allAsleepMax, world.allAsleepRun); } else world.allAsleepRun = 0;
  const loudNow = world.cats.filter((c) => B[c.cur].loud).length;
  if (loudNow > 0) world.loudTime += dt;
  const loudStarters = new Set(world.cats.filter((c) => B[c.cur].loud).map((c) => c.cur)).size; if (loudStarters > 1) world.loudOverlap = (world.loudOverlap || 0) + dt;
}

export function run(minutes, seed, trio, quiet = false) {
  const rng = mulberry32(seed);
  const world = { now: 0, rng, cats: [], bird: false, nextBird: 30 + 40 * rng(), birdEnd: 0, loudUntil: 0, loudEvents: 0, loudLog: [], beats: [], asleepHist: [0, 0, 0, 0, 0, 0, 0], allAsleepRun: 0, allAsleepMax: 0, loudTime: 0, playerIdleLong: false, lastBeat: 0, reliefWakes: 0, cuts: 0, lastZoomies: -200 };
  trio.forEach((a, i) => world.cats.push(new Cat(a, a, mulberry32(seed * 977 + i * 131 + 7), i / trio.length)));
  const dt = 0.25, T = minutes * 60;
  while (world.now < T) step(world, dt);
  // stats
  const out = { trio, minutes, cats: {}, room: {} };
  for (const c of world.cats) {
    const tot = Object.values(c.time).reduce((a, b) => a + b, 0);
    const pct = {}; for (const [k, v] of Object.entries(c.time)) pct[k] = +(100 * v / tot).toFixed(1);
    const avg = (a) => a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(0) : 0;
    out.cats[c.name] = { pct, switchesPerMin: +(c.switches / minutes).toFixed(2), napAvg: avg(c.napLens), naps: c.napLens.length, awakeAvg: avg(c.awakeLens.slice(1)), starts: c.starts };
  }
  const gaps = []; for (let i = 1; i < world.beats.length; i++) gaps.push(world.beats[i] - world.beats[i - 1]);
  gaps.sort((a, b) => a - b);
  const lgaps = []; for (let i = 1; i < world.loudLog.length; i++) lgaps.push(world.loudLog[i] - world.loudLog[i - 1]);
  lgaps.sort((a, b) => a - b);
  out.room = {
    asleepPct: world.asleepHist.slice(0, trio.length + 1).map((v) => +(100 * v / T).toFixed(1)),
    allAsleepMaxS: +world.allAsleepMax.toFixed(1),
    loudPerMin: +(world.loudEvents / minutes).toFixed(2),
    loudTimePct: +(100 * world.loudTime / T).toFixed(1),
    loudOverlapPct: +(100 * (world.loudOverlap || 0) / T).toFixed(2),
    loudGapMedianS: lgaps.length ? +lgaps[Math.floor(lgaps.length / 2)].toFixed(0) : null,
    loudGapMinS: lgaps.length ? +lgaps[0].toFixed(0) : null,
    beatsPerMin: +(world.beats.length / minutes).toFixed(2),
    beatGapMedianS: +gaps[Math.floor(gaps.length / 2)].toFixed(1),
    beatGapP95S: +gaps[Math.floor(gaps.length * 0.95)].toFixed(1),
    beatGapMaxS: +gaps[gaps.length - 1].toFixed(1),
    reliefWakesPer10: +(world.reliefWakes / minutes * 10).toFixed(2),
    cutsPer10: +(world.cuts / minutes * 10).toFixed(2),
  };
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const minutes = +(process.argv[2] || 40), seed = +(process.argv[3] || 1);
  const trio = (process.argv[4] || 'cuddlebug,gremlin,wallflower').split(',');
  const r = run(minutes, seed, trio);
  console.log(JSON.stringify(r, null, 1));
}
