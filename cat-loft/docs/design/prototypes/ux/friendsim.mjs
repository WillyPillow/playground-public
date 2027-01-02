// Friendship pacing simulation. Goal: per-cat levels land at roughly
//   L1 <= 1 min, L2 ~5 min, L3 ~15 min, L4 ~35 min, L5 ~75 min of ACTIVE play (attention shared by 3 cats),
// with "give the cat what it wants" paying ~3-4x more than spamming one interaction.

let seed = 4242;
const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const clamp01 = x => Math.max(0, Math.min(1, x));

const THRESH = (process.argv[2] || '15,60,150,280,500').split(',').map(Number);   // cumulative FP for L1..L5
const FP = {
  stroke: 0.25, strokeFav: 0.5, bliss: 8, blissFav: 12,
  chaseTick: 1, pounce: 3, laserCatch: 5,
  bat: 1.5, jumpCatch: 5,
  throwChase: 2, throwReach: 3, carry: 2, fetch: 8,
  treat: 4, handFed: 7, catnip: 5, call: 1, slowBlink: 6,
  firstMeeting: 10, dailyHello: 15,
};
const NEED = {                      // per minute recovery, per event drain
  affection: { rec: 0.10, bliss: 0.30, stroke: 0.01 },
  play: { rec: 0.12, pounce: 0.10, chase: 0.03, bat: 0.03 },
  hunger: { rec: 0.035, treat: 0.22 },
};
const want = n => 0.10 + 0.90 * clamp01(n);          // reward multiplier from the matching need

const PERS = {
  cuddly: { pet: 1.25, toy: 1.0, food: 1.0, affRec: 1.4, playRec: 1.0 },
  playful: { pet: 1.0, toy: 1.25, food: 1.0, affRec: 1.0, playRec: 1.5 },
  shy: { pet: 0.8, toy: 0.8, food: 1.2, affRec: 0.8, playRec: 0.9 },   // warms up through food first
};

function makeCat(name, p) { return { name, p: PERS[p], fp: 0, level: 0, need: { affection: 0.8, play: 0.8, hunger: 0.6 }, met: false, hello: false, levelAt: [], bySrc: {} }; }
function levelOf(fp) { let l = 0; for (const t of THRESH) if (fp >= t) l++; return l; }
function give(cat, cat_key, base, t, src) {
  const loyal = (cat.p === PERS.shy && cat.level >= 2) ? 1.3 / 0.8 : 1;
  const mult = loyal * (cat_key === 'pet' ? want(cat.need.affection) * cat.p.pet : cat_key === 'toy' ? want(cat.need.play) * cat.p.toy : want(cat.need.hunger) * cat.p.food);
  let g = base * mult;
  if (!cat.met && base >= 3) { cat.met = true; g += FP.firstMeeting; }
  if (cat.helloDue) { cat.helloDue = false; g += FP.dailyHello; }
  cat.fp += g; cat.bySrc[src] = (cat.bySrc[src] || 0) + g;
  const l = levelOf(cat.fp); while (cat.level < l) { cat.level++; cat.levelAt[cat.level] = t; }
}
function tickNeeds(cats, dtSec) {
  for (const c of cats) {
    c.need.affection = clamp01(c.need.affection + NEED.affection.rec * c.p.affRec * dtSec / 60);
    c.need.play = clamp01(c.need.play + NEED.play.rec * c.p.playRec * dtSec / 60);
    c.need.hunger = clamp01(c.need.hunger + NEED.hunger.rec * dtSec / 60);
  }
}

// one interaction bout; returns seconds consumed
function bout(kind, cat, others, t) {
  if (kind === 'pet') {
    cat.blissTimes = (cat.blissTimes || []).filter(x => t - x < 60);
    if (cat.blissTimes.length >= 3) { return 25; }                     // overstimulated: walked off, nothing gained
    const fav = rnd() < 0.5;
    for (let i = 0; i < 12; i++) { give(cat, 'pet', fav ? FP.strokeFav : FP.stroke, t, 'pet'); cat.need.affection = clamp01(cat.need.affection - NEED.affection.stroke); }
    for (let i = 0; i < 2; i++) { give(cat, 'pet', fav ? FP.blissFav : FP.bliss, t, 'pet'); cat.need.affection = clamp01(cat.need.affection - NEED.affection.bliss); cat.blissTimes.push(t); }
    return 12;
  }
  if (kind === 'laser') {
    const group = [cat, ...(rnd() < 0.5 && others.length ? [others[Math.floor(rnd() * others.length)]] : [])];
    group.forEach((c, gi) => {
      const share = gi === 0 ? 1 : 0.5;
      for (let i = 0; i < 6; i++) { give(c, 'toy', FP.chaseTick * share, t, 'laser'); c.need.play = clamp01(c.need.play - NEED.play.chase); }
      for (let i = 0; i < 2; i++) { give(c, 'toy', FP.pounce * share, t, 'laser'); c.need.play = clamp01(c.need.play - NEED.play.pounce); }
      give(c, 'toy', FP.laserCatch * share, t, 'laser');
    });
    return 20;
  }
  if (kind === 'wand') {
    for (let i = 0; i < 6; i++) { give(cat, 'toy', FP.bat, t, 'wand'); cat.need.play = clamp01(cat.need.play - NEED.play.bat); }
    give(cat, 'toy', FP.jumpCatch, t, 'wand'); cat.need.play = clamp01(cat.need.play - NEED.play.pounce);
    return 15;
  }
  if (kind === 'throw') {
    give(cat, 'toy', FP.throwChase, t, 'throw'); give(cat, 'toy', FP.throwReach, t, 'throw'); cat.need.play = clamp01(cat.need.play - NEED.play.pounce);
    if (rnd() < 0.6) give(cat, 'toy', FP.carry, t, 'throw');
    if (cat.level >= 2 && rnd() < 0.4) give(cat, 'toy', FP.fetch, t, 'throw');
    return 10;
  }
  if (kind === 'treat') { if (cat.need.hunger < 0.15) return 4;   // sniffs, not hungry
    give(cat, 'food', cat.level >= 2 ? FP.handFed : FP.treat, t, 'treat'); cat.need.hunger = clamp01(cat.need.hunger - NEED.hunger.treat); return 6; }
  return 5;
}

function simulate(style, minutes, quiet = false) {
  seed = 4242;
  const cats = [makeCat('Miso', 'cuddly'), makeCat('Pixel', 'playful'), makeCat('Bean', 'shy')];
  let t = 0; const end = minutes * 60; const toys = ['laser', 'wand', 'throw'];
  while (t < end) {
    let dur = 5;
    if (style === 'attentive' || style === 'casual') {
      if (style === 'casual' && rnd() < 0.5) { dur = 8; }                         // watching, moving the camera
      else {
        // pick the (cat, category) with the highest want — i.e. the player reads the "wants" bubble
        let best = null;
        for (const c of cats) for (const k of ['pet', 'toy', 'food']) {
          const n = k === 'pet' ? c.need.affection : k === 'toy' ? c.need.play : c.need.hunger;
          const score = n + rnd() * 0.25; if (!best || score > best.score) best = { c, k, score };
        }
        const kind = best.k === 'pet' ? 'pet' : best.k === 'toy' ? toys[Math.floor(rnd() * 3)] : 'treat';
        dur = bout(kind, best.c, cats.filter(x => x !== best.c), t) + 3;         // +3 s tool switching / aiming
      }
    } else if (style === 'pet-spam') { dur = bout('pet', cats[0], [], t) + 1; }   // one cat, one verb, forever
    else if (style === 'treat-spam') { dur = bout('treat', cats[Math.floor(rnd() * 3)], [], t) + 1; }
    tickNeeds(cats, dur); t += dur;
  }
  if (!quiet) {
    console.log(`\n${style.toUpperCase()} player, ${minutes} min  (thresholds ${THRESH.join('/')})`);
    for (const c of cats) console.log('  ' + c.name.padEnd(6), 'FP', c.fp.toFixed(0).padStart(4), ' L' + c.level, ' reached at (min):', [1, 2, 3, 4, 5].map(l => c.levelAt[l] !== undefined ? 'L' + l + '@' + (c.levelAt[l] / 60).toFixed(1) : '').filter(Boolean).join('  ') || '-', ' | FP/min', (c.fp / minutes).toFixed(1), ' | by source', Object.entries(c.bySrc).map(([k, v]) => k + ':' + v.toFixed(0)).join(' '));
  }
  return cats;
}

simulate('attentive', 90);
simulate('casual', 90);
simulate('pet-spam', 30);
simulate('treat-spam', 30);

// earning rate over time for the attentive player (FP per cat per minute, 5-min buckets)
{
  console.log('\nATTENTIVE: total FP across all cats per 5-min bucket (steady state check)');
  let prev = 0; const row = [];
  for (let m = 5; m <= 60; m += 5) { const cats = simulate('attentive', m, true); const tot = cats.reduce((s, c) => s + c.fp, 0); row.push((tot - prev).toFixed(0)); prev = tot; }
  console.log('  ', row.join('  '));
}

// ---- returning player: N sessions of M minutes on different days (needs rested to 0.8, daily hello bonus armed)
function sessions(style, n, mins) {
  seed = 99; let cats = null; const rows = [];
  const mk = () => [makeCat('Miso', 'cuddly'), makeCat('Pixel', 'playful'), makeCat('Bean', 'shy')];
  cats = mk();
  for (let sidx = 0; sidx < n; sidx++) {
    for (const c of cats) { c.need = { affection: 0.8, play: 0.8, hunger: 0.6 }; c.helloDue = sidx > 0; c.blissTimes = []; }
    let t = 0; const toys = ['laser', 'wand', 'throw'];
    while (t < mins * 60) {
      let dur = 8;
      if (!(style === 'casual' && rnd() < 0.5)) {
        let best = null;
        for (const c of cats) for (const k of ['pet', 'toy', 'food']) { const nn = k === 'pet' ? c.need.affection : k === 'toy' ? c.need.play : c.need.hunger; const score = nn + rnd() * 0.25; if (!best || score > best.score) best = { c, k, score }; }
        const kind = best.k === 'pet' ? 'pet' : best.k === 'toy' ? toys[Math.floor(rnd() * 3)] : 'treat';
        dur = bout(kind, best.c, cats.filter(x => x !== best.c), t) + 3;
      }
      tickNeeds(cats, dur); t += dur;
    }
    rows.push('  after session ' + (sidx + 1) + ': ' + cats.map(c => c.name + ' L' + c.level + ' (' + c.fp.toFixed(0) + ')').join('   ') + '   hearts total ' + cats.reduce((a, c) => a + c.level, 0));
  }
  console.log(`\n${style.toUpperCase()} player, ${n} sessions x ${mins} min on separate days`); console.log(rows.join('\n'));
}
sessions('attentive', 8, 10);
sessions('casual', 8, 10);
sessions('casual', 10, 5);
