#!/usr/bin/env node
// Runs the soak across players and seeds and prints one compact block per run with the numbers a designer reads:
// behaviour mix per cat, first-pounce latency, friendship pace, Moments pace, the room line, violations.
//   node tools/soak-matrix.mjs [--minutes 30] [--seeds 1,2,3] [--players idle,laser,wand,throw,mixed] [--brief]
import { Sim } from '../src/sim/sim.js';
import { makeRobot } from './lib/robot-player.mjs';
import { checkCat, checkToys } from './lib/sim-invariants.mjs';

const arg = (k, d) => {
  const i = process.argv.indexOf('--' + k);
  return i < 0 ? d : process.argv[i + 1];
};
const minutes = Number(arg('minutes', 30));
const seeds = String(arg('seeds', '1,2,3')).split(',').map(Number);
const players = String(arg('players', 'idle,laser,wand,throw,mixed')).split(',');
const brief = process.argv.includes('--brief');
const dt = 1 / 60;
const pct = (x) => `${Math.round(x * 100)}%`;
let bad = 0;

for (const player of players) {
  for (const seed of seeds) {
    const sim = new Sim({ seed });
    const robot = makeRobot(sim, player, seed);
    const ev = {};
    const per = new Map(sim.cats.map((c) => [c, { time: {}, ev: {}, lvl: [], anchor: { ...c.pos }, stuck: 0, rep: false, since: 0, long: false }]));
    const violations = [];
    const momentsAt = [];
    const latencies = [];
    let laserOnAt = -1;
    let lively = false;
    sim.bus.on('*', (type, p) => {
      ev[type] = (ev[type] || 0) + 1;
      const rec = p && p.cat && per.get(p.cat);
      if (rec) rec.ev[type] = (rec.ev[type] || 0) + 1;
      if (type === 'cat:behaviour' && rec) {
        rec.since = sim.time;
        rec.long = false;
      }
      if (type === 'cat:friendship' && rec) rec.lvl.push(`L${p.level}@${Math.round(sim.time)}s`);
      if (type === 'moment') momentsAt.push(`${p.id}@${Math.round(sim.time)}`);
      if (type === 'laser:on') {
        laserOnAt = sim.time;
        lively = false;
      }
      if (type === 'laser:off') laserOnAt = -1;
      if (type === 'cat:pounce' && laserOnAt >= 0) {
        latencies.push(sim.time - laserOnAt);
        laserOnAt = -1;
      }
    });
    const steps = Math.round((minutes * 60) / dt);
    const t0 = performance.now();
    let awake0 = 0;
    for (let i = 0; i < steps; i++) {
      robot.step(dt);
      sim.update(dt);
      let asleep = 0;
      for (const cat of sim.cats) {
        const rec = per.get(cat);
        if (cat.asleep) asleep++;
        rec.time[cat.behaviour] = (rec.time[cat.behaviour] || 0) + dt;
        const b = checkCat(sim, cat);
        if (b) violations.push(`t=${sim.time.toFixed(1)} ${cat.name} [${cat.behaviour}] ${b}`);
        if (cat.moving && Math.hypot(cat.pos.x - rec.anchor.x, cat.pos.y - rec.anchor.y, cat.pos.z - rec.anchor.z) < 0.05) {
          rec.stuck += dt;
          if (rec.stuck > 10 && !rec.rep) {
            rec.rep = true;
            violations.push(`t=${sim.time.toFixed(1)} ${cat.name} [${cat.behaviour}${cat.memory[cat.behaviour] && cat.memory[cat.behaviour].phase ? ':' + cat.memory[cat.behaviour].phase : ''}] stuck >10 s at (${cat.pos.x.toFixed(2)}, ${cat.pos.y.toFixed(2)}, ${cat.pos.z.toFixed(2)})`);
          }
        } else {
          rec.stuck = 0;
          rec.rep = false;
          rec.anchor.x = cat.pos.x;
          rec.anchor.y = cat.pos.y;
          rec.anchor.z = cat.pos.z;
        }
        if (sim.time - rec.since > 300 && !rec.long) {
          rec.long = true;
          violations.push(`t=${sim.time.toFixed(1)} ${cat.name} in "${cat.behaviour}" for more than 5 minutes`);
        }
      }
      if (asleep === sim.cats.length) awake0 += dt;
      const bt = checkToys(sim);
      if (bt) violations.push(`t=${sim.time.toFixed(1)} ${bt}`);
    }
    const ms = (performance.now() - t0) / steps;
    const total = steps * dt;
    bad += violations.length;
    const e = (k) => ev[k] || 0;
    const landed = e('cat:catch') + e('cat:miss');
    latencies.sort((a, b) => a - b);
    const med = latencies.length ? latencies[latencies.length >> 1] : NaN;
    const p90 = latencies.length ? latencies[Math.floor(latencies.length * 0.9)] : NaN;
    console.log(`\n== ${player} seed ${seed}: ${violations.length} violations, ${(ms * 1000).toFixed(0)} us/update, all asleep ${pct(awake0 / total)}`);
    for (const v of violations.slice(0, 6)) console.log('   ! ' + v);
    for (const cat of sim.cats) {
      const rec = per.get(cat);
      const shares = Object.entries(rec.time).sort((a, b) => b[1] - a[1]).filter(([, v]) => v / total >= (brief ? 0.04 : 0.01)).map(([k, v]) => `${k} ${pct(v / total)}`).join(' ');
      console.log(`   ${cat.name.padEnd(8)} ${cat.friendship.points.toFixed(0).padStart(4)} pts ${rec.lvl.join(' ') || '-'} | pounce ${rec.ev['cat:pounce'] || 0} catch ${rec.ev['cat:catch'] || 0} | ${shares}`);
    }
    const ds = sim.director.stats;
    console.log(`   play: pounces ${(e('cat:pounce') / minutes).toFixed(1)}/min caught ${landed ? Math.round((100 * e('cat:catch')) / landed) : 0}%  first pounce after laser on: median ${med.toFixed(1)} s, p90 ${p90.toFixed(1)} s (n=${latencies.length})  protests ${e('cat:protest')} swats ${e('cat:swat')} melts ${e('cat:melt')} refusals ${e('cat:refuse')} wins ${e('cat:win')}`);
    console.log(`   room: longest lull ${ds.maxLull.toFixed(0)} s, loud ${ds.loudStarts}, relief wakes ${ds.reliefWakes}, nudges ${ds.nudges} | moments ${sim.moments.count}/${sim.moments.total}: ${momentsAt.join(' ')}`);
    if (!brief) console.log('   events: ' + Object.entries(ev).filter(([k]) => k !== 'cat:behaviour').sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join('  '));
  }
}
process.exitCode = bad ? 1 : 0;
