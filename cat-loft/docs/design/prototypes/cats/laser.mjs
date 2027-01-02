// Scenario B (v2): a player runs prey toys continuously. Sanity-check the hunt-loop numbers:
// pounce cadence, when the frustration protest fires, when cats get bored of a toy / tire.
// Model: appeal = prey * novelty[toy] * drive * personality * energyGate
//        drive  = 0.45 + 0.55 * playNeed   (play need motivates, it does NOT gate)
//        limiters are per-toy novelty (habituation) and energy.
// usage: node laser.mjs [seconds=420] [payoutEvery=0] [trio] [switchEvery=0]
import { ARCH } from './sim.mjs';

function mulberry32(a) { return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x, a, b) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

export const H = {
  energyDrain: 300,
  act: { idle: 0.5, fixate: 0.5, stalk: 0.8, wiggle: 0.8, chase: 2.5, recover: 0.7, lazy: 0.5, protest: 0.5 },
  pounceEnergy: 0.008,
  playPerPounce: 0.03, playPerKill: 0.20,
  frustPerMiss: 0.14, frustDecay: 0.006, protestDur: 12, protestCooldown: 180,
  noveltyUse: 0.004, noveltyFloor: 0.35, noveltyRecover: 0.003, switchBump: 0.15,
  roomPounceGap: 1.8, // s after any pounce lands before another cat may start a wiggle
  boredAppeal: 0.13, boredTime: 6,
};

function sim(seconds, payoutEvery, trio, seed, startState, switchEvery) {
  const rng = mulberry32(seed);
  const U = (a, b) => a + (b - a) * rng();
  const cats = trio.map((a, i) => {
    const t = ARCH[a];
    return { name: a, t, energy: startState[i][0], play: startState[i][1], frust: 0, nov: [1, 1, 1], interest: 0, phase: 'idle', tLeft: 0, pounces: 0,
      lockout: 0, log: [], protests: 0, lastProtest: -999, firstPounce: null, lazyBats: 0, lowT: 0, engagedT: 0, win: {},
      commit: 0.2 + 0.55 * (1 - t.playful),
    };
  });
  let token = null, now = 0, toy = 0, lastSwitch = 0; const dt = 0.05; let lastPayout = 0; const roomPounces = []; let roomGapUntil = 0;
  while (now < seconds) {
    now += dt;
    if (switchEvery > 0 && now - lastSwitch >= switchEvery) { lastSwitch = now; toy = (toy + 1) % 3; for (const c of cats) { c.nov[toy] = Math.min(1.15, c.nov[toy] + H.switchBump); if (c.phase === 'idle') c.interest = Math.max(c.interest, 0); c.lowT = 0; c.log.push(`toy${toy}@${now.toFixed(0)}`); } }
    const prey = 0.7 + 0.3 * Math.sin(now * 0.37) * Math.sin(now * 0.11 + 1);
    for (const c of cats) {
      const t = c.t;
      const stamina = 1.6 - 1.2 * t.energetic;
      c.energy = clamp01(c.energy - (dt / H.energyDrain) * H.act[c.phase] * stamina);
      c.frust = Math.max(0, c.frust - H.frustDecay * dt);
      if (c.lockout > 0) c.lockout -= dt;
      for (let k = 0; k < 3; k++) if (k !== toy || c.phase === 'idle') c.nov[k] = Math.min(Math.max(c.nov[k], 1), c.nov[k] + H.noveltyRecover * dt);
      const drive = 0.45 + 0.55 * c.play;
      const appeal = prey * c.nov[toy] * drive * (0.3 + 0.9 * t.playful) * smooth(c.energy, 0.08, 0.3);
      const w = Math.floor(now / 30); c.win[w] ??= 0;
      if (c.phase === 'idle') {
        c.interest = Math.max(-0.5, Math.min(1, c.interest + (appeal - H.boredAppeal) * dt * 1.2));
        if (c.interest >= c.commit && c.energy > 0.1) { c.phase = 'fixate'; c.tLeft = U(0.5, 1.5) + 0.8 * (1 - t.energetic); c.lowT = 0; }
        continue;
      }
      c.win[w] += dt; c.engagedT += dt;
      c.nov[toy] = Math.max(H.noveltyFloor, c.nov[toy] - H.noveltyUse * dt);
      c.lowT = appeal < H.boredAppeal ? c.lowT + dt : 0;
      c.tLeft -= dt;
      if (c.phase === 'protest') { if (c.tLeft <= 0) { c.phase = 'idle'; c.interest = 0; c.frust = 0.5; } continue; }
      if (c.phase === 'lazy') {
        if (c.tLeft <= 0) { c.lazyBats++; c.play = clamp01(c.play - 0.015); c.tLeft = U(3, 5); }
        if (c.energy < 0.10) { c.phase = 'idle'; c.interest = -0.5; c.log.push(`asleep@${now.toFixed(0)}`); }
        else if (c.lowT > H.boredTime) { c.phase = 'idle'; c.interest = -0.3; c.log.push(`bored@${now.toFixed(0)}`); }
        continue;
      }
      if (c.tLeft > 0) continue;
      if (c.phase === 'fixate') { c.phase = rng() < 0.3 ? 'chase' : 'stalk'; c.tLeft = c.phase === 'chase' ? U(1, 3) : U(1.5, 4.0); }
      else if (c.phase === 'stalk' || c.phase === 'chase') {
        if (token === null && c.lockout <= 0 && now >= roomGapUntil) { token = c; c.phase = 'wiggle'; c.tLeft = U(0.5, 1.3) + 0.5 * (1 - t.energetic); }
        else { c.phase = 'stalk'; c.tLeft = U(0.4, 1.0); }
      }
      else if (c.phase === 'wiggle') {
        c.pounces++; roomPounces.push(now); c.firstPounce ??= +now.toFixed(1);
        c.energy = clamp01(c.energy - H.pounceEnergy * stamina);
        const paid = payoutEvery > 0 && now - lastPayout >= payoutEvery;
        if (paid) { lastPayout = now; c.play = clamp01(c.play - H.playPerKill); c.frust = 0; }
        else { c.play = clamp01(c.play - H.playPerPounce); if (toy === 0) c.frust += H.frustPerMiss; else if (rng() < 0.35) { c.play = clamp01(c.play - 0.05); c.frust = Math.max(0, c.frust - 0.3); } }
        token = null; roomGapUntil = now + 0.35 + H.roomPounceGap; c.lockout = 2.5; c.phase = 'recover'; c.tLeft = U(0.6, 1.4);
      }
      else if (c.phase === 'recover') {
        if (c.frust >= 1.0 && now - c.lastProtest > H.protestCooldown) { c.phase = 'protest'; c.tLeft = H.protestDur; c.protests++; c.lastProtest = now; c.log.push(`protest@${now.toFixed(0)}`); }
        else if (c.lowT > H.boredTime) { c.phase = 'idle'; c.interest = -0.3; c.log.push(`bored@${now.toFixed(0)}`); }
        else if (c.energy < 0.25) { c.phase = 'lazy'; c.tLeft = U(3, 5); c.log.push(`flop@${now.toFixed(0)}`); }
        else { c.frust = Math.min(c.frust, 0.98); c.phase = 'fixate'; c.tLeft = U(0.4, 1.0); }
      }
    }
  }
  return { cats, roomPounces };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const seconds = +(process.argv[2] || 420), payout = +(process.argv[3] || 0);
  const trio = (process.argv[4] || 'cuddlebug,gremlin,wallflower').split(',');
  const switchEvery = +(process.argv[5] || 0);
  const start = [[0.8, 0.6], [0.9, 0.8], [0.75, 0.6]];
  const agg = {}; const N = 12; const room = { first: [], per60: [], gaps: [] };
  for (let seed = 1; seed <= N; seed++) {
    const r = sim(seconds, payout, trio, seed, start, switchEvery);
    if (seed === 1) for (const c of r.cats) console.log(`seed1 ${c.name.padEnd(10)} pounces ${String(c.pounces).padStart(3)} | E ${c.energy.toFixed(2)} play ${c.play.toFixed(2)} | ${c.log.join(' ')}`);
    for (const c of r.cats) {
      const a = (agg[c.name] ??= { first: [], pounces: [], firstProtest: [], flop: [], bored: [], asleep: [], win: [], engaged: [] });
      a.first.push(c.firstPounce ?? NaN); a.pounces.push(c.pounces); a.engaged.push(c.engagedT);
      for (const key of ['protest', 'flop', 'bored', 'asleep']) { const f = c.log.find((l) => l.startsWith(key)); if (f) a[key === 'protest' ? 'firstProtest' : key].push(+f.match(/@(\d+)/)[1]); }
      Object.entries(c.win).forEach(([w, v]) => { a.win[w] = (a.win[w] || 0) + v / 30 / N; });
    }
    room.first.push(r.roomPounces[0]); room.per60.push(r.roomPounces.filter((t) => t <= 60).length);
    for (let i = 1; i < r.roomPounces.length; i++) if (r.roomPounces[i] <= 90) room.gaps.push(r.roomPounces[i] - r.roomPounces[i - 1]);
  }
  const avg = (a) => (a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : '-');
  console.log(`\n=== ${trio.join(', ')}: ${seconds}s, payout every ${payout || 'never'} s, toy switch every ${switchEvery || 'never'} s, ${N} seeds ===`);
  for (const [n, a] of Object.entries(agg)) {
    console.log(`${n.padEnd(11)} first pounce ${avg(a.first.filter((x) => !isNaN(x)))}s | pounces ${avg(a.pounces)} | first protest ${avg(a.firstProtest)}s (n=${a.firstProtest.length}) | flop ${avg(a.flop)}s (n=${a.flop.length}) | bored ${avg(a.bored)}s (n=${a.bored.length}) | asleep ${avg(a.asleep)}s (n=${a.asleep.length})`);
    console.log('            engaged fraction per 30s: ' + a.win.map((v) => v.toFixed(2)).join(' '));
  }
  room.gaps.sort((a, b) => a - b);
  console.log(`room: first pounce ${avg(room.first)}s | pounces in first 60s ${avg(room.per60)} | pounce gap median ${room.gaps[Math.floor(room.gaps.length / 2)].toFixed(1)}s`);
}
